import 'dotenv/config';
import { defineConfig, Config } from 'drizzle-kit';

/**
 * Drizzle Kit 配置。
 *
 * 所有模块的数据库 Model 统一命名为 *.model.ts。修改 Model 后可在
 * backend-nest 目录执行：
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
  // 迁移输入必须显式列出由 Drizzle 拥有结构的 Model。
  // users / user_tokens 当前仍由 Alembic 管理，因此不能放进这里，否则
  // db:generate 会尝试在已有数据库上重新 CREATE TABLE。
  // 新生成的 Nest 自有模块会由 scripts/generate-module.mjs 自动登记。
  schema: ['./src/demo-notes/demo-note.model.ts'],
  out: './src/database/migrations',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
} as Config);
