import { expect, test } from '@playwright/test'

// Nitro answers "304 Not Modified" by comparing build dates. If a browser stored `sw.js`, a
// rollback to an older build would never reach devices that already have the newer one.
test('service worker is never stored, so a rollback reaches every device', async ({ request }) => {
  const response = await request.get('/sw.js')

  expect(response.ok()).toBe(true)
  expect(response.headers()['cache-control']).toBe('no-store')
})
