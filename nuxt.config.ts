import { stampServiceWorker } from './build/serviceWorker'

export default defineNuxtConfig({
  ssr: true,
  compatibilityDate: '2025-01-01',
  future: { compatibilityVersion: 4 },
  devtools: { enabled: true },
  // The manifest files change on every build, which would change the service worker version.
  experimental: { appManifest: false },
  hooks: {
    // Runs after the public files are copied and before Nitro records their sizes and hashes.
    'nitro:build:public-assets': (nitro) => stampServiceWorker(nitro.options.output.publicDir),
  },
  routeRules: {
    // Never extend the server's one-minute METAR lifetime in a browser or proxy.
    '/api/airport-conditions/**': { headers: { 'cache-control': 'no-store' } },
    '/api/metar/**': { headers: { 'cache-control': 'no-store' } },
    '/api/nearest-airport': { headers: { 'cache-control': 'no-store' } },
    // Nitro compares build dates, so a stored copy would hide a rollback to an older build.
    '/sw.js': { headers: { 'cache-control': 'no-store' } },
  },
  typescript: {
    tsConfig: {
      compilerOptions: {
        noUnusedLocals: true,
      },
    },
  },
  css: ['~/assets/css/theme.css'],
  app: {
    head: {
      title: 'A220 Start Calc — Tailwind Limit Calculator for Pilots',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1.0' },
        { name: 'theme-color', content: '#11181b' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        {
          name: 'description',
          content:
            'Real-time tailwind limit calculations for Airbus A220 pilots. Enter an airport ICAO code to check runway wind conditions from live METAR data.',
        },
        {
          name: 'keywords',
          content:
            'A220, tailwind, wind limits, METAR, runway, pilot tool, Airbus A220, start calculator',
        },
        { property: 'og:title', content: 'A220 Start Calc — Tailwind Limit Calculator for Pilots' },
        {
          property: 'og:description',
          content:
            'Real-time METAR-based tailwind limit checks for A220 pilots. Enter any ICAO airport code for instant runway wind analysis.',
        },
        { property: 'og:type', content: 'website' },
      ],
      link: [
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/apple-touch-icon.png' },
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/icons/favicon-32x32.png' },
        { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/icons/favicon-16x16.png' },
        { rel: 'manifest', href: '/manifest.webmanifest' },
      ],
    },
  },
  runtimeConfig: {
    public: {
      appBaseUrl: process.env.NUXT_PUBLIC_APP_BASE_URL || '/',
      // Reaches the app in the page's HTML. In a public file it would make every commit a new
      // service worker version, and ask pilots to update when nothing in the app has changed.
      appBuild:
        (process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GITHUB_SHA)?.slice(0, 8) ||
        (process.env.NODE_ENV === 'development' ? 'dev' : new Date().toISOString()),
    },
  },
  nitro: {
    storage: {
      hits: process.env.REDIS_URL
        ? { driver: 'redis', url: process.env.REDIS_URL }
        : { driver: 'memory' },
    },
    experimental: {
      tasks: true,
    },
    scheduledTasks: {
      '0-59/30 * * * *': ['cache:prune-hits'],
    },
  },
})
