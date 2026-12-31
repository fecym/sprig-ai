import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

/**
 * Drizzle Kit 配置。
 *
 * 当前只搭基础架构，schema 文件为空，因此暂时不会生成业务迁移。
 * 后续在 src/database/schema 中新增表后，可在 backend-nest 目录执行：
 *   pnpm db:generate   # 根据 schema 生成 SQL 迁移
 *   pnpm db:migrate    # 执行迁移
 *   pnpm db:studio     # 打开数据查看界面
 */
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    '缺少 DATABASE_URL。请先复制 .env.example 为 .env 并配置本地 PostgreSQL 连接串。',
  );
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: './src/database/migrations',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
});
