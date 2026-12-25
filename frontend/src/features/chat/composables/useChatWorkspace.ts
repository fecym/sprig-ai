/**
 * 聊天工作区状态编排。
 *
 * 会话、消息、模型配置和 AI 设置都属于页面级数据，因此放在 Composable 内，
 * 不进入 Pinia；Pinia 只保留当前用户摘要等跨页面状态。
 */
import { useMessage } from 'naive-ui'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { aiSettingsApi } from '@/api/ai-settings'
import { ErrorCode } from '@/api/error-codes'
import { conversationsApi } from '@/api/conversations'
import { llmConfigsApi } from '@/api/llm-configs'
import { messagesApi, type MessageStreamEvent } from '@/api/messages'
import { personaTemplatesApi } from '@/api/persona-templates'
import type {
  AISettings,
  AISettingsInput,
  Conversation,
  LLMConfig,
  Message,
  PersonaTemplate,
} from '@/types/models'
import { getErrorMessage } from '@/utils/error'
import { createClientId } from '@/utils/id'

const CONVERSATION_PAGE_SIZE = 20
const CONVERSATION_MAX_PAGE_SIZE = 100

function updateMessage(list: Message[], incoming: Message): void {
  const index = list.findIndex((item) => item.id === incoming.id)
  if (index >= 0) {
    list[index] = incoming
  } else {
    list.push(incoming)
  }
}

/**
 * 用服务端真实消息替换本地乐观消息。
 *
 * 草稿态发送时，本地还没有服务端消息 ID，只能先用 temp_ 开头、带 clientMessageId 的消息
 * 立即展示。收到 message.started 后，userMessage 已经是数据库记录，优先按相同 clientMessageId
 * 替换临时消息，避免界面上同时出现两条用户消息。
 */
function upsertServerMessage(list: Message[], incoming: Message): void {
  const byIdIndex = list.findIndex((item) => item.id === incoming.id)
  if (byIdIndex >= 0) {
    list[byIdIndex] = incoming
    return
  }

  if (incoming.clientMessageId) {
    const optimisticIndex = list.findIndex(
      (item) => item.id.startsWith('temp_') && item.clientMessageId === incoming.clientMessageId,
    )
    if (optimisticIndex >= 0) {
      list[optimisticIndex] = incoming
      return
    }
  }

  list.push(incoming)
}

export function useChatWorkspace() {
  const route = useRoute()
  const router = useRouter()
  const toast = useMessage()

  const conversations = ref<Conversation[]>([])
  const activeConversation = ref<Conversation | null>(null)
  const messages = ref<Message[]>([])
  const nextMessageCursor = ref<string | null>(null)
  const llmConfigs = ref<LLMConfig[]>([])
  const personaTemplates = ref<PersonaTemplate[]>([])
  const aiSettings = ref<AISettings | null>(null)
  /** 会话列表分页状态：后端返回 { total, list }，侧栏滚动到底部时按 page + 1 继续加载。 */
  const conversationTotal = ref(0)
  const conversationPage = ref(1)
  const conversationPageSize = ref(CONVERSATION_PAGE_SIZE)
  const isLoadingMoreConversations = ref(false)
  /** 草稿态还没有会话记录时，用户选择的模型只保存在当前页面内，发送首条消息时再交给后端建会话。 */
  const draftLLMConfigId = ref<string | null>(null)

  const isInitializing = ref(true)
  const isLoadingConversation = ref(false)
  const isLoadingMore = ref(false)
  const isLoadingAISettings = ref(false)
  const isSavingAISettings = ref(false)
  const isStreaming = ref(false)
  const activeAssistantMessageId = ref<string | null>(null)
  const loadError = ref('')

  let abortController: AbortController | null = null
  let initialized = false
  let loadToken = 0

  const enabledLLMConfigs = computed(() => llmConfigs.value.filter((config) => config.enabled))

  const defaultEnabledLLMConfig = computed(
    () =>
      enabledLLMConfigs.value.find((config) => config.isDefault) ??
      enabledLLMConfigs.value[0] ??
      null,
  )

  /**
   * 当前实际选中的模型 ID。
   *
   * 已有会话以会话保存的 llmConfigId 为准；草稿态优先使用用户本次选择的模型，
   * 选择失效时回退到默认启用配置，保证无会话时也能直接展示聊天输入框和模型选择。
   */
  const selectedLLMConfigId = computed(() => {
    if (activeConversation.value) {
      return activeConversation.value.llmConfigId
    }
    if (
      draftLLMConfigId.value &&
      enabledLLMConfigs.value.some((config) => config.id === draftLLMConfigId.value)
    ) {
      return draftLLMConfigId.value
    }
    return defaultEnabledLLMConfig.value?.id ?? null
  })

  const activeLLMConfig = computed(
    () => llmConfigs.value.find((config) => config.id === selectedLLMConfigId.value) ?? null,
  )

  const hasAvailableModel = computed(
    () => activeLLMConfig.value !== null && activeLLMConfig.value.enabled,
  )

  const hasMoreConversations = computed(() => conversations.value.length < conversationTotal.value)

  /** 合并一页会话数据，按 id 去重，避免翻页期间新增会话导致同一项重复出现。 */
  function mergeConversationPage(items: Conversation[]): void {
    const merged = new Map(conversations.value.map((item) => [item.id, item]))
    for (const item of items) {
      merged.set(item.id, item)
    }
    conversations.value = Array.from(merged.values())
  }

  /** 发送完成后只刷新会话摘要，不重新请求当前消息列表。 */
  async function refreshConversationList(): Promise<void> {
    // 保持当前已加载的规模，避免用户滚动加载多页后发送消息导致侧栏突然收缩。
    const size = Math.min(
      Math.max(conversations.value.length, CONVERSATION_PAGE_SIZE),
      CONVERSATION_MAX_PAGE_SIZE,
    )
    const response = await conversationsApi.list({ page: 1, size: size })
    conversations.value = response.list
    conversationTotal.value = response.total
    conversationPage.value = 1
    conversationPageSize.value = size
    if (activeConversation.value) {
      const refreshed = response.list.find((item) => item.id === activeConversation.value?.id)
      if (refreshed) {
        activeConversation.value = refreshed
      }
    }
  }

  /**
   * 通过分页列表查找指定会话。
   *
   * 当前后端只提供会话分页列表，没有单独的会话详情接口。直接打开旧会话 URL 或刷新页面时，
   * 如果该会话不在第一页，就继续请求后续页直到找到目标，避免深链被误判为“会话不存在”。
   */
  async function findConversationById(conversationId: string): Promise<Conversation | null> {
    const loaded = conversations.value.find((item) => item.id === conversationId)
    if (loaded) {
      return loaded
    }

    while (conversations.value.length < conversationTotal.value) {
      const nextPage = conversationPage.value + 1
      const response = await conversationsApi.list({
        page: nextPage,
        size: conversationPageSize.value,
      })
      if (response.list.length === 0) {
        conversationTotal.value = response.total
        break
      }
      mergeConversationPage(response.list)
      conversationPage.value = nextPage
      conversationTotal.value = response.total
      const target = conversations.value.find((item) => item.id === conversationId)
      if (target) {
        return target
      }
    }

    return null
  }

  /**
   * 切换/加载会话。
   * loadToken 用于避免快速切换会话时，较慢的旧请求覆盖新会话数据。
   */
  async function loadConversation(conversationId: string): Promise<void> {
    if (isStreaming.value) {
      await stopGeneration()
    }

    const currentToken = ++loadToken
    const target = conversations.value.find((item) => item.id === conversationId)
    if (!target) {
      await router.replace({ name: 'chat' })
      return
    }

    activeConversation.value = target
    activeAssistantMessageId.value = null
    isLoadingConversation.value = true
    loadError.value = ''

    try {
      const [messageResponse, settings] = await Promise.all([
        messagesApi.list(conversationId, { limit: 50 }),
        aiSettingsApi.get(conversationId),
      ])
      if (currentToken !== loadToken) {
        return
      }
      messages.value = messageResponse.items
      nextMessageCursor.value = messageResponse.nextCursor
      aiSettings.value = settings
    } catch (error) {
      if (currentToken !== loadToken) {
        return
      }
      messages.value = []
      aiSettings.value = null
      loadError.value = getErrorMessage(error, '加载会话失败')
    } finally {
      if (currentToken === loadToken) {
        isLoadingConversation.value = false
      }
    }
  }

  /** 并行加载工作区所需的基础数据，再把路由和当前会话对齐。 */
  async function initialize(): Promise<void> {
    isInitializing.value = true
    loadError.value = ''
    try {
      const [conversationResponse, configResponse, templateResponse] = await Promise.all([
        conversationsApi.list({ page: 1, size: CONVERSATION_PAGE_SIZE }),
        llmConfigsApi.list(),
        personaTemplatesApi.list(),
      ])
      conversations.value = conversationResponse.list
      conversationTotal.value = conversationResponse.total
      conversationPage.value = 1
      conversationPageSize.value = CONVERSATION_PAGE_SIZE
      llmConfigs.value = configResponse
      personaTemplates.value = templateResponse.items

      if (!draftLLMConfigId.value) {
        draftLLMConfigId.value = defaultEnabledLLMConfig.value?.id ?? null
      }

      const routeConversationId =
        typeof route.params.conversationId === 'string' ? route.params.conversationId : ''
      // DeepSeek 式交互：没有指定会话时保持草稿态，不自动选第一条历史会话。
      const target = routeConversationId ? await findConversationById(routeConversationId) : null

      if (!target && routeConversationId) {
        await router.replace({ name: 'chat' })
      }

      initialized = true
      if (target) {
        await loadConversation(target.id)
      } else {
        activeConversation.value = null
        messages.value = []
        nextMessageCursor.value = null
        aiSettings.value = null
      }
    } catch (error) {
      loadError.value = getErrorMessage(error, '初始化聊天工作区失败')
      initialized = true
    } finally {
      isInitializing.value = false
    }
  }

  function selectConversation(conversationId: string): void {
    if (conversationId === activeConversation.value?.id) {
      return
    }
    void router.push({ name: 'chat', params: { conversationId } })
  }

  /**
   * 进入新会话草稿态。
   *
   * 这里不请求后端，也不创建空会话；右侧直接展示欢迎页和输入框，
   * 只有用户发送第一条消息时才由后端原子创建会话、配置、消息和快照。
   */
  async function startNewConversation(): Promise<void> {
    if (isStreaming.value) {
      await stopGeneration()
    }
    activeConversation.value = null
    messages.value = []
    nextMessageCursor.value = null
    aiSettings.value = null
    loadError.value = ''
    if (route.name !== 'chat' || route.params.conversationId) {
      await router.push({ name: 'chat' })
    }
  }

  /** 侧栏滚动到底部时按页码加载下一页会话，成功后合并到当前列表。 */
  async function loadMoreConversations(): Promise<void> {
    if (isLoadingMoreConversations.value || !hasMoreConversations.value) {
      return
    }

    isLoadingMoreConversations.value = true
    const nextPage = conversationPage.value + 1
    try {
      const response = await conversationsApi.list({
        page: nextPage,
        size: conversationPageSize.value,
      })
      if (response.list.length === 0) {
        // 总数与偏移量在并发新增/删除时可能短暂不一致，空页时停止继续触发加载。
        conversationTotal.value = conversations.value.length
        return
      }
      mergeConversationPage(response.list)
      conversationPage.value = nextPage
      conversationTotal.value = response.total
    } catch (error) {
      toast.error(getErrorMessage(error, '加载更多会话失败'))
    } finally {
      isLoadingMoreConversations.value = false
    }
  }

  async function renameConversation(conversationId: string, title: string): Promise<void> {
    const normalizedTitle = title.trim()
    if (!normalizedTitle) {
      return
    }
    try {
      const updated = await conversationsApi.update(conversationId, { title: normalizedTitle })
      conversations.value = conversations.value.map((item) =>
        item.id === conversationId ? updated : item,
      )
      if (activeConversation.value?.id === conversationId) {
        activeConversation.value = updated
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '修改会话标题失败'))
    }
  }

  async function deleteConversation(conversationId: string): Promise<void> {
    try {
      // 删除当前正在生成的会话前先停止上游生成，避免生成结果继续写回已软删除的会话。
      if (activeConversation.value?.id === conversationId && isStreaming.value) {
        await stopGeneration()
      }
      await conversationsApi.remove(conversationId)
      conversations.value = conversations.value.filter((item) => item.id !== conversationId)
      conversationTotal.value = Math.max(0, conversationTotal.value - 1)
      if (activeConversation.value?.id === conversationId) {
        // 软删除后直接回到新会话草稿态，不自动切换到下一条历史会话。
        activeConversation.value = null
        messages.value = []
        nextMessageCursor.value = null
        aiSettings.value = null
        await router.replace({ name: 'chat' })
      }
      toast.success('会话已删除')
    } catch (error) {
      toast.error(getErrorMessage(error, '删除会话失败'))
    }
  }

  /** 只更新会话当前引用的模型，历史消息继续保留各自生成时的模型快照。 */
  async function setConversationLLMConfig(configId: string | null): Promise<void> {
    // 草稿态还没有 conversation 行，只记录当前页面选择；首条消息创建会话时再写入数据库。
    if (!activeConversation.value) {
      draftLLMConfigId.value = configId
      return
    }

    const conversation = activeConversation.value
    if (conversation.llmConfigId === configId) {
      return
    }
    try {
      const updated = await conversationsApi.update(conversation.id, {
        llmConfigId: configId,
      })
      conversations.value = conversations.value.map((item) =>
        item.id === conversation.id ? updated : item,
      )
      activeConversation.value = updated
      toast.success('模型已切换，将应用于下一轮回复')
    } catch (error) {
      toast.error(getErrorMessage(error, '切换模型失败'))
    }
  }

  /** 使用 nextCursor 加载更早消息并前置到当前消息列表。 */
  async function loadMoreMessages(): Promise<void> {
    const conversationId = activeConversation.value?.id
    if (!conversationId || !nextMessageCursor.value || isLoadingMore.value) {
      return
    }
    isLoadingMore.value = true
    try {
      const response = await messagesApi.list(conversationId, {
        cursor: nextMessageCursor.value,
        limit: 50,
      })
      messages.value = [...response.items, ...messages.value]
      nextMessageCursor.value = response.nextCursor
    } catch (error) {
      toast.error(getErrorMessage(error, '加载更早消息失败'))
    } finally {
      isLoadingMore.value = false
    }
  }

  function findAssistantMessage(messageId: string): Message | undefined {
    return messages.value.find((item) => item.id === messageId)
  }

  /** 消费标准化 SSE 事件，并只更新当前页面内的消息状态。 */
  async function consumeMessageStream(stream: AsyncGenerator<MessageStreamEvent>): Promise<void> {
    for await (const event of stream) {
      if (event.type === 'message.started') {
        /**
         * 首条消息由后端创建会话后，通过 message.started 返回 conversation。
         * 先更新本地会话状态和地址栏，再继续消费后续 delta；watch 看到当前 activeConversation
         * 已经是该 ID 后不会再重复加载消息。
         */
        const startedConversation = event.data.conversation
        if (startedConversation) {
          const existed = conversations.value.some((item) => item.id === startedConversation.id)
          conversations.value = [
            startedConversation,
            ...conversations.value.filter((item) => item.id !== startedConversation.id),
          ]
          if (!existed) {
            conversationTotal.value += 1
          }
          activeConversation.value = startedConversation
          const currentRouteId =
            typeof route.params.conversationId === 'string' ? route.params.conversationId : ''
          if (currentRouteId !== startedConversation.id) {
            await router.replace({
              name: 'chat',
              params: { conversationId: startedConversation.id },
            })
          }
        }

        // 用后端真实 ID/seq 替换临时消息，并记录当前正在流式生成的助手消息。
        upsertServerMessage(messages.value, event.data.userMessage)
        updateMessage(messages.value, event.data.assistantMessage)
        activeAssistantMessageId.value = event.data.assistantMessage.id
        messages.value.sort((left, right) => left.seq - right.seq)
      } else if (event.type === 'message.delta') {
        const target = findAssistantMessage(event.data.messageId)
        if (target) {
          target.content += event.data.delta
        }
      } else if (event.type === 'message.usage') {
        const target = findAssistantMessage(event.data.messageId)
        if (target) {
          target.metadata = {
            ...target.metadata,
            usage: {
              promptTokens: event.data.promptTokens,
              completionTokens: event.data.completionTokens,
              totalTokens: event.data.totalTokens,
            },
          }
        }
      } else if (event.type === 'message.completed') {
        updateMessage(messages.value, event.data.message)
      }
    }
  }

  /**
   * 发送消息采用乐观更新：先插入临时用户消息，收到 message.started 后再替换为
   * 后端保存的真实消息。如果请求在流开始前失败，会重新拉取消息做状态校准。
   */
  async function sendMessage(content: string): Promise<void> {
    const conversation = activeConversation.value
    const normalizedContent = content.trim()
    if (!normalizedContent || isStreaming.value) {
      return
    }
    if (!hasAvailableModel.value) {
      toast.warning('当前没有可用模型，请先完成模型配置')
      return
    }

    const clientMessageId = createClientId('client')
    const now = new Date().toISOString()
    const optimisticMessage: Message = {
      id: createClientId('temp'),
      // 草稿态还没有会话 ID；message.started 会用后端真实消息替换这条临时记录。
      conversationId: conversation?.id ?? '',
      seq: (messages.value.at(-1)?.seq ?? 0) + 1,
      role: 'user',
      content: normalizedContent,
      status: 'completed',
      replyToId: null,
      clientMessageId: clientMessageId,
      metadata: {},
      createdAt: now,
      completedAt: now,
    }
    // 乐观插入用户消息，让界面立即响应；message.started 会用服务端消息替换它。
    messages.value.push(optimisticMessage)

    const controller = new AbortController()
    abortController = controller
    activeAssistantMessageId.value = null
    isStreaming.value = true

    try {
      const stream = conversation
        ? messagesApi.sendMessageStream(
            conversation.id,
            { clientMessageId: clientMessageId, content: normalizedContent },
            controller.signal,
          )
        : messagesApi.startConversationStream(
            {
              clientMessageId: clientMessageId,
              content: normalizedContent,
              llmConfigId: selectedLLMConfigId.value,
            },
            controller.signal,
          )
      await consumeMessageStream(stream)
      await refreshConversationList()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }
      const target = activeAssistantMessageId.value
        ? findAssistantMessage(activeAssistantMessageId.value)
        : undefined
      if (target) {
        target.status = 'failed'
        target.metadata = {
          ...target.metadata,
          errorCode: ErrorCode.LLM_UPSTREAM_ERROR,
          errorMessage: getErrorMessage(error, 'AI 回复生成失败'),
        }
      } else if (conversation) {
        // 流尚未开始时失败（例如参数或配置错误），重新拉取列表以移除临时消息。
        try {
          const response = await messagesApi.list(conversation.id, { limit: 50 })
          messages.value = response.items
          nextMessageCursor.value = response.nextCursor
        } catch {
          // Keep the current view if the reconciliation request also fails.
        }
      } else {
        // 草稿态在 message.started 前失败：服务端没有返回可确认的会话，移除临时消息并刷新列表。
        messages.value = messages.value.filter((item) => item.id !== optimisticMessage.id)
        try {
          await refreshConversationList()
        } catch {
          // 如果列表刷新也失败，保留草稿态并让用户稍后重试。
        }
      }
      toast.error(getErrorMessage(error, 'AI 回复生成失败'))
    } finally {
      if (abortController === controller) {
        abortController = null
        activeAssistantMessageId.value = null
        isStreaming.value = false
      }
    }
  }

  /** 先通知服务端取消，再中断本地流，尽量保留已经生成的部分内容。 */
  async function stopGeneration(): Promise<void> {
    const conversation = activeConversation.value
    const assistantId = activeAssistantMessageId.value
    const controller = abortController

    if (assistantId && conversation) {
      // 取消接口会通知服务端停止上游生成；随后 abort 本地流读取。
      try {
        const canceled = await messagesApi.cancelMessage(conversation.id, assistantId)
        const target = findAssistantMessage(assistantId)
        if (target) {
          target.status = canceled.status
          target.completedAt = canceled.completedAt
        } else {
          updateMessage(messages.value, canceled)
        }
      } catch {
        const target = findAssistantMessage(assistantId)
        if (target) {
          target.status = 'canceled'
          target.completedAt = new Date().toISOString()
        }
      }
    }

    controller?.abort()
  }

  /** 复用原助手消息重试，不新增重复的用户消息。 */
  async function retryMessage(messageId: string): Promise<void> {
    const conversation = activeConversation.value
    const target = findAssistantMessage(messageId)
    if (!conversation || !target || isStreaming.value) {
      return
    }
    if (!hasAvailableModel.value) {
      toast.warning('当前会话没有可用模型，请先完成模型配置')
      return
    }

    const controller = new AbortController()
    abortController = controller
    activeAssistantMessageId.value = messageId
    isStreaming.value = true
    target.content = ''
    target.status = 'streaming'
    target.completedAt = null
    target.metadata = {
      ...target.metadata,
      errorCode: null,
      errorMessage: null,
    }

    try {
      await consumeMessageStream(
        messagesApi.retryMessageStream(conversation.id, messageId, controller.signal),
      )
      await refreshConversationList()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }
      const current = findAssistantMessage(messageId)
      if (current) {
        current.status = 'failed'
        current.metadata = {
          ...current.metadata,
          errorCode: ErrorCode.LLM_UPSTREAM_ERROR,
          errorMessage: getErrorMessage(error, 'AI 回复生成失败'),
        }
      }
      toast.error(getErrorMessage(error, '重试失败'))
    } finally {
      if (abortController === controller) {
        abortController = null
        activeAssistantMessageId.value = null
        isStreaming.value = false
      }
    }
  }

  /** 保存后仅影响下一轮生成，历史消息保持不变。 */
  async function updateAISettings(payload: AISettingsInput): Promise<boolean> {
    const conversationId = activeConversation.value?.id
    if (!conversationId) {
      return false
    }
    isSavingAISettings.value = true
    try {
      aiSettings.value = await aiSettingsApi.update(conversationId, payload)
      toast.success('AI 设置已保存，将应用于下一轮回复')
      return true
    } catch (error) {
      toast.error(getErrorMessage(error, '保存 AI 设置失败'))
      return false
    } finally {
      isSavingAISettings.value = false
    }
  }

  async function resetAISettings(): Promise<void> {
    const conversationId = activeConversation.value?.id
    if (!conversationId) {
      return
    }
    isSavingAISettings.value = true
    try {
      aiSettings.value = await aiSettingsApi.reset(conversationId)
      toast.success('已恢复默认 AI 设置')
    } catch (error) {
      toast.error(getErrorMessage(error, '恢复默认 AI 设置失败'))
    } finally {
      isSavingAISettings.value = false
    }
  }

  // 浏览器前进/后退或外部路由变化时，保持当前会话数据与 URL 同步。
  watch(
    () => route.params.conversationId,
    (value) => {
      if (!initialized) {
        return
      }
      const conversationId = typeof value === 'string' ? value : ''
      if (!conversationId) {
        activeConversation.value = null
        messages.value = []
        nextMessageCursor.value = null
        aiSettings.value = null
        return
      }
      if (conversationId === activeConversation.value?.id) {
        return
      }
      void loadConversation(conversationId)
    },
  )

  // 离开聊天页时取消未完成的生成，避免流事件继续写入已经卸载的组件状态。
  onBeforeUnmount(() => {
    const assistantId = activeAssistantMessageId.value
    const conversationId = activeConversation.value?.id
    if (assistantId && conversationId) {
      void messagesApi.cancelMessage(conversationId, assistantId).catch(() => undefined)
    }
    abortController?.abort()
  })

  void initialize()

  return {
    conversations,
    conversationTotal,
    hasMoreConversations,
    activeConversation,
    messages,
    nextMessageCursor,
    llmConfigs,
    enabledLLMConfigs,
    personaTemplates,
    aiSettings,
    isInitializing,
    isLoadingMoreConversations,
    isLoadingConversation,
    isLoadingMore,
    isLoadingAISettings,
    isSavingAISettings,
    isStreaming,
    activeAssistantMessageId,
    loadError,
    activeLLMConfig,
    selectedLLMConfigId,
    hasAvailableModel,
    initialize,
    selectConversation,
    startNewConversation,
    loadMoreConversations,
    renameConversation,
    deleteConversation,
    setConversationLLMConfig,
    loadMoreMessages,
    sendMessage,
    stopGeneration,
    retryMessage,
    updateAISettings,
    resetAISettings,
  }
}
