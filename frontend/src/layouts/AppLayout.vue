<script setup lang="ts">
import { NTag } from 'naive-ui'
import { RouterView } from 'vue-router'
</script>

<template>
  <div class="app-layout">
    <header class="app-layout__header">
      <div class="app-layout__brand">
        <span class="app-layout__mark" aria-hidden="true">S</span>
        <div>
          <p class="app-layout__name">Sprig AI</p>
          <p class="app-layout__caption">基础架构</p>
        </div>
      </div>

      <n-tag size="small" :bordered="false" type="success">Scaffold</n-tag>
    </header>

    <main class="app-layout__main">
      <RouterView v-slot="{ Component }">
        <Transition name="page" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>
  </div>
</template>

<style scoped lang="scss">
.app-layout {
  min-height: 100vh;
  color: var(--color-text-primary, #18231d);
}

.app-layout__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 24px;
  border-bottom: 1px solid var(--color-border-subtle, #dde5df);
  background: rgb(255 255 255 / 82%);
  backdrop-filter: blur(16px);
}

.app-layout__brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.app-layout__mark {
  display: grid;
  width: 38px;
  height: 38px;
  place-items: center;
  border-radius: 12px;
  background: var(--color-brand-primary, #2f7d5b);
  color: #fff;
  font-size: 18px;
  font-weight: 700;
}

.app-layout__name {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.2;
}

.app-layout__caption {
  margin: 3px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 12px;
  line-height: 1.2;
}

.app-layout__main {
  width: min(1120px, calc(100% - 32px));
  margin: 0 auto;
  padding: 40px 0 64px;
}

@media (max-width: 640px) {
  .app-layout__header {
    padding: 14px 16px;
  }

  .app-layout__main {
    width: min(100% - 24px, 1120px);
    padding: 24px 0 40px;
  }
}
</style>
