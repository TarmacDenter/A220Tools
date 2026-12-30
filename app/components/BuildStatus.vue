<script setup lang="ts">
import { useAppUpdate } from '@/composables/useAppUpdate'

const { appBuild } = useRuntimeConfig().public
const { checking, checkMessage, checkNow, updateReady } = useAppUpdate()
</script>

<template>
  <div class="build-status">
    <span>Build {{ appBuild }}</span>
    <button type="button" :disabled="checking || updateReady" @click="checkNow">
      {{ checking ? 'Checking…' : 'Check for updates' }}
    </button>
    <div role="status">
      {{ updateReady ? 'New version available. Use Update at the top of the page.' : checkMessage }}
    </div>
  </div>
</template>

<style scoped>
.build-status {
  color: var(--color-text-muted);
  font-size: 0.85rem;
}
button {
  color: var(--color-text);
  background: transparent;
  border: none;
  min-height: 44px;
  padding: 0 0.75rem;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
button:disabled {
  color: var(--color-text-muted);
  cursor: default;
}
</style>
