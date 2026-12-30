// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { stampServiceWorker } from '../../build/serviceWorker'

const ORIGIN = 'https://a220.test'

function readPublicFile(path: string) {
  return readFileSync(new URL(`../../public/${path}`, import.meta.url), 'utf8')
}

type RequestLike = string | { url: string }

function toUrl(request: RequestLike) {
  return new URL(typeof request === 'string' ? request : request.url, ORIGIN).href
}

class FakeCache {
  readonly entries = new Map<string, Response>()

  async match(request: RequestLike) {
    return this.entries.get(toUrl(request))?.clone()
  }

  async put(request: RequestLike, response: Response) {
    this.entries.set(toUrl(request), response)
  }
}

/** One browser: its caches outlive each worker, and it reaches whatever `site` serves now. */
class FakeBrowser {
  site: Record<string, string> = {}
  online = true
  readonly registration: { installing: object | null; waiting: object | null } = {
    installing: null,
    waiting: null,
  }
  readonly fetched: { url: string; cache?: RequestCache }[] = []
  private readonly stores = new Map<string, FakeCache>()

  readonly fetch = async (request: RequestLike, init?: RequestInit) => {
    const url = toUrl(request)
    this.fetched.push({ url, cache: init?.cache })
    if (!this.online) throw new TypeError('Failed to fetch')
    const { pathname } = new URL(url)
    const body = this.site[pathname]
    const response = new Response(body ?? 'Not found', {
      status: body === undefined ? 404 : 200,
      headers: { 'content-type': body?.startsWith('<') ? 'text/html' : 'text/plain' },
    })
    Object.defineProperty(response, 'type', { value: 'basic' })
    return response
  }

  readonly caches = {
    open: async (name: string) => {
      const cache = this.stores.get(name) ?? new FakeCache()
      this.stores.set(name, cache)
      return cache
    },
    has: async (name: string) => this.stores.has(name),
    keys: async () => [...this.stores.keys()],
    delete: async (name: string) => this.stores.delete(name),
    match: async (request: RequestLike) => {
      for (const cache of this.stores.values()) {
        const response = await cache.match(request)
        if (response) return response
      }
    },
  }

  /** Serves a release and returns its worker, stamped by the real build step. */
  async deploy(files: Record<string, string>) {
    const publicDir = await mkdtemp(join(tmpdir(), 'pwa-assets-'))
    try {
      const { '/': page = '', ...publicFiles } = files
      publicFiles['/sw.js'] = readPublicFile('sw.js')
      for (const [name, contents] of Object.entries(publicFiles)) {
        const path = join(publicDir, name)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, contents)
      }
      await stampServiceWorker(publicDir)
      this.site = { ...publicFiles, '/': page }
      return new FakeWorker(await readFile(join(publicDir, 'sw.js'), 'utf8'), this)
    } finally {
      await rm(publicDir, { recursive: true, force: true })
    }
  }
}

class FakeWorker {
  skippedWaiting = false
  claimedClients = false
  private readonly listeners = new Map<string, (event: object) => void>()

  constructor(source: string, browser: FakeBrowser) {
    const self = {
      location: new URL(ORIGIN),
      registration: browser.registration,
      addEventListener: (type: string, listener: (event: object) => void) =>
        this.listeners.set(type, listener),
      skipWaiting: async () => {
        this.skippedWaiting = true
      },
      clients: {
        claim: async () => {
          this.claimedClients = true
        },
      },
    }
    new Function('self', 'caches', 'fetch', source)(self, browser.caches, browser.fetch)
  }

  private async dispatch(type: string, event: object = {}) {
    const pending: Promise<unknown>[] = []
    this.listeners.get(type)?.({
      ...event,
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    })
    await Promise.all(pending)
  }

  install = () => this.dispatch('install')
  activate = () => this.dispatch('activate')
  message = (data: unknown, ports: object[] = []) => this.dispatch('message', { data, ports })

  async request(path: string, mode: RequestMode) {
    let response: Promise<Response> | undefined
    await this.dispatch('fetch', {
      request: { url: `${ORIGIN}${path}`, method: 'GET', mode },
      respondWith: (promise: Promise<Response>) => (response = promise),
    })
    const body = await (await response)?.text()
    return body
  }

  open = (path: string) => this.request(path, 'navigate')
  load = (path: string) => this.request(path, 'cors')
}

function release(name: string) {
  return {
    '/': `<script src="/_nuxt/${name}.js"></script>`,
    '/manifest.webmanifest': 'manifest',
    [`/_nuxt/${name}.js`]: `script ${name}`,
  }
}

async function installedApp() {
  const browser = new FakeBrowser()
  const worker = await browser.deploy(release('a'))
  await worker.install()
  await worker.activate()
  browser.fetched.length = 0
  return { browser, worker }
}

describe('PWA assets', () => {
  it('uses root start_url and scope in web manifest for Nuxt Netlify deploys', () => {
    const manifest = JSON.parse(readPublicFile('manifest.webmanifest')) as {
      start_url: string
      scope: string
    }

    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
  })
})

describe('service worker', () => {
  it.each(['/', '/?utm_source=home'])(
    'opens %s from the saved copy without asking the server',
    async (path) => {
      const { browser, worker } = await installedApp()
      browser.site['/'] = 'newer page'

      expect(await worker.open(path)).toBe(release('a')['/'])
      expect(browser.fetched).toEqual([])
    },
  )

  it('never answers from the files of another version', async () => {
    const { browser, worker } = await installedApp()
    const next = await browser.deploy({ ...release('b'), '/icons/new.png': 'icon from b' })
    await next.install()
    browser.site['/icons/new.png'] = 'icon from server'

    expect(await worker.load('/icons/new.png')).toBe('icon from server')
  })

  it('installs from the server, not from the HTTP cache', async () => {
    const browser = new FakeBrowser()
    const worker = await browser.deploy(release('a'))
    await worker.install()

    const paths = ['/', '/_nuxt/a.js', '/manifest.webmanifest']
    expect(browser.fetched).toEqual(
      paths.map((path) => ({ url: `${ORIGIN}${path}`, cache: 'reload' })),
    )
  })

  it.each([
    ['the page', '/', 'The page does not load the app'],
    ['a script', '/_nuxt/b.js', 'Could not save /_nuxt/b.js'],
  ])('fails the install when %s is an error page sent as a success', async (_, path, message) => {
    const { browser, worker } = await installedApp()
    const next = await browser.deploy(release('b'))
    const cachesBefore = await browser.caches.keys()
    browser.site[path] = '<h1>Down for maintenance</h1>'

    await expect(next.install()).rejects.toThrow(message)
    expect(await browser.caches.keys()).toEqual(cachesBefore)
    expect(await worker.open('/')).toBe(release('a')['/'])
  })

  it('reuses a complete saved copy when a rollback returns to it', async () => {
    const { browser, worker } = await installedApp()
    const withdrawn = await browser.deploy(release('b'))
    await withdrawn.install()
    const rollback = await browser.deploy(release('a'))
    browser.site['/'] += 'changed'
    browser.fetched.length = 0

    await rollback.install()
    expect(browser.fetched).toEqual([])
    expect(await worker.open('/')).toBe(release('a')['/'])
  })

  it('downloads again when an earlier install stopped before it was complete', async () => {
    const { browser } = await installedApp()
    const next = await browser.deploy(release('b'))
    const cutShort = vi.spyOn(FakeCache.prototype, 'put').mockImplementation(async function (
      this: FakeCache,
      request,
      response,
    ) {
      if (toUrl(request).endsWith('/_nuxt/b.js')) throw new TypeError('Connection lost')
      this.entries.set(toUrl(request), response)
    })
    await expect(next.install()).rejects.toThrow('Connection lost')
    cutShort.mockRestore()

    await next.install()
    await next.activate()
    browser.online = false
    expect(await next.open('/')).toBe(release('b')['/'])
    expect(await next.load('/_nuxt/b.js')).toBe('script b')
  })

  it.each(['/', '/_nuxt/b.js', '/manifest.webmanifest'])(
    'fails the install and saves nothing when %s cannot be fetched',
    async (path) => {
      const { browser, worker } = await installedApp()
      const next = await browser.deploy(release('b'))
      const cachesBefore = await browser.caches.keys()
      delete browser.site[path]

      await expect(next.install()).rejects.toThrow(path)
      expect(await browser.caches.keys()).toEqual(cachesBefore)
      expect(await worker.open('/')).toBe(release('a')['/'])
    },
  )

  it.each(['/_nuxt/old.js', '/_nuxt/old.css'])(
    'fails the install when the page refers to the unlisted file %s',
    async (path) => {
      const { browser } = await installedApp()
      const next = await browser.deploy(release('b'))
      browser.site['/'] += `<link href="${path}">`

      await expect(next.install()).rejects.toThrow(path)
    },
  )

  it('installs when the page refers to other unlisted files', async () => {
    const browser = new FakeBrowser()
    const worker = await browser.deploy(release('a'))
    browser.site['/'] += '<style>url(/_nuxt/plex-greek-400.woff2)</style>/_nuxt/data.json'

    await expect(worker.install()).resolves.toBeUndefined()
  })

  it('waits to take over until the page sends SKIP_WAITING', async () => {
    const { browser } = await installedApp()
    const next = await browser.deploy(release('b'))
    await next.install()
    await next.message({ type: 'OTHER' })
    await next.message(undefined)
    expect(next.skippedWaiting).toBe(false)

    await next.message({ type: 'SKIP_WAITING' })
    expect(next.skippedWaiting).toBe(true)
  })

  it('tells a page which version it is', async () => {
    const browser = new FakeBrowser()
    const worker = await browser.deploy(release('a'))
    const postMessage = vi.fn()
    await worker.message({ type: 'GET_VERSION' }, [{ postMessage }])
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^[0-9a-f]{16}$/))
  })

  it('removes legacy weather and old app releases without touching unrelated caches', async () => {
    const { browser } = await installedApp()
    for (const name of ['a220tools-v3-shell', 'a220tools-v3-api', 'a220tools-api-v1', 'other']) {
      await browser.caches.open(name)
    }
    const next = await browser.deploy(release('b'))
    await next.install()
    await next.activate()
    browser.online = false
    expect(next.claimedClients).toBe(true)
    expect(await next.open('/')).toBe(release('b')['/'])
    expect(await browser.caches.keys()).toEqual([
      'other',
      expect.stringMatching(/^a220tools-shell-/),
    ])
  })

  it.each(['installing', 'waiting'] as const)(
    'keeps the files of a newer version that is %s during the takeover',
    async (state) => {
      const { browser } = await installedApp()
      const next = await browser.deploy(release('b'))
      await next.install()
      const newer = await browser.deploy(release('c'))
      await newer.install()
      browser.registration[state] = newer

      await next.activate()
      browser.registration[state] = null
      await newer.activate()
      browser.online = false

      expect(await newer.open('/')).toBe(release('c')['/'])
      expect(await browser.caches.keys()).toHaveLength(1)
    },
  )

  it.each([
    '/api/airport-conditions/KATL',
    '/api/metar/KATL',
    '/api/airport/KATL',
    '/api/activity',
    '/api/nearest-airport?lat=1&lon=2',
    '/api/future-route',
  ])('leaves %s to the browser even when a legacy response exists', async (path) => {
    const { browser, worker } = await installedApp()
    const cache = await browser.caches.open('a220tools-api-v1')
    await cache.put(path, new Response('old weather'))
    // Undefined means the worker did not call respondWith.
    expect(await worker.load(path)).toBeUndefined()
    browser.online = false
    expect(await worker.load(path)).toBeUndefined()
    expect(await worker.open(path)).toBeUndefined()
    expect(browser.fetched).toEqual([])
  })

  it('keeps the worker alive until a lazy asset write settles', async () => {
    const { browser, worker } = await installedApp()
    browser.site['/font.woff2'] = 'font'
    const pending = Promise.withResolvers<void>()
    const put = vi.spyOn(FakeCache.prototype, 'put').mockReturnValueOnce(pending.promise)
    try {
      const loaded = vi.fn()
      const request = worker.load('/font.woff2').then(loaded)
      await vi.waitFor(() => expect(put).toHaveBeenCalled())
      expect(loaded).not.toHaveBeenCalled()
      pending.reject(new Error('Quota exceeded'))
      await request
      expect(loaded).toHaveBeenCalledWith('font')
    } finally {
      put.mockRestore()
    }
  })

  it('asks the server for other pages first and shows the saved page offline', async () => {
    const { browser, worker } = await installedApp()
    browser.site['/activity'] = 'activity'
    expect(await worker.open('/activity')).toBe('activity')

    browser.online = false
    expect(await worker.open('/activity')).toBe(release('a')['/'])
  })

  it('asks the server for the page when the saved copy is gone', async () => {
    const { browser, worker } = await installedApp()
    for (const name of await browser.caches.keys()) await browser.caches.delete(name)

    expect(await worker.open('/')).toBe(release('a')['/'])
  })

  it('saves an unlisted file when it is first used', async () => {
    const { browser, worker } = await installedApp()
    browser.site['/_nuxt/plex-greek-400.woff2'] = 'font'
    await worker.load('/_nuxt/plex-greek-400.woff2')
    browser.online = false

    expect(await worker.load('/_nuxt/plex-greek-400.woff2')).toBe('font')
  })
})
