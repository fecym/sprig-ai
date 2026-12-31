import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, desc, eq, ne } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code';
import { schema } from '../database/schema';
import { demoNotes, type DemoNoteEntity } from './demo-note.model';
import type {
  CreateDemoNoteInput,
  ListDemoNotesQuery,
  UpdateDemoNoteInput,
} from './demo-note.schema';

/** 分页列表返回结构，沿用项目统一的 { total, list } 约定。 */
export interface DemoNoteListResult {
  total: number;
  list: DemoNoteEntity[];
}

/**
 * 示例记录业务 Service。
 *
 * 分层职责：
 * - Controller 只处理 HTTP 参数与路由；
 * - Service 处理业务规则、数据库查询和异常；
 * - Drizzle Model 定义表结构与类型。
 *
 * 这里通过构造函数依赖注入 Drizzle，而不是在方法内 new 数据库连接，
 * 这样 Nest 容器可以统一管理连接池，测试也能替换数据库实例。
 */
@Injectable()
export class DemoNoteService {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  /**
   * 分页查询示例记录。
   *
   * 排序固定为“创建时间倒序 + ID 倒序”，第二条排序用于避免同一毫秒内
   * 多条记录顺序不稳定，导致翻页时出现重复或遗漏。
   */
  async list(query: ListDemoNotesQuery): Promise<DemoNoteListResult> {
    const filter =
      query.isPublished === undefined
        ? undefined
        : eq(demoNotes.isPublished, query.isPublished);

    const totalQuery = this.db
      .select({ total: count() })
      .from(demoNotes)
      .where(filter);

    const listQuery = this.db
      .select()
      .from(demoNotes)
      .where(filter)
      .orderBy(desc(demoNotes.createdAt), desc(demoNotes.id))
      .limit(query.size)
      .offset((query.page - 1) * query.size);

    // 总数和列表互不依赖，并发查询减少一次串行等待。
    const [totalRows, list] = await Promise.all([totalQuery, listQuery]);

    return {
      total: totalRows[0]?.total ?? 0,
      list,
    };
  }

  /** 根据 ID 查询单条记录；不存在时抛业务异常，由全局过滤器返回 404。 */
  async getById(id: string): Promise<DemoNoteEntity> {
    const [note] = await this.db
      .select()
      .from(demoNotes)
      .where(eq(demoNotes.id, id))
      .limit(1);

    if (!note) {
      throw this.createNotFoundError();
    }

    return note;
  }

  /** 创建示例记录，并演示通用重复数据错误码与数据库唯一索引兜底。 */
  async create(input: CreateDemoNoteInput): Promise<DemoNoteEntity> {
    const title = this.normalizeTitle(input.title);
    const content = this.normalizeContent(input.content);

    const [existing] = await this.db
      .select({ id: demoNotes.id })
      .from(demoNotes)
      .where(eq(demoNotes.title, title))
      .limit(1);

    if (existing) {
      throw this.createDuplicateTitleError();
    }

    try {
      const [created] = await this.db
        .insert(demoNotes)
        .values({
          title,
          content,
          isPublished: input.isPublished,
        })
        .returning();

      if (!created) {
        throw new AppError({
          code: ErrorCode.OPERATION_FAILED,
          message: '创建示例记录失败',
        });
      }

      return created;
    } catch (error) {
      // 两次请求同时通过上面的查重时，数据库唯一索引会拦住后写入的一条。
      if (isPostgresUniqueViolation(error)) {
        throw this.createDuplicateTitleError();
      }
      throw error;
    }
  }

  /** 只更新调用方传入的字段，未传字段保持原值。 */
  async update(
    id: string,
    input: UpdateDemoNoteInput,
  ): Promise<DemoNoteEntity> {
    const values: Partial<{
      title: string;
      content: string;
      isPublished: boolean;
    }> = {};

    if (input.title !== undefined) {
      values.title = this.normalizeTitle(input.title);
    }
    if (input.content !== undefined) {
      values.content = this.normalizeContent(input.content);
    }
    if (input.isPublished !== undefined) {
      values.isPublished = input.isPublished;
    }

    // HTTP 层的 Zod 已经限制空对象；这里再兜底一次，保护服务间直接调用。
    if (Object.keys(values).length === 0) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '至少提供一个需要更新的字段',
      });
    }

    if (values.title !== undefined) {
      const [duplicate] = await this.db
        .select({ id: demoNotes.id })
        .from(demoNotes)
        .where(and(eq(demoNotes.title, values.title), ne(demoNotes.id, id)))
        .limit(1);

      if (duplicate) {
        throw this.createDuplicateTitleError();
      }
    }

    try {
      const [updated] = await this.db
        .update(demoNotes)
        .set(values)
        .where(eq(demoNotes.id, id))
        .returning();

      if (!updated) {
        throw this.createNotFoundError();
      }

      return updated;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (isPostgresUniqueViolation(error)) {
        throw this.createDuplicateTitleError();
      }
      throw error;
    }
  }

  /** 删除指定记录；不存在时同样返回 RESOURCE_NOT_FOUND。 */
  async remove(id: string): Promise<void> {
    const [deleted] = await this.db
      .delete(demoNotes)
      .where(eq(demoNotes.id, id))
      .returning({ id: demoNotes.id });

    if (!deleted) {
      throw this.createNotFoundError();
    }
  }

  /**
   * Service 层标题兜底规则。
   *
   * Controller 的 Zod 负责 HTTP 入参，但其他 Service 直接调用本方法时不会经过
   * HTTP Pipe，因此核心业务不变量仍应在 Service 中保留。
   */
  private normalizeTitle(title: string): string {
    const normalized = title.trim();
    if (normalized.length === 0 || normalized.length > 100) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '标题长度需为 1～100 个字符',
      });
    }
    return normalized;
  }

  /** Service 层正文长度兜底，避免内部调用绕过 HTTP Schema 写入超大内容。 */
  private normalizeContent(content: string): string {
    if (content.length > 5000) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '内容不能超过 5000 个字符',
      });
    }
    return content;
  }

  /** 统一的“记录不存在”异常，避免在每个方法里重复拼业务码。 */
  private createNotFoundError(): AppError {
    return new AppError({
      code: ErrorCode.RESOURCE_NOT_FOUND,
      message: '示例记录不存在',
    });
  }

  /** 统一的“标题重复”异常，复用通用业务码而不是创建 demo 专属码。 */
  private createDuplicateTitleError(): AppError {
    return new AppError({
      code: ErrorCode.RESOURCE_ALREADY_EXISTS,
      message: '同名示例记录已存在',
    });
  }
}

/**
 * 判断 Drizzle / pg 是否抛出 PostgreSQL 23505 唯一约束错误。
 *
 * Drizzle 有时会把驱动异常包在 cause 中，因此这里递归检查 cause，
 * 既兼容原始 pg 错误，也兼容被包装后的查询错误。
 */
function isPostgresUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const candidate = error as { code?: unknown; cause?: unknown };
  if (candidate.code === '23505') {
    return true;
  }

  return candidate.cause ? isPostgresUniqueViolation(candidate.cause) : false;
}
