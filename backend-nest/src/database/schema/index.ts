import { demoNotes } from '../../demo-notes/demo-note.model';
import { ceshis } from '../../ceshis/ceshi.model';

/**
 * Drizzle Schema 统一出口。
 *
 * 当前只包含用于教学演示的 demoNotes 表，不包含用户、会话、消息、
 * LLM 配置等正式业务表。后续每新增一个模块的 Model 后，都在这里聚合，
 * DrizzleModule 和 drizzle-kit 的 schema 类型会自动包含它。
 */
export const schema = {
  demoNotes,
  ceshis,
} as const;
