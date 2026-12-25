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
          /**
           * 快照列表页。
           *
           * 顶部导航“查看快照”进入此页，页面按游标分页读取当前用户的全部快照。
           * 快照本身由后端生成，这里只负责列表展示和跳转到具体详情。
           */
          path: 'snapshots',
          name: 'snapshot-list',
          component: () => import('@/pages/MessageSnapshotListPage.vue'),
          meta: { title: '查看快照' },
        },
        {
          /**
           * 消息快照详情页。
           *
           * 快照由后端生成，前端只提供查看能力；路由同时携带会话 ID 和消息 ID，
           * 页面加载后再调用只读接口获取对应的 MessageSnapshot。
           * 用户可以从聊天消息入口或快照列表进入该页；放在 AppLayout 下可复用登录校验、
           * 顶部导航和页面切换动画。
           */
          path: 'chat/:conversationId/messages/:messageId/snapshot',
          name: 'message-snapshot',
          component: () => import('@/pages/MessageSnapshotPage.vue'),
          meta: { title: '查看快照' },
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
