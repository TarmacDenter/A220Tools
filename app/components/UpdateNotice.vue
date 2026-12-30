<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { appBuild, recordBuild, useAppUpdate } from '@/composables/useAppUpdate'

const { updateReady, isUpdating, applyUpdate } = useAppUpdate()

// An update can be found before hydration ends, but the server HTML never has the note.
const hasMounted = ref(false)
const justUpdated = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(timer))
onMounted(() => {
  justUpdated.value = recordBuild(appBuild)
  if (justUpdated.value)
    timer = setTimeout(() => {
      justUpdated.value = false
    }, 8000)
  hasMounted.value = true
})
</script>

<template>
  <div v-if="hasMounted && updateReady" class="update-notice" role="status">
    <div class="update-copy">
      <strong>New version available.</strong>
      <span>Updating clears your current entries.</span>
    </div>
    <button type="button" class="update-btn" :disabled="isUpdating" @click="applyUpdate">
      Update
    </button>
  </div>
  <div v-else-if="justUpdated" role="status" class="update-notice update-success">
    App updated successfully. Build {{ appBuild }}
  </div>
</template>

<style scoped>
.update-notice {
  align-items: center;
  background: var(--color-warning-bg);
  border-bottom: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  display: flex;
  gap: 0.75rem;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  position: sticky;
  top: 0;
  /* Above the sticky table headers, which use 1. */
  z-index: 2;
}

.update-success {
  background: var(--color-surface);
  color: var(--color-text);
  border-color: var(--color-border);
  justify-content: center;
}

.update-copy {
  display: flex;
  flex-direction: column;
  font-size: 0.9rem;
}

.update-btn {
  background: var(--color-primary);
  border: none;
  border-radius: 6px;
  color: var(--color-primary-text);
  cursor: pointer;
  flex-shrink: 0;
  font-size: 0.85rem;
  font-weight: 600;
  padding: 0.4rem 0.75rem;
}

.update-btn:hover {
  background: var(--color-primary-hover);
}

.update-btn:disabled {
  background: var(--color-primary-disabled);
  color: var(--color-primary-disabled-text);
  cursor: default;
}
</style>
