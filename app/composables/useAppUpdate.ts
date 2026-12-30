import { readonly, ref } from 'vue'

const CHECK_INTERVAL_MS = 60_000
const TAKEOVER_TIMEOUT_MS = 10_000
const CONFIRMATION_MS = 8_000
const VERSION_STORAGE_KEY = 'a220-last-version'

// Module-level, so the note keeps its state when the layout remounts between pages.
const updateReady = ref(false)
const isUpdating = ref(false)
const checking = ref(false)
const checkMessage = ref('')
/** An update was applied since the last page load. True for a few seconds only. */
const justUpdated = ref(false)

function askVersion(worker: ServiceWorker): Promise<string> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = (event) => {
      port1.close()
      resolve(event.data)
    }
    // Workers from before this question existed never answer. Nothing is then recorded.
    worker.postMessage({ type: 'GET_VERSION' }, [port2])
  })
}

/**
 * Compares the version in control with the one at the last page load. The page's own build can't
 * tell: only `/` comes from the saved copy, so other pages can be newer than the applied version.
 */
async function confirmUpdate(controller: ServiceWorker): Promise<void> {
  const version = await askVersion(controller)
  try {
    const previous = localStorage.getItem(VERSION_STORAGE_KEY)
    localStorage.setItem(VERSION_STORAGE_KEY, version)
    if (previous === null || previous === version) return
  } catch {
    return
  }
  justUpdated.value = true
  setTimeout(() => {
    justUpdated.value = false
  }, CONFIRMATION_MS)
}

/** Records a first install, so that the first update after it is confirmed. */
async function recordFirstVersion(controller: ServiceWorker): Promise<void> {
  const version = await askVersion(controller)
  try {
    // A page that a hard refresh left uncontrolled also gets here. The next page load confirms.
    if (localStorage.getItem(VERSION_STORAGE_KEY) === null) {
      localStorage.setItem(VERSION_STORAGE_KEY, version)
    }
  } catch {
    // Blocked storage only costs the confirmation.
  }
}

async function checkNow() {
  if (checking.value || updateReady.value) return
  const registration = currentRegistration
  if (!navigator.onLine) {
    checkMessage.value = 'Offline. Reconnect to check for updates.'
    return
  }
  if (!registration) {
    checkMessage.value = 'Update checks are unavailable. Try again later.'
    return
  }
  checking.value = true
  checkMessage.value = ''
  try {
    await registration.update()
    if (registration.waiting && registration.active) offer(registration.waiting)
    if (!updateReady.value) {
      checkMessage.value = registration.installing ? 'Installing update…' : 'No update found.'
    }
  } catch {
    checkMessage.value = 'Update check failed. Try again.'
  } finally {
    checking.value = false
  }
}

let currentRegistration: ServiceWorkerRegistration | null = null
/** The installed worker that the note is offering. */
let offeredWorker: ServiceWorker | null = null
/** Another window has activated a newer version than the one this page is running. */
let pageIsOutdated = false
/** The pilot tapped Update here, so the next change of controller may reload this page. */
let reloadOnTakeover = false
let takeoverTimer: ReturnType<typeof setTimeout> | undefined

function offer(worker: ServiceWorker | null) {
  checkMessage.value = ''
  offeredWorker = worker
  updateReady.value = worker !== null || pageIsOutdated
}

function forgetTap() {
  clearTimeout(takeoverTimer)
  reloadOnTakeover = false
  isUpdating.value = false
}

/**
 * Notices when a new version takes control of this page. Call once, as soon as the app starts:
 * another window can apply an update while this one is still loading.
 */
export function watchTakeover(): void {
  if (typeof window === 'undefined') return

  const { serviceWorker } = navigator
  let wasControlled = serviceWorker.controller !== null
  if (serviceWorker.controller) void confirmUpdate(serviceWorker.controller)

  serviceWorker.addEventListener('controllerchange', () => {
    if (reloadOnTakeover) {
      reloadOnTakeover = false
      window.location.reload()
    } else if (wasControlled) {
      checkMessage.value = ''
      pageIsOutdated = true
      updateReady.value = true
    } else if (serviceWorker.controller) {
      void recordFirstVersion(serviceWorker.controller)
    }
    wasControlled = true
  })
}

/**
 * Follows a service worker registration so the app can offer new versions. Call once per page.
 * Does nothing on the server, where module state would be shared between visitors.
 */
export function watchRegistration(registration: ServiceWorkerRegistration): void {
  if (typeof window === 'undefined') return

  currentRegistration = registration

  function follow(worker: ServiceWorker | null) {
    worker?.addEventListener('statechange', () => {
      // Without an active worker this is the first install, not an update. The controller can't
      // tell: a hard refresh leaves the page without one.
      if (worker.state === 'installed' && registration.active) {
        forgetTap()
        offer(worker)
      } else if (worker.state === 'redundant' && worker === offeredWorker) {
        forgetTap()
        offer(null)
      } else if (worker.state === 'redundant' && !updateReady.value) {
        checkMessage.value = 'Installation failed. Check again.'
      } else if (worker.state === 'activated') {
        checkMessage.value = ''
      }
    })
  }

  follow(registration.waiting)
  follow(registration.installing)
  if (registration.waiting && registration.active) offer(registration.waiting)
  registration.addEventListener('updatefound', () => {
    // Chromium fires this after `update()` settles, so it must not clear the message from a check.
    checkMessage.value = registration.active ? 'Installing update…' : ''
    follow(registration.installing)
  })

  let lastCheckAt = -Infinity
  function checkForUpdate() {
    // An offline check can't succeed, so it must not delay the check on reconnecting.
    if (!navigator.onLine || Date.now() - lastCheckAt < CHECK_INTERVAL_MS) return
    lastCheckAt = Date.now()
    registration.update().catch(() => {
      // Best effort; the next resume or reconnection tries again.
    })
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate()
  })
  window.addEventListener('online', checkForUpdate)
}

/** Moves this window to the new version. Reloads the page, which clears the pilot's entries. */
function applyUpdate(): void {
  if (!updateReady.value || isUpdating.value) return

  isUpdating.value = true
  // The old worker can hold up the takeover while a slow request finishes. Free the button, and
  // drop the pending reload so that it can't clear entries typed since the tap.
  takeoverTimer = setTimeout(forgetTap, TAKEOVER_TIMEOUT_MS)

  const waiting = currentRegistration?.waiting
  if (!waiting) {
    window.location.reload()
    return
  }

  reloadOnTakeover = true
  waiting.postMessage({ type: 'SKIP_WAITING' })
}

export function useAppUpdate() {
  return {
    updateReady: readonly(updateReady),
    isUpdating: readonly(isUpdating),
    justUpdated: readonly(justUpdated),
    applyUpdate,
    checkNow,
    checking: readonly(checking),
    checkMessage: readonly(checkMessage),
  }
}
