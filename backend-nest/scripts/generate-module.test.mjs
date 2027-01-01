import assert from 'node:assert/strict';
import {
  mkdtempSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import {
  buildNames,
  normalizeResourceName,
  parseCliArgs,
  pluralizeResourceName,
  runGenerator,
} from './generate-module.mjs';

/** 创建最小项目结构，避免测试修改真实 backend-nest 文件。 */
function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'sprig-module-generator-'));

  writeFile(
    'src/app.module.ts',
    `import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    HealthModule,
  ],
  providers: [
    { provide: 'TEST_PROVIDER', useValue: true },
  ],
})
export class AppModule {}
`,
  );

  writeFile(
    'src/database/schema/index.ts',
    `import { demoNotes } from '../../demo-notes/demo-note.model';

export const schema = {
  demoNotes,
} as const;
`,
  );

  writeFile(
    'drizzle.config.ts',
    `import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/demo-notes/demo-note.model.ts'],
  out: './src/database/migrations',
});
`,
  );

  function writeFile(relativePath, content) {
    const absolutePath = join(root, relativePath);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, content, 'utf8');
  }

  return root;
}

describe('generate-module 命名转换', () => {
  it('把 camelCase、snake_case 统一转为 kebab-case', () => {
    assert.equal(normalizeResourceName('LlmConfig'), 'llm-config');
    assert.equal(normalizeResourceName('llm_config'), 'llm-config');
    assert.equal(normalizeResourceName('llm-config'), 'llm-config');
  });

  it('按规则生成复数并支持复合资源名', () => {
    assert.equal(pluralizeResourceName('demo-note'), 'demo-notes');
    assert.equal(pluralizeResourceName('llm-config'), 'llm-configs');
    assert.equal(pluralizeResourceName('category'), 'categories');
    assert.equal(pluralizeResourceName('status'), 'statuses');
    assert.equal(pluralizeResourceName('person'), 'people');
  });

  it('生成项目统一命名', () => {
    const names = buildNames('llm-config');

    assert.equal(names.singularKebab, 'llm-config');
    assert.equal(names.pluralKebab, 'llm-configs');
    assert.equal(names.pluralSnake, 'llm_configs');
    assert.equal(names.modelExportName, 'llmConfigs');
    assert.equal(names.modelEntityName, 'LlmConfigEntity');
    assert.equal(names.moduleClass, 'LlmConfigsModule');
    assert.equal(names.controllerClass, 'LlmConfigController');
    assert.equal(names.serviceClass, 'LlmConfigService');
    assert.equal(names.createSchemaName, 'createLlmConfigSchema');
    assert.equal(names.listQuerySchemaName, 'listLlmConfigsQuerySchema');
  });
});

describe('generate-module CLI 参数', () => {
  it('解析资源名和选项', () => {
    const options = parseCliArgs([
      'llm-config',
      '--dry-run',
      '--no-register',
      '--with-test',
      '--plural',
      'llm-configs',
    ]);

    assert.equal(options.resource, 'llm-config');
    assert.equal(options.plural, 'llm-configs');
    assert.equal(options.dryRun, true);
    assert.equal(options.register, false);
    assert.equal(options.withTest, true);
  });

  it('缺少资源名时报错', () => {
    assert.throws(() => parseCliArgs([]), /缺少资源名/);
  });
});

describe('generate-module 文件生成', () => {
  it('dry-run 只返回计划，不创建或修改文件', () => {
    const root = createFixture();
    try {
      const schemaBefore = readFileSync(
        join(root, 'src/database/schema/index.ts'),
        'utf8',
      );
      const appModuleBefore = readFileSync(
        join(root, 'src/app.module.ts'),
        'utf8',
      );

      const result = runGenerator({
        root,
        resource: 'user',
        plural: null,
        dryRun: true,
        register: true,
      });

      assert.equal(result.created.length, 5);
      assert.equal(result.updated.length, 3);
      assert.equal(existsSync(join(root, 'src/users/user.model.ts')), false);
      assert.equal(
        readFileSync(join(root, 'src/database/schema/index.ts'), 'utf8'),
        schemaBefore,
      );
      assert.equal(
        readFileSync(join(root, 'src/app.module.ts'), 'utf8'),
        appModuleBefore,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('生成符合项目约定的文件并自动注册', () => {
    const root = createFixture();
    try {
      const result = runGenerator({
        root,
        resource: 'user',
        plural: null,
        dryRun: false,
        register: true,
      });

      assert.deepEqual(result.created, [
        'src/users/user.model.ts',
        'src/users/user.schema.ts',
        'src/users/user.service.ts',
        'src/users/user.controller.ts',
        'src/users/users.module.ts',
      ]);
      assert.equal(
        existsSync(join(root, 'src/users/user.schema.spec.ts')),
        false,
      );

      const model = readFileSync(join(root, 'src/users/user.model.ts'), 'utf8');
      assert.match(model, /export const users = pgTable\(\s*'users'/);
      assert.match(model, /\.\.\.timestamps\(\)/);
      assert.match(model, /uniqueIndex\('ux_users_name'\)/);

      const schema = readFileSync(
        join(root, 'src/users/user.schema.ts'),
        'utf8',
      );
      assert.match(schema, /export const createUserSchema/);
      assert.match(schema, /export const updateUserSchema/);
      assert.match(schema, /export const listUsersQuerySchema/);

      const service = readFileSync(
        join(root, 'src/users/user.service.ts'),
        'utf8',
      );
      assert.match(service, /@InjectDrizzle\(\)/);
      assert.match(service, /AppError/);
      assert.match(service, /Promise\.all/);

      const controller = readFileSync(
        join(root, 'src/users/user.controller.ts'),
        'utf8',
      );
      assert.match(controller, /@Controller\('users'\)/);
      assert.match(controller, /@Body\(\{ schema: createUserSchema \}\)/);

      const schemaIndex = readFileSync(
        join(root, 'src/database/schema/index.ts'),
        'utf8',
      );
      assert.match(
        schemaIndex,
        /import \{ users \} from '\.\.\/\.\.\/users\/user\.model';/,
      );
      assert.match(schemaIndex, /  users,/);

      const appModule = readFileSync(join(root, 'src/app.module.ts'), 'utf8');
      assert.match(
        appModule,
        /import \{ UsersModule \} from '\.\/users\/users\.module';/,
      );
      assert.match(appModule, /    UsersModule,/);

      const drizzleConfig = readFileSync(
        join(root, 'drizzle.config.ts'),
        'utf8',
      );
      assert.match(drizzleConfig, /\.\/src\/users\/user\.model\.ts/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('--no-register 时不修改 AppModule 和 schema 聚合文件', () => {
    const root = createFixture();
    try {
      const schemaBefore = readFileSync(
        join(root, 'src/database/schema/index.ts'),
        'utf8',
      );
      const appModuleBefore = readFileSync(
        join(root, 'src/app.module.ts'),
        'utf8',
      );

      const result = runGenerator({
        root,
        resource: 'user',
        plural: null,
        dryRun: false,
        register: false,
      });

      assert.equal(result.updated.length, 0);
      assert.equal(
        readFileSync(join(root, 'src/database/schema/index.ts'), 'utf8'),
        schemaBefore,
      );
      assert.equal(
        readFileSync(join(root, 'src/app.module.ts'), 'utf8'),
        appModuleBefore,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('只有显式 --with-test 才生成 Schema 测试文件', () => {
    const root = createFixture();
    try {
      const result = runGenerator({
        root,
        resource: 'user',
        plural: null,
        dryRun: false,
        register: false,
        withTest: true,
      });

      assert.equal(result.created.length, 6);
      assert.equal(
        existsSync(join(root, 'src/users/user.schema.spec.ts')),
        true,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('目标文件已存在时整体中止，不覆盖现有代码', () => {
    const root = createFixture();
    try {
      runGenerator({
        root,
        resource: 'user',
        plural: null,
        dryRun: false,
        register: true,
      });

      assert.throws(
        () =>
          runGenerator({
            root,
            resource: 'user',
            plural: null,
            dryRun: false,
            register: true,
          }),
        /已经存在/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
