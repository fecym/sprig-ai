<script setup lang="ts">
import { Sparkles } from '@lucide/vue'

withDefaults(
  defineProps<{
    inverted?: boolean
    compact?: boolean
  }>(),
  {
    inverted: false,
    compact: false,
  },
)
</script>

<template>
  <div class="app-brand" :class="{ 'app-brand--inverted': inverted }">
    <span class="app-brand__mark" aria-hidden="true">
      <Sparkles :size="18" :stroke-width="2.2" />
    </span>
    <div v-if="!compact" class="app-brand__copy">
      <span class="app-brand__name">Sprig AI</span>
      <span class="app-brand__tagline">自然表达，自在对话</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
.app-brand {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  color: var(--color-text-primary, #18231d);
}

.app-brand__mark {
  display: inline-grid;
  width: 38px;
  height: 38px;
  flex: none;
  place-items: center;
  border-radius: 12px;
  background: linear-gradient(145deg, #3b9370, #246349);
  color: #fff;
  box-shadow: 0 6px 16px rgb(47 125 91 / 22%);
}

.app-brand__copy {
  display: flex;
  flex-direction: column;
  line-height: 1.1;
}

.app-brand__name {
  font-size: 16px;
  font-weight: 750;
  letter-spacing: -0.01em;
}

.app-brand__tagline {
  margin-top: 4px;
  color: var(--color-text-muted, #8a978f);
  font-size: 11px;
}

.app-brand--inverted {
  color: #fff;

  .app-brand__tagline {
    color: rgb(255 255 255 / 62%);
  }

  .app-brand__mark {
    background: rgb(255 255 255 / 14%);
    box-shadow: none;
  }
}
</style>
