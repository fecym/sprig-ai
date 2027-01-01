# 数据库迁移目录

此目录保存 `drizzle-kit` 生成的 PostgreSQL 迁移文件。

当前已生成并应用第一份教学迁移：

- `0000_create_nest_demo_notes.sql`：创建独立的 `nest_demo_notes` 示例表；
- `meta/`：Drizzle Kit 用来判断后续差异的快照文件。

首次拉取项目后，在 `backend-nest` 目录执行：

```bash
pnpm db:migrate
```

`drizzle.config.ts` 的 `schema` 是显式列表，只包含由 Drizzle 负责结构迁移的 Model。模块生成器会自动把新生成的 Nest 自有 Model 加入列表。

`users` 和 `user_tokens` 当前仍由 Alembic 管理，因此不加入 Drizzle 迁移列表，避免在已有表上重新生成 `CREATE TABLE`。`user_tokens` 的 `user_id` / `jti` 唯一约束已由 Alembic 迁移 `78d44053898a` 管理；等 Nest 正式接管这两张表后，再由唯一迁移所有者调整。

以后修改或新增 Drizzle 自有 Model 后执行：

```bash
pnpm db:generate
# 人工检查新生成的 SQL
pnpm db:migrate
```

不要直接修改已经执行过的旧迁移文件；新的表结构变化应生成新的迁移。
