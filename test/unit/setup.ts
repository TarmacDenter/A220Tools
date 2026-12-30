// Nuxt imports this on its own in the app. Tests can replace it with `vi.stubGlobal`.
Object.assign(globalThis, {
  useRuntimeConfig: () => ({ public: { appBaseUrl: '/', appBuild: 'abc12345' } }),
})
