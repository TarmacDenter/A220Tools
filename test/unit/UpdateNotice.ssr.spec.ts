// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import UpdateNotice from '@/components/UpdateNotice.vue'
import { useAppUpdate, watchRegistration, watchTakeover } from '@/composables/useAppUpdate'

describe('UpdateNotice SSR', () => {
  it('never changes the shared state or renders the note on the server', async () => {
    const registration = { waiting: {} } as ServiceWorkerRegistration

    expect(() => watchRegistration(registration)).not.toThrow()
    expect(() => watchTakeover()).not.toThrow()
    useAppUpdate().applyUpdate()

    expect(useAppUpdate().updateReady.value).toBe(false)
    expect(useAppUpdate().isUpdating.value).toBe(false)
    await expect(renderToString(createSSRApp(UpdateNotice))).resolves.toBe('<!---->')
  })
})
