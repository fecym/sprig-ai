import type { PersonaTemplate } from '@/types/models'

/**
 * 生成 Mock 人格提示词。
 *
 * 前端 Mock 的性格模板仍是旧版摘要结构，没有后端正式模型中的 personaPrompt。
 * 这里根据模板摘要拼出一段只用于 Mock 展示的人格文本，真实环境直接使用后端快照值。
 */
export function buildMockPersonaPrompt(template: PersonaTemplate | undefined): string {
  if (!template) {
    return ''
  }
  return `你是一位「${template.name}」性格的女性角色。${template.description}回答时始终保持这一性格，不要脱离角色设定。`
}
