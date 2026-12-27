import { watchRegistration, watchTakeover } from '@/composables/useAppUpdate'

export default defineNuxtPlugin(() => {
  if (import.meta.dev) {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          registrations.forEach((registration) => registration.unregister())
        })
        .catch(() => {
          // Best-effort cleanup; ignore errors in dev.
        })
    }
    return
  }

  if (!('serviceWorker' in navigator)) {
    return
  }

  watchTakeover()

  const config = useRuntimeConfig()

  async function registerServiceWorker() {
    try {
      const configuredBaseUrl = config.public.appBaseUrl || '/'
      const baseUrl = configuredBaseUrl.endsWith('/') ? configuredBaseUrl : `${configuredBaseUrl}/`
      const registration = await navigator.serviceWorker.register(`${baseUrl}sw.js`, {
        scope: baseUrl,
      })
      watchRegistration(registration)
      console.log('[PWA] Service worker registered')
    } catch (err) {
      console.error('[PWA] Service worker registration failed:', err)
    }
  }

  // The load event may have passed already, and it never fires again.
  if (document.readyState === 'complete') {
    registerServiceWorker()
  } else {
    window.addEventListener('load', registerServiceWorker, { once: true })
  }
})
