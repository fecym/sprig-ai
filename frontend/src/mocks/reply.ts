interface MockReplyInput {
  content: string
  aiName: string
  userAlias: string
  personaKey: string
  personaName: string
}

function quoteQuestion(content: string): string {
  const compact = content.replace(/\s+/g, ' ').trim()
  return compact.length > 34 ? `${compact.slice(0, 34)}…` : compact
}

function buildTopicBody(content: string): string {
  const normalized = content.toLowerCase()

  if (normalized.includes('杭州') || normalized.includes('旅行') || normalized.includes('周末')) {
    return [
      '可以把节奏放慢一点，按“一天湖西、一天街区”来安排：',
      '',
      '1. **第一天**：上午到达后先放行李，下午走曲院风荷到茅家埠，傍晚在湖边吃饭。',
      '2. **第二天**：上午逛小河直街，下午留出返程缓冲，不建议再塞远距离景点。',
      '3. **交通**：市内优先地铁加步行，西湖周边短距离可以骑共享单车。',
    ].join('\n')
  }

  if (normalized.includes('vue') || normalized.includes('pinia') || normalized.includes('状态')) {
    return [
      '先给结论：**Pinia 只保存跨页面共享、且不属于服务端缓存的客户端状态**。',
      '',
      '- 当前用户摘要、主题、侧栏状态适合放进 Pinia。',
      '- 会话列表、消息列表、编辑表单、请求 loading/error 更适合留在页面级 Composable。',
      '- Store 不应直接导入 API 模块，接口数据由 Service 或 Composable 获取后再写入。',
      '',
      '这样分层后，业务请求不会和全局状态绑死，页面卸载时服务端数据也能自然释放。',
    ].join('\n')
  }

  if (
    normalized.includes('产品') ||
    normalized.includes('定位') ||
    normalized.includes('助手') ||
    normalized.includes('ai')
  ) {
    return [
      '可以把它定位成**可定制的个人 AI 伙伴**，而不是另一个通用聊天壳。',
      '',
      '- 用户能控制 AI 的自称、对自己的称呼和回复语气。',
      '- 每个会话可以拥有独立的人格配置，不影响其他会话。',
      '- 模型连接由用户自己管理，不被单一厂商绑定。',
      '- 第一版先保证聊天稳定，再逐步增加记忆、工具和知识库。',
    ].join('\n')
  }

  return [
    `针对「${quoteQuestion(content)}」，建议先拆成三个部分处理：`,
    '',
    '1. **明确目标**：写清楚希望得到的结果，以及不需要处理的内容。',
    '2. **收紧范围**：先完成最小可验证版本，再补增强能力。',
    '3. **预留边界**：把配置、数据和调用过程分开，避免后续互相耦合。',
  ].join('\n')
}

export function buildMockReply(input: MockReplyInput): string {
  const body = buildTopicBody(input.content)

  // 性格模板 key 是后端协议值，不属于前端变量名，因此放在 Map 中作为普通字符串值。
  const openings = new Map<string, string>([
    ['gentle_sister', `${input.userAlias}，我在听。先别急，我们一点一点把这件事理顺。`],
    ['soft_sweet', `欸，${input.userAlias}，这事儿先别自己吓自己呀，我们一起拆开看。`],
    ['bold_straight', `行，${input.userAlias}，先把话说明白，咱一条一条捋。`],
    ['bookish_wanderer', `${input.userAlias}，先看取舍，再看分寸；这事有它的道理。`],
    ['cool_sister', '先给判断：这件事要收着做，重点只有两三个。'],
    ['sharp_tongue', `先吐槽一句，${input.userAlias}，你这问题问得挺会给自己加戏。`],
    ['sly_clever', `你嘴上说只是问问，${input.userAlias}，心里其实已经有答案了吧。`],
    ['mature_charm', `${input.userAlias}，你不像没想法，更像还差一句有人替你把话说透。`],
  ])
  const opening = openings.get(input.personaKey) ?? openings.get('gentle_sister') ?? ''

  return [
    opening,
    '',
    body,
    '',
    `*当前为「${input.personaName}」演示模式，回复由 ${input.aiName} 的本地 Mock 数据生成。*`,
  ].join('\n')
}
