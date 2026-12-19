/**
 * 聊天 Markdown 渲染器。
 *
 * 关闭原始 HTML，并在交给 v-html 前通过 DOMPurify 过滤，
 * 避免模型输出中的脚本或危险标签被执行。
 */
import DOMPurify from 'dompurify'
import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: true,
})

const defaultLinkOpen =
  markdown.renderer.rules.link_open ??
  ((tokens, index, options, _env, self) => self.renderToken(tokens, index, options))

// 外部链接统一在新窗口打开，并补充 noopener/noreferrer。
markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
  const token = tokens[index]
  token.attrSet('target', '_blank')
  token.attrSet('rel', 'noopener noreferrer')
  return defaultLinkOpen(tokens, index, options, env, self)
}

export function renderMarkdown(content: string): string {
  return DOMPurify.sanitize(markdown.render(content), {
    ADD_ATTR: ['target'],
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed'],
  })
}
