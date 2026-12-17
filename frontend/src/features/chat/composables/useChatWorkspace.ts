import { useMessage } from 'naive-ui'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { aiSettingsApi } from '@/api/ai-settings'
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

function updateMessage(list: Message[], incoming: Message): void {
  const index = list.findIndex((item) => item.id === incoming.id)
  if (index >= 0) {
    list[index] = incoming
  } else {
    list.push(incoming)
  }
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

  const activeLLMConfig = computed(
    () =>
      llmConfigs.value.find((config) => config.id === activeConversation.value?.llm_config_id) ??
      null,
  )

  const hasAvailableModel = computed(
    () => activeLLMConfig.value !== null && activeLLMConfig.value.enabled,
  )

  async function refreshConversationList(): Promise<void> {
    const response = await conversationsApi.list()
    conversations.value = response.items
    if (activeConversation.value) {
      const refreshed = response.items.find((item) => item.id === activeConversation.value?.id)
      if (refreshed) {
        activeConversation.value = refreshed
      }
    }
  }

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
      nextMessageCursor.value = messageResponse.next_cursor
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

  async function initialize(): Promise<void> {
    isInitializing.value = true
    loadError.value = ''
    try {
      const [conversationResponse, configResponse, templateResponse] = await Promise.all([
        conversationsApi.list(),
        llmConfigsApi.list(),
        personaTemplatesApi.list(),
      ])
      conversations.value = conversationResponse.items
      llmConfigs.value = configResponse.items
      personaTemplates.value = templateResponse.items

      const routeConversationId =
        typeof route.params.conversationId === 'string' ? route.params.conversationId : ''
      const target =
        conversations.value.find((item) => item.id === routeConversationId) ??
        conversations.value[0] ??
        null

      if (target && routeConversationId !== target.id) {
        await router.replace({ name: 'chat', params: { conversationId: target.id } })
      } else if (!target && routeConversationId) {
        await router.replace({ name: 'chat' })
      }

      initialized = true
      if (target) {
        await loadConversation(target.id)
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

  async function createConversation(): Promise<void> {
    try {
      const defaultConfig =
        enabledLLMConfigs.value.find((config) => config.is_default) ??
        enabledLLMConfigs.value[0] ??
        null
      const conversation = await conversationsApi.create({
        llm_config_id: defaultConfig?.id ?? null,
      })
      conversations.value = [conversation, ...conversations.value]
      await router.push({ name: 'chat', params: { conversationId: conversation.id } })
    } catch (error) {
      toast.error(getErrorMessage(error, '创建会话失败'))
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
      await conversationsApi.remove(conversationId)
      conversations.value = conversations.value.filter((item) => item.id !== conversationId)
      if (activeConversation.value?.id === conversationId) {
        const nextConversation = conversations.value[0]
        if (nextConversation) {
          await router.push({
            name: 'chat',
            params: { conversationId: nextConversation.id },
          })
        } else {
          activeConversation.value = null
          messages.value = []
          aiSettings.value = null
          await router.push({ name: 'chat' })
        }
      }
      toast.success('会话已删除')
    } catch (error) {
      toast.error(getErrorMessage(error, '删除会话失败'))
    }
  }

  async function setConversationLLMConfig(configId: string | null): Promise<void> {
    const conversation = activeConversation.value
    if (!conversation || conversation.llm_config_id === configId) {
      return
    }
    try {
      const updated = await conversationsApi.update(conversation.id, {
        llm_config_id: configId,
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
      nextMessageCursor.value = response.next_cursor
    } catch (error) {
      toast.error(getErrorMessage(error, '加载更早消息失败'))
    } finally {
      isLoadingMore.value = false
    }
  }

  function findAssistantMessage(messageId: string): Message | undefined {
    return messages.value.find((item) => item.id === messageId)
  }

  async function consumeMessageStream(stream: AsyncGenerator<MessageStreamEvent>): Promise<void> {
    for await (const event of stream) {
      if (event.type === 'message.started') {
        updateMessage(messages.value, event.data.user_message)
        updateMessage(messages.value, event.data.assistant_message)
        activeAssistantMessageId.value = event.data.assistant_message.id
        messages.value.sort((left, right) => left.seq - right.seq)
      } else if (event.type === 'message.delta') {
        const target = findAssistantMessage(event.data.message_id)
        if (target) {
          target.content += event.data.delta
        }
      } else if (event.type === 'message.usage') {
        const target = findAssistantMessage(event.data.message_id)
        if (target) {
          target.metadata = {
            ...target.metadata,
            usage: {
              prompt_tokens: event.data.prompt_tokens,
              completion_tokens: event.data.completion_tokens,
              total_tokens: event.data.total_tokens,
            },
          }
        }
      } else if (event.type === 'message.completed') {
        updateMessage(messages.value, event.data.message)
      }
    }
  }

  async function sendMessage(content: string): Promise<void> {
    const conversation = activeConversation.value
    const normalizedContent = content.trim()
    if (!conversation || !normalizedContent || isStreaming.value) {
      return
    }
    if (!hasAvailableModel.value) {
      toast.warning('当前会话没有可用模型，请先完成模型配置')
      return
    }

    const clientMessageId = createClientId('client')
    const now = new Date().toISOString()
    const optimisticMessage: Message = {
      id: createClientId('temp'),
      conversation_id: conversation.id,
      seq: (messages.value.at(-1)?.seq ?? 0) + 1,
      role: 'user',
      content: normalizedContent,
      status: 'completed',
      reply_to_id: null,
      client_message_id: clientMessageId,
      metadata: {},
      created_at: now,
      completed_at: now,
    }
    messages.value.push(optimisticMessage)

    const controller = new AbortController()
    abortController = controller
    activeAssistantMessageId.value = null
    isStreaming.value = true

    try {
      await consumeMessageStream(
        messagesApi.sendMessageStream(
          conversation.id,
          { client_message_id: clientMessageId, content: normalizedContent },
          controller.signal,
        ),
      )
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
          error_code: 'LLM_UPSTREAM_ERROR',
          error_message: getErrorMessage(error, 'AI 回复生成失败'),
        }
      } else {
        try {
          const response = await messagesApi.list(conversation.id, { limit: 50 })
          messages.value = response.items
          nextMessageCursor.value = response.next_cursor
        } catch {
          // Keep the current view if the reconciliation request also fails.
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

  async function stopGeneration(): Promise<void> {
    const conversation = activeConversation.value
    const assistantId = activeAssistantMessageId.value
    const controller = abortController

    if (assistantId && conversation) {
      try {
        const canceled = await messagesApi.cancelMessage(conversation.id, assistantId)
        const target = findAssistantMessage(assistantId)
        if (target) {
          target.status = canceled.status
          target.completed_at = canceled.completed_at
        } else {
          updateMessage(messages.value, canceled)
        }
      } catch {
        const target = findAssistantMessage(assistantId)
        if (target) {
          target.status = 'canceled'
          target.completed_at = new Date().toISOString()
        }
      }
    }

    controller?.abort()
  }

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
    target.completed_at = null
    target.metadata = {
      ...target.metadata,
      error_code: null,
      error_message: null,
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
          error_code: 'LLM_UPSTREAM_ERROR',
          error_message: getErrorMessage(error, 'AI 回复生成失败'),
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
        aiSettings.value = null
        return
      }
      if (conversationId === activeConversation.value?.id) {
        return
      }
      void loadConversation(conversationId)
    },
  )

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
    activeConversation,
    messages,
    nextMessageCursor,
    llmConfigs,
    enabledLLMConfigs,
    personaTemplates,
    aiSettings,
    isInitializing,
    isLoadingConversation,
    isLoadingMore,
    isLoadingAISettings,
    isSavingAISettings,
    isStreaming,
    activeAssistantMessageId,
    loadError,
    activeLLMConfig,
    hasAvailableModel,
    initialize,
    selectConversation,
    createConversation,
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
