import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const watchRegistration = vi.hoisted(() => vi.fn())
const watchTakeover = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useAppUpdate', () => ({ watchRegistration, watchTakeover }))

const registration = {}
const register = vi.fn()
let readyState: DocumentReadyState

async function runPlugin() {
  const { default: plugin } = await import('@/plugins/pwa.client')
  ;(plugin as unknown as () => void)()
}

beforeEach(() => {
  vi.resetModules()
  watchRegistration.mockClear()
  watchTakeover.mockClear()
  register.mockReset().mockResolvedValue(registration)
  vi.stubGlobal('defineNuxtPlugin', (setup: () => void) => setup)
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { appBaseUrl: '/' } }))
  vi.spyOn(document, 'readyState', 'get').mockImplementation(() => readyState)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register } })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

describe('PWA plugin', () => {
  it('registers at once when the page has already loaded', async () => {
    readyState = 'complete'
    await runPlugin()
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
    await vi.waitFor(() => expect(watchRegistration).toHaveBeenCalledWith(registration))
  })

  it('waits for the page to load, then hands the registration over', async () => {
    readyState = 'interactive'
    await runPlugin()
    expect(register).not.toHaveBeenCalled()
    expect(watchTakeover).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(watchRegistration).toHaveBeenCalledWith(registration))
    expect(register).toHaveBeenCalledTimes(1)
  })
})
