#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 把用户输入的资源名统一转换成 kebab-case。
 *
 * 支持：
 * - user
 * - llm-config
 * - llm_config
 * - LlmConfig
 *
 * 统一结果分别为 llm-config 等。拒绝路径分隔符和奇怪的字符，避免写到项目目录之外。
 */
export function normalizeResourceName(input) {
  const normalized = String(input)
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(normalized)) {
    throw new Error(
      `资源名不合法：${input}。请使用 user、llm-config 或 llm_config 这类格式。`,
    );
  }

  return normalized;
}

/** 少量常见不规则复数；其他资源名走规则复数化，也可通过 --plural 手工覆盖。 */
const IRREGULAR_PLURALS = {
  person: 'people',
  child: 'children',
  man: 'men',
  woman: 'women',
};

/** 对单个英文单词做规则复数化。 */
function pluralizeWord(word) {
  if (IRREGULAR_PLURALS[word]) {
    return IRREGULAR_PLURALS[word];
  }
  if (/(s|x|z|ch|sh)$/.test(word)) {
    return `${word}es`;
  }
  if (/[^aeiou]y$/.test(word)) {
    return `${word.slice(0, -1)}ies`;
  }
  return `${word}s`;
}

/**
 * 对复合资源名的最后一个单词做复数化。
 *
 * demo-note → demo-notes
 * llm-config → llm-configs
 * category → categories
 */
export function pluralizeResourceName(resourceName) {
  const normalized = normalizeResourceName(resourceName);
  const segments = normalized.split('-');
  const lastIndex = segments.length - 1;
  segments[lastIndex] = pluralizeWord(segments[lastIndex]);
  return segments.join('-');
}

/** kebab-case 转 PascalCase。 */
export function toPascalCase(value) {
  return normalizeResourceName(value)
    .split('-')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join('');
}

/** kebab-case 转 camelCase。 */
export function toCamelCase(value) {
  const pascal = toPascalCase(value);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

/** 资源名转数据库 snake_case。 */
export function toSnakeCase(value) {
  return normalizeResourceName(value).replace(/-/g, '_');
}

/** 根据资源名生成所有派生名称，模板和注册逻辑统一使用这一份结果。 */
export function buildNames(resourceName, pluralOverride) {
  const singularKebab = normalizeResourceName(resourceName);
  const pluralKebab = pluralOverride
    ? normalizeResourceName(pluralOverride)
    : pluralizeResourceName(singularKebab);

  const singularPascal = toPascalCase(singularKebab);
  const pluralPascal = toPascalCase(pluralKebab);
  const singularCamel = toCamelCase(singularKebab);
  const pluralCamel = toCamelCase(pluralKebab);
  const pluralSnake = toSnakeCase(pluralKebab);

  return {
    singularKebab,
    pluralKebab,
    singularPascal,
    pluralPascal,
    singularCamel,
    pluralCamel,
    pluralSnake,
    modelExportName: pluralCamel,
    modelEntityName: `${singularPascal}Entity`,
    newModelName: `New${singularPascal}`,
    moduleClass: `${pluralPascal}Module`,
    controllerClass: `${singularPascal}Controller`,
    serviceClass: `${singularPascal}Service`,
    createSchemaName: `create${singularPascal}Schema`,
    updateSchemaName: `update${singularPascal}Schema`,
    listQuerySchemaName: `list${pluralPascal}QuerySchema`,
    paramsSchemaName: `${singularCamel}ParamsSchema`,
    createInputType: `Create${singularPascal}Input`,
    updateInputType: `Update${singularPascal}Input`,
    listQueryType: `List${pluralPascal}Query`,
    paramsType: `${singularPascal}Params`,
    listResultType: `${singularPascal}ListResult`,
  };
}

/** 生成 Model：默认只有 id、name 和公共时间列，后续由开发者替换为真实字段。 */
function renderModel(names) {
  return `import {
  pgTable,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { timestamps } from '../database/columns/timestamps';

/**
 * ${names.singularPascal} 数据库 Model。
 *
 * 当前是生成器创建的通用骨架，默认只有一个 name 字段。
 * 开发真实业务时，请把 name 替换为业务字段，并同步更新 Schema、Service 和 Controller。
 */
export const ${names.modelExportName} = pgTable(
  '${names.pluralSnake}',
  {
    /** UUID 主键，由 PostgreSQL 生成。 */
    id: uuid('id').primaryKey().defaultRandom(),
    /** 通用占位名称；请替换成真实业务字段。 */
    name: varchar('name', { length: 100 }).notNull(),
    // 所有表统一包含 createdAt / updatedAt。
    ...timestamps(),
  },
  (table) => [uniqueIndex('ux_${names.pluralSnake}_name').on(table.name)],
);

/** 查询数据库后得到的完整记录类型。 */
export type ${names.modelEntityName} = typeof ${names.modelExportName}.$inferSelect;

/** 插入数据库时允许传入的字段类型。 */
export type ${names.newModelName} = typeof ${names.modelExportName}.$inferInsert;
`;
}

/** 生成 Zod 请求 Schema，作为本项目的 DTO 和运行时校验层。 */
function renderSchema(names) {
  return `import { z } from 'zod';

/**
 * ${names.singularPascal} 的 HTTP 入参 Schema。
 *
 * 当前使用 name 作为占位字段。请根据真实业务修改字段列表，
 * 并同步调整 Service 和 Controller。
 */

const nameSchema = z
  .string()
  .trim()
  .min(1, 'name 不能为空')
  .max(100, 'name 不能超过 100 个字符');

/** 创建请求体。 */
export const ${names.createSchemaName} = z
  .object({
    name: nameSchema,
  })
  .strict();

/** 更新请求体；至少要提供一个需要更新的字段。 */
export const ${names.updateSchemaName} = z
  .object({
    name: nameSchema.optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined, {
    message: '至少提供一个需要更新的字段',
  });

/** 分页查询参数。 */
export const ${names.listQuerySchemaName} = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    size: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

/** 路径参数中的记录 ID 必须是合法 UUID。 */
export const ${names.paramsSchemaName} = z.object({
  id: z.string().uuid('记录 ID 必须是合法的 UUID'),
});

export type ${names.createInputType} = z.infer<typeof ${names.createSchemaName}>;
export type ${names.updateInputType} = z.infer<typeof ${names.updateSchemaName}>;
export type ${names.listQueryType} = z.infer<typeof ${names.listQuerySchemaName}>;
export type ${names.paramsType} = z.infer<typeof ${names.paramsSchemaName}>;
`;
}

/** 生成 Service 通用 CRUD 骨架，演示 Drizzle 注入、分页和 AppError。 */
function renderService(names) {
  return `import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, desc, eq, ne } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { AppError } from '../common/errors/app-error';
import { ErrorCode } from '../common/errors/error-code';
import { schema } from '../database/schema';
import {
  ${names.modelExportName},
  type ${names.modelEntityName},
} from './${names.singularKebab}.model';
import type {
  ${names.createInputType},
  ${names.listQueryType},
  ${names.updateInputType},
} from './${names.singularKebab}.schema';

/** 分页列表返回结构，沿用项目统一的 { total, list } 约定。 */
export interface ${names.listResultType} {
  total: number;
  list: ${names.modelEntityName}[];
}

/**
 * ${names.singularPascal} 业务 Service 骨架。
 *
 * 生成后请按真实业务修改查询条件、业务规则和响应字段。
 * Controller 不直接操作数据库，所有 Drizzle 查询都放在这里。
 */
@Injectable()
export class ${names.serviceClass} {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  /** 分页查询列表。 */
  async list(query: ${names.listQueryType}): Promise<${names.listResultType}> {
    const totalQuery = this.db
      .select({ total: count() })
      .from(${names.modelExportName});

    const listQuery = this.db
      .select()
      .from(${names.modelExportName})
      .orderBy(desc(${names.modelExportName}.createdAt), desc(${names.modelExportName}.id))
      .limit(query.size)
      .offset((query.page - 1) * query.size);

    const [totalRows, list] = await Promise.all([totalQuery, listQuery]);

    return {
      total: totalRows[0]?.total ?? 0,
      list,
    };
  }

  /** 根据 ID 查询详情；不存在时抛出统一业务异常。 */
  async getById(id: string): Promise<${names.modelEntityName}> {
    const [record] = await this.db
      .select()
      .from(${names.modelExportName})
      .where(eq(${names.modelExportName}.id, id))
      .limit(1);

    if (!record) {
      throw this.createNotFoundError();
    }

    return record;
  }

  /** 创建记录，并处理 name 重复的通用业务错误。 */
  async create(input: ${names.createInputType}): Promise<${names.modelEntityName}> {
    const name = this.normalizeName(input.name);

    const [existing] = await this.db
      .select({ id: ${names.modelExportName}.id })
      .from(${names.modelExportName})
      .where(eq(${names.modelExportName}.name, name))
      .limit(1);

    if (existing) {
      throw this.createDuplicateError();
    }

    try {
      const [created] = await this.db
        .insert(${names.modelExportName})
        .values({ name })
        .returning();

      if (!created) {
        throw new AppError({
          code: ErrorCode.OPERATION_FAILED,
          message: '创建记录失败',
        });
      }

      return created;
    } catch (error) {
      if (isPostgresUniqueViolation(error)) {
        throw this.createDuplicateError();
      }
      throw error;
    }
  }

  /** 更新记录。 */
  async update(
    id: string,
    input: ${names.updateInputType},
  ): Promise<${names.modelEntityName}> {
    if (input.name === undefined) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: '至少提供一个需要更新的字段',
      });
    }

    const name = this.normalizeName(input.name);

    const [duplicate] = await this.db
      .select({ id: ${names.modelExportName}.id })
      .from(${names.modelExportName})
      .where(
        and(
          eq(${names.modelExportName}.name, name),
          ne(${names.modelExportName}.id, id),
        ),
      )
      .limit(1);

    if (duplicate) {
      throw this.createDuplicateError();
    }

    try {
      const [updated] = await this.db
        .update(${names.modelExportName})
        .set({ name })
        .where(eq(${names.modelExportName}.id, id))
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
        throw this.createDuplicateError();
      }
      throw error;
    }
  }

  /** 删除记录。 */
  async remove(id: string): Promise<void> {
    const [deleted] = await this.db
      .delete(${names.modelExportName})
      .where(eq(${names.modelExportName}.id, id))
      .returning({ id: ${names.modelExportName}.id });

    if (!deleted) {
      throw this.createNotFoundError();
    }
  }

  /** Service 层名称兜底校验，保证内部调用不经过 HTTP Pipe 时也安全。 */
  private normalizeName(name: string): string {
    const normalized = name.trim();
    if (normalized.length === 0 || normalized.length > 100) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'name 长度需为 1～100 个字符',
      });
    }
    return normalized;
  }

  private createNotFoundError(): AppError {
    return new AppError({
      code: ErrorCode.RESOURCE_NOT_FOUND,
      message: '记录不存在',
    });
  }

  private createDuplicateError(): AppError {
    return new AppError({
      code: ErrorCode.RESOURCE_ALREADY_EXISTS,
      message: '同名记录已存在',
    });
  }
}

/** PostgreSQL 唯一约束错误码为 23505，Drizzle 可能把原始错误包在 cause 中。 */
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
`;
}

/** 生成 Controller：只做路由、Zod 校验和调用 Service。 */
function renderController(names) {
  return `import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { ${names.serviceClass} } from './${names.singularKebab}.service';
import {
  ${names.createSchemaName},
  ${names.listQuerySchemaName},
  ${names.paramsSchemaName},
  ${names.updateSchemaName},
  type ${names.createInputType},
  type ${names.listQueryType},
  type ${names.paramsType},
  type ${names.updateInputType},
} from './${names.singularKebab}.schema';

/**
 * ${names.singularPascal} Controller 骨架。
 *
 * Controller 只负责 HTTP 层：路由、参数校验、调用 Service。
 * 不要在 Controller 中写 SQL、拼错误响应或写业务规则。
 */
@ApiTags('${names.pluralKebab}')
@Controller('${names.pluralKebab}')
export class ${names.controllerClass} {
  constructor(private readonly ${names.singularCamel}Service: ${names.serviceClass}) {}

  @Post()
  @ApiOperation({ summary: '创建${names.singularPascal}' })
  @ApiCreatedResponse({ description: '创建成功' })
  create(
    @Body({ schema: ${names.createSchemaName} })
    input: ${names.createInputType},
  ) {
    return this.${names.singularCamel}Service.create(input);
  }

  @Get()
  @ApiOperation({ summary: '分页查询${names.singularPascal}' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'size', required: false, example: 20 })
  @ApiOkResponse({ description: '查询成功' })
  list(
    @Query({ schema: ${names.listQuerySchemaName} })
    query: ${names.listQueryType},
  ) {
    return this.${names.singularCamel}Service.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: '查询${names.singularPascal}详情' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ description: '查询成功' })
  getById(
    @Param({ schema: ${names.paramsSchemaName} })
    params: ${names.paramsType},
  ) {
    return this.${names.singularCamel}Service.getById(params.id);
  }

  @Patch(':id')
  @ApiOperation({ summary: '更新${names.singularPascal}' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ description: '更新成功' })
  update(
    @Param({ schema: ${names.paramsSchemaName} })
    params: ${names.paramsType},
    @Body({ schema: ${names.updateSchemaName} })
    input: ${names.updateInputType},
  ) {
    return this.${names.singularCamel}Service.update(params.id, input);
  }

  @Delete(':id')
  @ApiOperation({ summary: '删除${names.singularPascal}' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ description: '删除成功' })
  async remove(
    @Param({ schema: ${names.paramsSchemaName} })
    params: ${names.paramsType},
  ): Promise<null> {
    await this.${names.singularCamel}Service.remove(params.id);
    return null;
  }
}
`;
}

/** 生成 Module，注册 Controller 和 Service。 */
function renderModule(names) {
  return `import { Module } from '@nestjs/common';
import { ${names.controllerClass} } from './${names.singularKebab}.controller';
import { ${names.serviceClass} } from './${names.singularKebab}.service';

/** ${names.singularPascal} 功能模块。 */
@Module({
  controllers: [${names.controllerClass}],
  providers: [${names.serviceClass}],
})
export class ${names.moduleClass} {}
`;
}

/** 生成最小 Schema 测试，避免生成完全空白的测试模板。 */
function renderSchemaSpec(names) {
  return `import { describe, expect, it } from '@jest/globals';
import {
  ${names.createSchemaName},
  ${names.listQuerySchemaName},
  ${names.paramsSchemaName},
  ${names.updateSchemaName},
} from './${names.singularKebab}.schema';

describe('${names.singularKebab}.schema', () => {
  it('创建 Schema 会清理 name 首尾空格', () => {
    expect(${names.createSchemaName}.parse({ name: '  示例名称  ' })).toEqual({
      name: '示例名称',
    });
  });

  it('更新 Schema 拒绝空对象', () => {
    expect(${names.updateSchemaName}.safeParse({}).success).toBe(false);
  });

  it('列表 Schema 会转换分页参数并补充默认值', () => {
    expect(${names.listQuerySchemaName}.parse({ page: '2', size: '10' })).toEqual({
      page: 2,
      size: 10,
    });
    expect(${names.listQuerySchemaName}.parse({})).toEqual({ page: 1, size: 20 });
  });

  it('路径参数 Schema 拒绝非法 UUID', () => {
    expect(${names.paramsSchemaName}.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
  });
});
`;
}

/** 在文件最后一个 import 后面插入新 import，保持顶部 import 区域整洁。 */
function insertImportStatement(source, importLine) {
  const matches = [...source.matchAll(/^import[\s\S]*?;\n/gm)];
  if (matches.length === 0) {
    return `${importLine}\n${source}`;
  }

  const lastMatch = matches[matches.length - 1];
  const insertAt = (lastMatch.index ?? 0) + lastMatch[0].length;
  return `${source.slice(0, insertAt)}${importLine}\n${source.slice(insertAt)}`;
}

/** 把新 Model 自动聚合到 database/schema/index.ts。 */
export function registerSchemaModel(source, names) {
  const importPath = `../../${names.pluralKebab}/${names.singularKebab}.model`;
  const importLine = `import { ${names.modelExportName} } from '${importPath}';`;

  let nextSource = source;
  if (!nextSource.includes(importPath)) {
    nextSource = insertImportStatement(nextSource, importLine);
  }

  const schemaRegex = /export const schema = \{([\s\S]*?)\} as const;/;
  const match = schemaRegex.exec(nextSource);
  if (!match) {
    throw new Error(
      '无法定位 src/database/schema/index.ts 中的 schema 对象，请手工聚合新 Model。',
    );
  }

  const body = match[1];
  if (new RegExp(`\\b${names.modelExportName}\\b`).test(body)) {
    return nextSource;
  }

  const existingLines = body
    .trim()
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => `  ${line.trim()}`)
    .join('\n');
  const existingBlock = existingLines ? `${existingLines}\n` : '';
  const replacement = `export const schema = {\n${existingBlock}  ${names.modelExportName},\n} as const;`;

  return (
    nextSource.slice(0, match.index) +
    replacement +
    nextSource.slice(match.index + match[0].length)
  );
}

/** 把新 Module 自动导入 AppModule，并加入 imports 数组。 */
export function registerAppModule(source, names) {
  const importPath = `./${names.pluralKebab}/${names.pluralKebab}.module`;
  const importLine = `import { ${names.moduleClass} } from '${importPath}';`;

  let nextSource = source;
  if (!nextSource.includes(importPath)) {
    nextSource = insertImportStatement(nextSource, importLine);
  }

  const importsStart = nextSource.indexOf('\n  imports: [');
  const providersStart = nextSource.indexOf('\n  providers: [', importsStart);
  if (importsStart === -1 || providersStart === -1) {
    throw new Error(
      '无法定位 src/app.module.ts 的 imports/providers 数组，请手工注册新 Module。',
    );
  }

  const importsBlock = nextSource.slice(importsStart, providersStart);
  if (new RegExp(`\\b${names.moduleClass}\\b`).test(importsBlock)) {
    return nextSource;
  }

  const importsClosing = nextSource.lastIndexOf('\n  ],', providersStart);
  if (importsClosing < importsStart) {
    throw new Error(
      '无法定位 AppModule 的 imports 数组结尾，请手工注册新 Module。',
    );
  }

  return (
    nextSource.slice(0, importsClosing) +
    `\n    ${names.moduleClass},` +
    nextSource.slice(importsClosing)
  );
}

/** 把新生成的 Model 加入 drizzle.config.ts 的迁移输入数组。 */
export function registerDrizzleSchemaModel(source, names) {
  const schemaPath = `./src/${names.pluralKebab}/${names.singularKebab}.model.ts`;
  if (source.includes(schemaPath)) {
    return source;
  }

  const schemaArrayRegex = /(schema:\s*\[)([\s\S]*?)(\])/;
  const match = schemaArrayRegex.exec(source);
  if (!match) {
    throw new Error(
      '无法定位 drizzle.config.ts 的 schema 数组，请手工加入新 Model 路径。',
    );
  }

  const entries = match[2]
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  entries.push(`'${schemaPath}'`);
  const formattedEntries = entries
    .map((entry) => `    ${entry.replace(/,$/, '')},`)
    .join('\n');
  const replacement = `${match[1]}\n${formattedEntries}\n  ${match[3]}`;

  return (
    source.slice(0, match.index) +
    replacement +
    source.slice(match.index + match[0].length)
  );
}

/** 构造本次生成计划；在真正写磁盘前就能完成所有校验和 dry-run 输出。 */
export function buildGenerationPlan(options) {
  const names = buildNames(options.resource, options.plural);
  const folder = names.pluralKebab;
  const basePath = `src/${folder}`;

  const files = [
    {
      path: `${basePath}/${names.singularKebab}.model.ts`,
      content: renderModel(names),
    },
    {
      path: `${basePath}/${names.singularKebab}.schema.ts`,
      content: renderSchema(names),
    },
    {
      path: `${basePath}/${names.singularKebab}.service.ts`,
      content: renderService(names),
    },
    {
      path: `${basePath}/${names.singularKebab}.controller.ts`,
      content: renderController(names),
    },
    {
      path: `${basePath}/${names.pluralKebab}.module.ts`,
      content: renderModule(names),
    },
  ];

  // 默认不生成测试文件；只有显式传 --with-test 时才创建最小 Schema 测试。
  if (options.withTest) {
    files.splice(2, 0, {
      path: `${basePath}/${names.singularKebab}.schema.spec.ts`,
      content: renderSchemaSpec(names),
    });
  }

  return { names, files, updates: [] };
}

/** 读取注册目标并计算更新内容，不立即写文件。 */
function buildRegistrationUpdates(root, names) {
  const schemaIndexPath = 'src/database/schema/index.ts';
  const appModulePath = 'src/app.module.ts';
  const drizzleConfigPath = 'drizzle.config.ts';
  const schemaIndexAbs = resolve(root, schemaIndexPath);
  const appModuleAbs = resolve(root, appModulePath);
  const drizzleConfigAbs = resolve(root, drizzleConfigPath);

  if (!existsSync(schemaIndexAbs)) {
    throw new Error(`找不到 ${schemaIndexPath}，无法自动聚合 Model。`);
  }
  if (!existsSync(appModuleAbs)) {
    throw new Error(`找不到 ${appModulePath}，无法自动注册 Module。`);
  }
  if (!existsSync(drizzleConfigAbs)) {
    throw new Error(`找不到 ${drizzleConfigPath}，无法登记新 Model 迁移入口。`);
  }

  const schemaSource = readFileSync(schemaIndexAbs, 'utf8');
  const appModuleSource = readFileSync(appModuleAbs, 'utf8');
  const drizzleConfigSource = readFileSync(drizzleConfigAbs, 'utf8');
  const nextSchemaSource = registerSchemaModel(schemaSource, names);
  const nextAppModuleSource = registerAppModule(appModuleSource, names);
  const nextDrizzleConfigSource = registerDrizzleSchemaModel(
    drizzleConfigSource,
    names,
  );

  const updates = [];
  if (nextSchemaSource !== schemaSource) {
    updates.push({ path: schemaIndexPath, content: nextSchemaSource });
  }
  if (nextAppModuleSource !== appModuleSource) {
    updates.push({ path: appModulePath, content: nextAppModuleSource });
  }
  if (nextDrizzleConfigSource !== drizzleConfigSource) {
    updates.push({
      path: drizzleConfigPath,
      content: nextDrizzleConfigSource,
    });
  }

  return updates;
}

/** 项目安装了 Prettier 时自动格式化生成文件，让第一次生成就符合代码风格。 */
function tryFormatFiles(root, relativePaths) {
  const executableName =
    process.platform === 'win32' ? 'prettier.cmd' : 'prettier';
  const prettierPath = resolve(root, 'node_modules', '.bin', executableName);
  if (!existsSync(prettierPath)) {
    return false;
  }

  execFileSync(prettierPath, ['--write', ...relativePaths], {
    cwd: root,
    stdio: 'ignore',
  });
  return true;
}

/**
 * 执行生成器。
 *
 * 所有目标文件都先检查是否已存在；只要有一个冲突就整体中止，避免只写了一半。
 */
export function runGenerator(options) {
  const root = resolve(options.root ?? process.cwd());
  const plan = buildGenerationPlan(options);

  const existingFiles = plan.files
    .map((file) => file.path)
    .filter((relativePath) => existsSync(resolve(root, relativePath)));
  if (existingFiles.length > 0) {
    throw new Error(
      `以下文件已经存在，生成器不会覆盖：\n${existingFiles
        .map((file) => `- ${file}`)
        .join('\n')}`,
    );
  }

  const updates = options.register
    ? buildRegistrationUpdates(root, plan.names)
    : [];

  if (!options.dryRun) {
    for (const file of plan.files) {
      const absolutePath = resolve(root, file.path);
      mkdirSync(dirname(absolutePath), { recursive: true });
      writeFileSync(absolutePath, file.content, 'utf8');
    }

    for (const update of updates) {
      writeFileSync(resolve(root, update.path), update.content, 'utf8');
    }
  }

  const formatted = options.dryRun
    ? false
    : tryFormatFiles(root, [
        ...plan.files.map((file) => file.path),
        ...updates.map((update) => update.path),
      ]);

  return {
    names: plan.names,
    created: plan.files.map((file) => file.path),
    updated: updates.map((update) => update.path),
    dryRun: Boolean(options.dryRun),
    registered: Boolean(options.register),
    formatted,
  };
}

/** 打印 CLI 帮助。 */
export function printHelp() {
  console.log(`用法：
  pnpm generate:module <resource> [options]

示例：
  pnpm generate:module user
  pnpm generate:module llm-config
  pnpm generate:module user --dry-run
  pnpm generate:module person --plural people
  pnpm generate:module user --no-register
  pnpm generate:module user --with-test

选项：
  --plural <name>   手工指定复数资源名
  --dry-run         只显示将要创建/修改的文件，不写磁盘
  --no-register     不自动修改 app.module.ts 和 database/schema/index.ts
  --with-test       额外生成一个最小 Schema 测试（默认不生成）
  --root <path>     指定项目根目录，默认当前目录
  -h, --help        显示帮助`);
}

/** 解析命令行参数。 */
export function parseCliArgs(argv) {
  const options = {
    resource: null,
    plural: null,
    dryRun: false,
    register: true,
    withTest: false,
    root: process.cwd(),
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '-h' || argument === '--help') {
      options.help = true;
      continue;
    }
    if (argument === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (argument === '--no-register') {
      options.register = false;
      continue;
    }
    if (argument === '--with-test') {
      options.withTest = true;
      continue;
    }
    if (argument === '--plural' || argument === '--root') {
      const value = argv[index + 1];
      if (!value) {
        throw new Error(`${argument} 后必须提供一个值。`);
      }
      index += 1;
      if (argument === '--plural') {
        options.plural = value;
      } else {
        options.root = value;
      }
      continue;
    }
    if (argument.startsWith('--')) {
      throw new Error(`不支持的参数：${argument}`);
    }
    if (options.resource) {
      throw new Error(`只能指定一个资源名，收到了多余参数：${argument}`);
    }
    options.resource = argument;
  }

  if (!options.help && !options.resource) {
    throw new Error(
      '缺少资源名，请执行 pnpm generate:module --help 查看用法。',
    );
  }

  return options;
}

/** 执行 CLI 并输出结果。 */
export function main(argv = process.argv.slice(2)) {
  try {
    const options = parseCliArgs(argv);
    if (options.help) {
      printHelp();
      return;
    }

    const result = runGenerator(options);
    const prefix = result.dryRun ? '[dry-run] ' : '';

    for (const file of result.created) {
      console.log(`${prefix}CREATE ${file}`);
    }
    for (const file of result.updated) {
      console.log(`${prefix}UPDATE ${file}`);
    }

    if (!result.dryRun && !result.formatted) {
      console.warn('未找到本地 Prettier，请生成后手动执行 pnpm format。');
    }

    if (!result.registered) {
      console.log(
        '未自动注册：请手工把 Model 加入 database/schema/index.ts，把 Module 加入 app.module.ts。',
      );
    }

    console.log(`\n下一步：`);
    console.log(`  1. 修改生成文件中的 name 占位字段和业务逻辑；`);
    console.log(
      `  2. 执行 pnpm db:generate --name create_${result.names.pluralSnake}`,
    );
    console.log('  3. 检查生成的 SQL，确认表归属后再执行 pnpm db:migrate');
    console.log('  4. 仅针对关键业务链路补充必要测试');
  } catch (error) {
    console.error(
      `生成失败：${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  main();
}
