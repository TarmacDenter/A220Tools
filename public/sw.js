// `build/serviceWorker.ts` fills in the two placeholders in the production build.
const VERSION = '__SW_VERSION__'
const SAVED_FILES = '__SW_FILES__'
const APP_SHELL_CACHE = `a220tools-shell-${VERSION}`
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
  if (event.data?.type === 'GET_VERSION') event.ports[0]?.postMessage(VERSION)
})

async function removeOldReleases() {
  const names = await caches.keys()
  // Remove old weather even if another release is waiting. Leave unrelated caches alone.
  await Promise.all(names.filter((n) => n === 'a220tools-api-v1' || n === 'a220tools-v3-api').map((n) => caches.delete(n)))
  // A newer version may have saved its files already. It cleans up when it takes over.
  if (self.registration.installing || self.registration.waiting) return
  await Promise.all(names.filter((n) => n !== APP_SHELL_CACHE && (n.startsWith('a220tools-shell-') || n === 'a220tools-v3-shell')).map((n) => caches.delete(n)))
}

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([removeOldReleases(), self.clients.claim()]))
})

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return

  // Only the server caches METARs and runway records, with independent lifetimes.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return

  if (event.request.mode === 'navigate') {
    if (url.pathname === '/') {
      event.respondWith(matchIn(APP_SHELL_CACHE, '/').then((saved) => saved ?? fetch(event.request)))
      return
    }
    event.respondWith(fetch(event.request).catch(() => matchIn(APP_SHELL_CACHE, '/')))
    return
  }

  // Keep the worker alive for optional asset writes without delaying the response.
  const asset = matchIn(APP_SHELL_CACHE, event.request).then(async (cached) => {
    if (cached) return { response: cached }
    const response = await fetch(event.request)
    if (!response.ok || response.type !== 'basic') return { response }
    const copy = response.clone()
    const save = caches.open(APP_SHELL_CACHE).then((cache) => cache.put(event.request, copy))
    return { response, save }
  })
  event.respondWith(asset.then(({ response }) => response))
  event.waitUntil(asset.then(({ save }) => save).catch(() => {}))
})
