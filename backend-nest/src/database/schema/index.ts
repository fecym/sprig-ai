/**
 * Drizzle Schema 统一出口。
 *
 * 当前阶段只搭建基础架构，因此这里保持空对象，不定义任何用户、会话、
 * 消息、LLM 配置等业务表。后续每新增一个业务模块时，在 schema 目录创建
 * 对应表文件，并在这里聚合导出，DrizzleModule 和 drizzle-kit 会自动使用。
 */
export const schema = {} as const;
