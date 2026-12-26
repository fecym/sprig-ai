import type { PersonaTemplate } from '@/types/models'

/**
 * 生成 Mock 人格提示词。
 *
 * Mock 模板和默认会话配置使用同一段人格提示词，真实环境直接使用后端返回的
 * personaPrompt；这里只负责生成前端演示数据。
 */
export function buildMockPersonaPrompt(template: PersonaTemplate | undefined): string {
  if (!template) {
    return ''
  }
  return `你是一位「${template.name}」性格的女性角色。${template.description}回答时始终保持这一性格，不要脱离角色设定。`
}
