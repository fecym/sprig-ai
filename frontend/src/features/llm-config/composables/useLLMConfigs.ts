/**
 * LLM 配置页面状态编排。
 *
 * 所有配置列表和操作状态都属于页面级数据，不放进 Pinia；
 * API Key 的替换/保留/清除规则在这里集中处理，避免表单组件误解 update 语义。
 */
import { useMessage } from 'naive-ui'
import { ref } from 'vue'

import { llmConfigsApi } from '@/api/llm-configs'
import type { LLMConfig, LLMConfigInput } from '@/types/models'
import { getErrorMessage } from '@/utils/error'

function toInput(config: LLMConfig, overrides: Partial<LLMConfigInput> = {}): LLMConfigInput {
  return {
    name: config.name,
    protocol: config.protocol,
    baseUrl: config.baseUrl,
    model: config.model,
    defaultParams: { ...config.defaultParams },
    maxContextTokens: config.maxContextTokens,
    isDefault: config.isDefault,
    enabled: config.enabled,
    ...overrides,
  }
}

export function useLLMConfigs() {
  const toast = useMessage()
  const configs = ref<LLMConfig[]>([])
  const isLoading = ref(true)
  const loadError = ref('')
  const testingId = ref<string | null>(null)

  async function loadConfigs(): Promise<void> {
    isLoading.value = true
    loadError.value = ''
    try {
      // LLM 配置列表接口遵循统一分页结构，页面只消费 items。
      const response = await llmConfigsApi.list()
      configs.value = response.items
    } catch (error) {
      loadError.value = getErrorMessage(error, '加载 LLM 配置失败')
    } finally {
      isLoading.value = false
    }
  }

  async function saveConfig(payload: LLMConfigInput, configId: string | null): Promise<boolean> {
    try {
      if (configId) {
        await llmConfigsApi.update(configId, payload)
        toast.success('模型配置已更新')
      } else {
        await llmConfigsApi.create(payload)
        toast.success('模型配置已创建')
      }
      await loadConfigs()
      return true
    } catch (error) {
      toast.error(getErrorMessage(error, '保存模型配置失败'))
      return false
    }
  }

  /** 测试连接无论成功失败都重新加载配置，使 lastTestStatus 和最近测试时间保持同步。 */
  async function testConfig(configId: string): Promise<void> {
    testingId.value = configId
    try {
      const result = await llmConfigsApi.test(configId)
      toast.success(`${result.message}（${result.latencyMs}ms）`)
    } catch (error) {
      toast.error(getErrorMessage(error, '连接测试失败'))
    } finally {
      testingId.value = null
      await loadConfigs()
    }
  }

  /** 默认配置只能是启用状态；切换默认时后端会取消同一用户的其他默认标记。 */
  async function setDefaultConfig(configId: string): Promise<void> {
    const config = configs.value.find((item) => item.id === configId)
    if (!config || !config.enabled) {
      toast.warning('停用的配置不能设为默认配置')
      return
    }
    try {
      await llmConfigsApi.update(configId, toInput(config, { isDefault: true }))
      toast.success('已设为默认模型配置')
      await loadConfigs()
    } catch (error) {
      toast.error(getErrorMessage(error, '设置默认配置失败'))
    }
  }

  /** 停用配置时必须同时取消默认标记；启用时保留原有默认状态。 */
  async function toggleConfig(configId: string): Promise<void> {
    const config = configs.value.find((item) => item.id === configId)
    if (!config) {
      return
    }
    const nextEnabled = !config.enabled
    try {
      await llmConfigsApi.update(
        configId,
        toInput(config, {
          enabled: nextEnabled,
          isDefault: nextEnabled ? config.isDefault : false,
        }),
      )
      toast.success(nextEnabled ? '配置已启用' : '配置已停用')
      await loadConfigs()
    } catch (error) {
      toast.error(getErrorMessage(error, '更新配置状态失败'))
    }
  }

  async function deleteConfig(configId: string): Promise<void> {
    try {
      await llmConfigsApi.remove(configId)
      toast.success('模型配置已删除')
      await loadConfigs()
    } catch (error) {
      toast.error(getErrorMessage(error, '删除模型配置失败'))
    }
  }

  void loadConfigs()

  return {
    configs,
    isLoading,
    loadError,
    testingId,
    loadConfigs,
    saveConfig,
    testConfig,
    setDefaultConfig,
    toggleConfig,
    deleteConfig,
  }
}
