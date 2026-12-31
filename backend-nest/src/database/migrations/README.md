# 数据库迁移目录

此目录保存 `drizzle-kit` 生成的 PostgreSQL 迁移文件。

当前已生成并应用第一份教学迁移：

- `0000_create_nest_demo_notes.sql`：创建独立的 `nest_demo_notes` 示例表；
- `meta/`：Drizzle Kit 用来判断后续差异的快照文件。

首次拉取项目后，在 `backend-nest` 目录执行：

```bash
pnpm db:migrate
```

以后修改或新增 `src/**/*.model.ts` 后执行：

```bash
pnpm db:generate
# 人工检查新生成的 SQL
pnpm db:migrate
```

不要直接修改已经执行过的旧迁移文件；新的表结构变化应生成新的迁移。
