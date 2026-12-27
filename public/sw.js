// `build/serviceWorker.ts` fills in the two placeholders in the production build.
const VERSION = '__SW_VERSION__'
const SAVED_FILES = '__SW_FILES__'
const APP_SHELL_CACHE = `a220tools-shell-${VERSION}`
// Not versioned, so releases keep offline weather. Bump it when the API response format changes.
const API_CACHE = 'a220tools-api-v1'
const API_ROUTE_PREFIXES = ['/api/airport-conditions/', '/api/metar/', '/api/airport/', '/api/activity', '/api/nearest-airport']

// `caches.match()` searches every cache, so it could mix files from two versions.
function matchIn(cacheName, request) {
  return caches.open(cacheName).then((cache) => cache.match(request))
}

async function saveRelease() {
  // The page is saved last, so a cache that has it is complete. A rollback to a version that is
  // still saved then needs no download, and can't disturb the copy that is in use.
  if ((await caches.has(APP_SHELL_CACHE)) && (await matchIn(APP_SHELL_CACHE, '/'))) return

  const paths = ['/', ...SAVED_FILES]
  const responses = await Promise.all(paths.map((path) => fetch(path, { cache: 'reload' })))
  // An error page can arrive as a success, in place of any file.
  const isUsable = (path, res) =>
    res.ok && !res.redirected && (path === '/' || !res.headers.get('content-type')?.includes('text/html'))
  const failed = paths.filter((path, i) => !isUsable(path, responses[i]))
  if (failed.length > 0) throw new Error(`Could not save ${failed.join(', ')}`)

  const page = await responses[0].clone().text()
  const needed = page.match(/\/_nuxt\/[^"'\s<>()?#\\]+\.(?:js|css)\b/g) ?? []
  if (!needed.some((path) => path.endsWith('.js'))) throw new Error('The page does not load the app')
  // During a deploy the server can still send the previous page with the new worker.
  const unlisted = needed.filter((path) => !SAVED_FILES.includes(path))
  if (unlisted.length > 0) throw new Error(`Page needs files outside this release: ${unlisted.join(', ')}`)

  const cache = await caches.open(APP_SHELL_CACHE)
  await Promise.all(SAVED_FILES.map((path, i) => cache.put(path, responses[i + 1])))
  await cache.put('/', responses[0])
}

self.addEventListener('install', (event) => {
  event.waitUntil(saveRelease())
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting())
})

async function removeOldReleases() {
  const names = await caches.keys()
  // A newer version may have saved its files already. It cleans up when it takes over.
  if (self.registration.installing || self.registration.waiting) return
  await Promise.all(names.filter((n) => n !== APP_SHELL_CACHE && n !== API_CACHE).map((n) => caches.delete(n)))
}

self.addEventListener('activate', (event) => {
  event.waitUntil(removeOldReleases())
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return

  if (API_ROUTE_PREFIXES.some((p) => url.pathname.startsWith(p))) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(API_CACHE).then((c) => c.put(event.request, copy)) }
          return res
        })
        .catch(() => matchIn(API_CACHE, event.request).then((c) => c ?? Promise.reject(new Error('offline'))))
    )
    return
  }

  if (event.request.mode === 'navigate') {
    if (url.pathname === '/') {
      event.respondWith(matchIn(APP_SHELL_CACHE, '/').then((saved) => saved ?? fetch(event.request)))
      return
    }
    event.respondWith(fetch(event.request).catch(() => matchIn(APP_SHELL_CACHE, '/')))
    return
  }

  event.respondWith(
    matchIn(APP_SHELL_CACHE, event.request).then((cached) => cached ?? fetch(event.request).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(APP_SHELL_CACHE).then((c) => c.put(event.request, copy)) }
      return res
    }))
  )
})
