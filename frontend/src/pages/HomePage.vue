<script setup lang="ts">
import { NTag } from 'naive-ui'

const foundationItems = [
  {
    title: 'Vue 3 前端',
    description: 'Vue Router、Pinia、Naive UI、Tailwind CSS 与语义化 SCSS 已完成基础配置。',
  },
  {
    title: 'FastAPI 后端',
    description: 'API 分层、统一响应、异常处理、请求追踪与本地/生产日志基础已就绪。',
  },
  {
    title: 'PostgreSQL',
    description: 'SQLAlchemy 异步会话和 Alembic 迁移环境已准备，业务模型将在下一阶段添加。',
  },
]
</script>

<template>
  <div class="home-page">
    <section class="home-hero">
      <div class="home-hero__copy">
        <p class="home-hero__eyebrow">PROJECT FOUNDATION</p>
        <h1 class="home-hero__title">前后端基础架构已就绪</h1>
        <p class="home-hero__description">
          当前版本只包含工程骨架、公共基础能力与开发规范。用户、会话、AI
          配置和聊天能力将在后续阶段实现。
        </p>
      </div>

      <n-tag :bordered="false" type="success">基础架构</n-tag>
    </section>

    <section class="grid gap-4 md:grid-cols-3" aria-label="基础架构模块">
      <article v-for="item in foundationItems" :key="item.title" class="foundation-card">
        <h2 class="foundation-card__title">{{ item.title }}</h2>
        <p class="foundation-card__description">{{ item.description }}</p>
      </article>
    </section>

    <section class="foundation-note">
      <h2 class="foundation-note__title">下一阶段</h2>
      <p class="foundation-note__description">
        按技术架构文档依次实现用户认证、LLM 配置、AI 人格设置、会话与消息流式生成。
      </p>
    </section>
  </div>
</template>

<style scoped lang="scss">
.home-page {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.home-hero {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 36px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-lg, 18px);
  background:
    radial-gradient(circle at 88% 12%, rgb(47 125 91 / 18%), transparent 34%),
    var(--color-surface-card, #fff);
  box-shadow: var(--shadow-card, 0 14px 40px rgb(24 35 29 / 8%));
}

.home-hero__copy {
  max-width: 680px;
}

.home-hero__eyebrow {
  margin: 0 0 12px;
  color: var(--color-brand-primary, #2f7d5b);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.18em;
}

.home-hero__title {
  margin: 0;
  font-size: clamp(30px, 5vw, 48px);
  line-height: 1.12;
  letter-spacing: -0.03em;
}

.home-hero__description {
  margin: 18px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 16px;
  line-height: 1.8;
}

.foundation-card {
  min-height: 172px;
  padding: 24px;
  border: 1px solid var(--color-border-subtle, #dde5df);
  border-radius: var(--radius-md, 12px);
  background: var(--color-surface-card, #fff);
}

.foundation-card__title {
  margin: 0;
  font-size: 18px;
}

.foundation-card__description {
  margin: 12px 0 0;
  color: var(--color-text-secondary, #64736b);
  font-size: 14px;
  line-height: 1.75;
}

.foundation-note {
  padding: 24px;
  border: 1px dashed var(--color-brand-primary, #2f7d5b);
  border-radius: var(--radius-md, 12px);
  background: rgb(47 125 91 / 5%);
}

.foundation-note__title {
  margin: 0;
  font-size: 18px;
}

.foundation-note__description {
  margin: 10px 0 0;
  color: var(--color-text-secondary, #64736b);
  line-height: 1.7;
}

@media (max-width: 640px) {
  .home-hero {
    flex-direction: column;
    padding: 24px;
  }
}
</style>
