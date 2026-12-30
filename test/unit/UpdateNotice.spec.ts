import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSRApp, nextTick, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import UpdateNotice from '@/components/UpdateNotice.vue'
import BuildStatus from '@/components/BuildStatus.vue'
import DefaultLayout from '@/layouts/default.vue'

const update = vi.hoisted(() => ({ current: {} as Record<string, unknown>, recordBuild: vi.fn() }))
vi.mock('@/composables/useAppUpdate', () => ({
  useAppUpdate: () => update.current,
  appBuild: 'abc12345',
  recordBuild: update.recordBuild,
}))

const updateReady = ref(false)
const isUpdating = ref(false)
const applyUpdate = vi.fn()
let wrapper: VueWrapper | undefined

beforeEach(() => {
  updateReady.value = false
  isUpdating.value = false
  applyUpdate.mockClear()
  update.recordBuild.mockReturnValue(false)
  update.current = { updateReady, isUpdating, applyUpdate }
})

afterEach(() => wrapper?.unmount())

describe('UpdateNotice', () => {
  it('appears with the warning and an Update button when an update is ready', async () => {
    wrapper = mount(UpdateNotice)
    expect(wrapper.find('[role="status"]').exists()).toBe(false)

    updateReady.value = true
    await nextTick()
    const note = wrapper.get('[role="status"]')
    expect(note.text()).toContain('New version available.')
    expect(note.text()).toContain('Updating clears your current entries.')
    expect(note.findAll('button').map((button) => button.text())).toEqual(['Update'])
  })

  it('applies the update only when the pilot taps Update', async () => {
    updateReady.value = true
    wrapper = mount(UpdateNotice)
    await nextTick()
    expect(applyUpdate).not.toHaveBeenCalled()

    await wrapper.get('button').trigger('click')
    expect(applyUpdate).toHaveBeenCalledTimes(1)
  })

  it('disables the button while updating and frees it afterwards', async () => {
    updateReady.value = true
    isUpdating.value = true
    wrapper = mount(UpdateNotice)
    await nextTick()
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()

    isUpdating.value = false
    await nextTick()
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
  })

  it('leaves the note out of the first render, so hydration matches the server HTML', async () => {
    updateReady.value = true
    const html = await renderToString(createSSRApp(UpdateNotice))
    expect(html).not.toContain('New version available.')
  })

  it('is the first thing in the default layout', async () => {
    updateReady.value = true
    wrapper = mount(DefaultLayout, { slots: { default: '<main>Page</main>' } })
    await nextTick()
    expect(wrapper.get('.app-shell').element.firstElementChild?.getAttribute('role')).toBe('status')
  })
})

it('shows a temporary confirmation for a changed build', async () => {
  vi.useFakeTimers()
  try {
    update.recordBuild.mockReturnValue(true)
    wrapper = mount(UpdateNotice)
    await nextTick()
    expect(wrapper.text()).toContain('App updated successfully. Build abc12345')
    await vi.advanceTimersByTimeAsync(8000)
    expect(wrapper.text()).toBe('')
  } finally {
    vi.useRealTimers()
  }
})

it('shows the loaded build and starts a check without applying the update', async () => {
  const checkNow = vi.fn()
  const checking = ref(false)
  update.current = { ...update.current, checking, checkNow }
  wrapper = mount(BuildStatus)
  expect(wrapper.text()).toContain('Build abc12345')
  await wrapper.get('button').trigger('click')
  expect(checkNow).toHaveBeenCalledTimes(1)
  expect(applyUpdate).not.toHaveBeenCalled()
  checking.value = true
  await nextTick()
  expect(wrapper.get('button').attributes('disabled')).toBeDefined()
})
