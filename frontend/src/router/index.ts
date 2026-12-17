import { createRouter, createWebHistory } from 'vue-router'

import { useSessionStore } from '@/stores/session'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/pages/AuthPage.vue'),
      meta: { guestOnly: true, title: '登录' },
    },
    {
      path: '/',
      component: () => import('@/layouts/AppLayout.vue'),
      meta: { requiresAuth: true },
      children: [
        {
          path: '',
          redirect: { name: 'chat' },
        },
        {
          path: 'chat/:conversationId?',
          name: 'chat',
          component: () => import('@/pages/ChatPage.vue'),
          meta: { title: '聊天' },
        },
        {
          path: 'settings/llm',
          name: 'llm-settings',
          component: () => import('@/pages/LLMConfigPage.vue'),
          meta: { title: '模型配置' },
        },
        {
          path: 'settings/profile',
          name: 'profile',
          component: () => import('@/pages/ProfilePage.vue'),
          meta: { title: '个人设置' },
        },
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: { name: 'chat' },
    },
  ],
})

router.beforeEach((to) => {
  const sessionStore = useSessionStore()

  if (to.meta.requiresAuth && !sessionStore.isAuthenticated) {
    return {
      name: 'login',
      query: { redirect: to.fullPath },
    }
  }

  if (to.meta.guestOnly && sessionStore.isAuthenticated) {
    return { name: 'chat' }
  }

  return true
})

router.afterEach((to) => {
  const pageTitle = typeof to.meta.title === 'string' ? to.meta.title : '聊天'
  document.title = `${pageTitle} · Sprig AI`
})

export default router
