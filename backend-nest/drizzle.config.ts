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
  // 全项目 Model 统一使用 *.model.ts 命名，Drizzle Kit 会自动扫描并生成迁移。
  schema: './src/**/*.model.ts',
  out: './src/database/migrations',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
} as Config);
