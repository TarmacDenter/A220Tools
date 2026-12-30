import { expect, test } from '@playwright/test'

// Nitro answers "304 Not Modified" by comparing build dates. If a browser stored `sw.js`, a
// rollback to an older build would never reach devices that already have the newer one.
test('service worker is never stored, so a rollback reaches every device', async ({ request }) => {
  const response = await request.get('/sw.js')

  expect(response.ok()).toBe(true)
  expect(response.headers()['cache-control']).toBe('no-store')
})

test('a controlled page cannot replay saved weather when the network fails', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    !process.env.CI || browserName !== 'chromium',
    'Requires the production worker and Chromium routing',
  )
  const path = '/api/airport-conditions/KBOS'
  await context.route('**/api/airport-conditions/KBOS', (route) =>
    route.fulfill({
      json: { metar: 'previous observation' },
      headers: { 'cache-control': 'no-store' },
    }),
  )
  await page.goto('/')
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  await page.evaluate(async (url) => {
    const response = await fetch(url)
    if (!(await response.json()).metar) throw new Error('Expected weather fixture')
    const legacy = await caches.open('a220tools-api-v1')
    await legacy.put(url, new Response('old observation'))
  }, path)
  await context.unrouteAll()
  await context.setOffline(true)
  const result = await page.evaluate(async (url) => {
    try {
      return await (await fetch(url)).text()
    } catch (error) {
      return error instanceof TypeError ? 'network failure' : 'unexpected failure'
    }
  }, path)
  expect(result).toBe('network failure')
})
