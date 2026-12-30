import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeWorker extends EventTarget {
  state: ServiceWorkerState
  postMessage = vi.fn()

  constructor(state: ServiceWorkerState) {
    super()
    this.state = state
  }

  moveTo(state: ServiceWorkerState) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

class FakeRegistration extends EventTarget {
  /** Null until the first install activates. A hard-refreshed page has this but no controller. */
  active: object | null = {}
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  update = vi.fn().mockResolvedValue(undefined)

  startInstall() {
    this.installing = new FakeWorker('installing')
    this.dispatchEvent(new Event('updatefound'))
    return this.installing
  }

  /** Follows the browser's order: the old waiting worker goes before the new one takes its place. */
  finishInstall() {
    const worker = this.installing!
    const replaced = this.waiting
    this.waiting = worker
    this.installing = null
    replaced?.moveTo('redundant')
    worker.moveTo('installed')
  }
}

/** Answers the version question as `public/sw.js` does. */
function controllerWith(version: string) {
  return {
    postMessage(message: { type: string }, [port]: MessagePort[]) {
      if (message.type === 'GET_VERSION') port!.postMessage(version)
    },
  }
}

class FakeContainer extends EventTarget {
  controller: object | null = controllerWith('a')

  changeController(version = 'b') {
    this.controller = controllerWith(version)
    registration.active = this.controller
    this.dispatchEvent(new Event('controllerchange'))
  }
}

let container: FakeContainer
let registration: FakeRegistration
let reload: ReturnType<typeof vi.fn>

async function watch() {
  const { useAppUpdate, watchRegistration, watchTakeover } =
    await import('@/composables/useAppUpdate')
  watchTakeover()
  watchRegistration(registration as unknown as ServiceWorkerRegistration)
  return useAppUpdate()
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  localStorage.clear()
  container = new FakeContainer()
  registration = new FakeRegistration()
  reload = vi.fn()
  vi.stubGlobal('location', { reload })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

describe('useAppUpdate: finding an update', () => {
  it('is ready when a worker is already waiting', async () => {
    registration.waiting = new FakeWorker('installed')
    const { updateReady } = await watch()
    expect(updateReady.value).toBe(true)
  })

  it('is ready once a worker found later finishes installing', async () => {
    const { updateReady } = await watch()
    registration.startInstall()
    expect(updateReady.value).toBe(false)
    registration.finishInstall()
    expect(updateReady.value).toBe(true)
  })

  it('follows a worker that was already installing at handover', async () => {
    registration.installing = new FakeWorker('installing')
    const { updateReady } = await watch()
    registration.finishInstall()
    expect(updateReady.value).toBe(true)
  })

  it('ignores a first install, including when that worker claims the page', async () => {
    container.controller = null
    registration.active = null
    const { updateReady } = await watch()
    registration.startInstall()
    registration.finishInstall()
    expect(updateReady.value).toBe(false)

    registration.waiting = null
    container.changeController()
    expect(updateReady.value).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('ignores a first install that has already reached waiting at handover', async () => {
    container.controller = null
    registration.active = null
    registration.waiting = new FakeWorker('installed')
    const { updateReady } = await watch()
    expect(updateReady.value).toBe(false)
  })

  it('finds the next update after a first install has claimed the page', async () => {
    container.controller = null
    registration.active = null
    const { updateReady } = await watch()
    registration.startInstall()
    registration.finishInstall()
    registration.waiting = null
    container.changeController()

    registration.startInstall()
    registration.finishInstall()
    expect(updateReady.value).toBe(true)
  })

  it('withdraws the update if the waiting worker becomes redundant', async () => {
    const worker = new FakeWorker('installed')
    registration.waiting = worker
    const { updateReady } = await watch()

    registration.waiting = null
    worker.moveTo('redundant')
    expect(updateReady.value).toBe(false)
  })

  it('stays ready when a newer worker replaces the waiting one', async () => {
    registration.waiting = new FakeWorker('installed')
    const { updateReady } = await watch()
    registration.startInstall()
    registration.finishInstall()
    expect(updateReady.value).toBe(true)
  })
})

describe('useAppUpdate: applying an update', () => {
  it('asks the waiting worker to take over, then reloads once', async () => {
    const worker = new FakeWorker('installed')
    registration.waiting = worker
    const { applyUpdate, isUpdating } = await watch()

    applyUpdate()
    applyUpdate()
    expect(worker.postMessage.mock.calls).toEqual([[{ type: 'SKIP_WAITING' }]])
    expect(isUpdating.value).toBe(true)
    expect(reload).not.toHaveBeenCalled()

    container.changeController()
    container.changeController()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('asks the newest worker when the waiting one was replaced', async () => {
    const older = new FakeWorker('installed')
    registration.waiting = older
    const { applyUpdate } = await watch()
    const newer = registration.startInstall()
    registration.finishInstall()

    applyUpdate()
    expect(older.postMessage).not.toHaveBeenCalled()
    expect(newer.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('does not reload when another window applies the update; a tap then just reloads', async () => {
    const worker = new FakeWorker('installed')
    registration.waiting = worker
    const { applyUpdate, updateReady } = await watch()

    registration.waiting = null
    worker.moveTo('activating')
    container.changeController()
    worker.moveTo('activated')
    expect(reload).not.toHaveBeenCalled()
    expect(updateReady.value).toBe(true)

    applyUpdate()
    expect(worker.postMessage).not.toHaveBeenCalled()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('moves to the waiting version even if another window activated one in between', async () => {
    const { applyUpdate } = await watch()
    container.changeController()
    registration.startInstall()
    registration.finishInstall()
    const newest = registration.waiting!

    applyUpdate()
    expect(newest.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(reload).not.toHaveBeenCalled()

    registration.waiting = null
    container.changeController()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('shows the update when another window has activated a version this one never saw', async () => {
    const { updateReady } = await watch()
    container.changeController()
    expect(updateReady.value).toBe(true)
    expect(reload).not.toHaveBeenCalled()
  })

  it('shows the update when another window applies it before this one has registered', async () => {
    const { useAppUpdate, watchRegistration, watchTakeover } =
      await import('@/composables/useAppUpdate')
    watchTakeover()
    container.changeController()
    watchRegistration(registration as unknown as ServiceWorkerRegistration)

    expect(useAppUpdate().updateReady.value).toBe(true)
    expect(reload).not.toHaveBeenCalled()
  })

  it('frees the button and forgets the tap if the worker does not take over', async () => {
    const worker = new FakeWorker('installed')
    registration.waiting = worker
    const { applyUpdate, isUpdating, updateReady } = await watch()

    applyUpdate()
    vi.advanceTimersByTime(10_000)
    expect(isUpdating.value).toBe(false)
    expect(updateReady.value).toBe(true)

    // The pilot may have typed new entries since the tap, so a late takeover must not reload.
    registration.waiting = null
    container.changeController()
    expect(reload).not.toHaveBeenCalled()

    applyUpdate()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('forgets the tap if the worker is replaced by a newer one before it takes over', async () => {
    registration.waiting = new FakeWorker('installed')
    const { applyUpdate, isUpdating } = await watch()
    applyUpdate()

    const newer = registration.startInstall()
    registration.finishInstall()
    expect(isUpdating.value).toBe(false)

    applyUpdate()
    expect(newer.postMessage).toHaveBeenCalledTimes(1)
  })

  it('still reloads when the outgoing worker becomes redundant during takeover', async () => {
    container.controller = null
    registration.active = null
    const { applyUpdate } = await watch()
    const outgoing = registration.startInstall()
    registration.finishInstall()
    registration.waiting = null
    container.changeController()
    registration.startInstall()
    registration.finishInstall()

    applyUpdate()
    registration.waiting = null
    outgoing.moveTo('redundant')
    container.changeController()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('useAppUpdate: checking for updates', () => {
  let visibility: DocumentVisibilityState
  let online: boolean

  function become(state: DocumentVisibilityState) {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
  }

  beforeEach(() => {
    visibility = 'visible'
    online = true
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  })

  it('checks when the app becomes visible, but not when it is hidden', async () => {
    await watch()
    become('hidden')
    expect(registration.update).not.toHaveBeenCalled()
    become('visible')
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  it('checks when the app comes back online', async () => {
    await watch()
    window.dispatchEvent(new Event('online'))
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  it('checks at most once a minute', async () => {
    await watch()
    become('visible')
    window.dispatchEvent(new Event('online'))
    vi.advanceTimersByTime(59_999)
    become('visible')
    expect(registration.update).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    become('visible')
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  it('does not use up the minute while offline', async () => {
    await watch()
    online = false
    become('visible')
    expect(registration.update).not.toHaveBeenCalled()

    online = true
    window.dispatchEvent(new Event('online'))
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  it('survives a failed check', async () => {
    const failed = Promise.reject(new Error('offline'))
    const handled = vi.spyOn(failed, 'catch')
    registration.update.mockReturnValue(failed)
    await watch()
    become('visible')
    expect(handled).toHaveBeenCalled()
  })
})

describe('manual update checks', () => {
  it('bypasses the automatic throttle and prevents duplicate checks', async () => {
    const { checkNow, checking, checkMessage } = await watch()
    window.dispatchEvent(new Event('online'))
    const pending = checkNow()
    expect(checking.value).toBe(true)
    await checkNow()
    await pending
    expect(registration.update).toHaveBeenCalledTimes(2)
    expect(checkMessage.value).toBe('No update found.')
    expect(checking.value).toBe(false)
  })

  it('distinguishes installation from an up-to-date result', async () => {
    const { checkNow, checkMessage, updateReady } = await watch()
    // Chromium settles `update()` with the new worker set, then fires `updatefound`.
    const worker = new FakeWorker('installing')
    registration.update.mockImplementationOnce(async () => {
      registration.installing = worker
    })
    await checkNow()
    expect(checkMessage.value).toContain('Installing')
    registration.dispatchEvent(new Event('updatefound'))
    expect(checkMessage.value).toContain('Installing')
    registration.finishInstall()
    expect(checkMessage.value).toBe('')
    expect(updateReady.value).toBe(true)
    expect(reload).not.toHaveBeenCalled()
  })

  it('reports failed checks, offline devices and failed installations', async () => {
    const { checkNow, checkMessage } = await watch()
    registration.update.mockRejectedValueOnce(new Error('connection lost'))
    await checkNow()
    expect(checkMessage.value).toContain('failed')
    registration.startInstall().moveTo('redundant')
    expect(checkMessage.value).toContain('Installation failed')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await checkNow()
    expect(checkMessage.value).toContain('Offline')
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  it('offers an update on a page that a hard refresh left without a controller', async () => {
    container.controller = null
    const { checkNow, checkMessage, updateReady } = await watch()
    registration.startInstall()
    expect(checkMessage.value).toContain('Installing')
    registration.finishInstall()
    expect(checkMessage.value).toBe('')
    expect(updateReady.value).toBe(true)
    await checkNow()
    expect(checkMessage.value).toBe('')
  })

  it('does not call a first install an update', async () => {
    container.controller = null
    registration.active = null
    const { checkMessage } = await watch()
    registration.startInstall()
    expect(checkMessage.value).toBe('')
  })
})

describe('confirming an applied update', () => {
  /** Loads a page that the given version controls. */
  async function openPage(version: string | null) {
    vi.resetModules()
    container = new FakeContainer()
    container.controller = version === null ? null : controllerWith(version)
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container })
    const update = await watch()
    await settle()
    return update
  }

  /** Message ports answer in a real task, which fake timers do not run. */
  async function settle() {
    vi.useRealTimers()
    await new Promise((resolve) => setTimeout(resolve, 20))
    vi.useFakeTimers()
  }

  it('confirms each change of controlling version once, including a rollback', async () => {
    expect((await openPage('a')).justUpdated.value).toBe(false)
    expect((await openPage('a')).justUpdated.value).toBe(false)
    expect((await openPage('b')).justUpdated.value).toBe(true)
    expect((await openPage('b')).justUpdated.value).toBe(false)
    expect((await openPage('a')).justUpdated.value).toBe(true)
  })

  it('does not confirm an update that is only waiting', async () => {
    await openPage('a')
    registration.waiting = new FakeWorker('installed')
    const { justUpdated, updateReady } = await openPage('a')
    expect(updateReady.value).toBe(true)
    expect(justUpdated.value).toBe(false)
  })

  it('remembers the first install, so the first update is confirmed', async () => {
    const { justUpdated } = await openPage(null)
    container.changeController('a')
    await settle()
    expect(justUpdated.value).toBe(false)
    expect((await openPage('b')).justUpdated.value).toBe(true)
  })

  it('leaves the confirmation to the reloaded page when a takeover reaches an open page', async () => {
    await openPage('a')
    const { justUpdated } = await openPage(null)
    container.changeController('b')
    await settle()
    expect(justUpdated.value).toBe(false)
    expect((await openPage('b')).justUpdated.value).toBe(true)
  })

  it('stays silent when storage is blocked', async () => {
    await openPage('a')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect((await openPage('b')).justUpdated.value).toBe(false)
  })
})
