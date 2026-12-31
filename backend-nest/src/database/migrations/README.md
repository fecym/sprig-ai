# 数据库迁移目录

此目录预留给 `drizzle-kit` 生成 SQL 迁移文件。

当前项目处于基础架构阶段，`src/database/schema/index.ts` 中还没有业务表，因此暂无迁移文件。后续新增表后，在 `backend-nest` 目录执行：

```bash
pnpm db:generate
pnpm db:migrate
```
