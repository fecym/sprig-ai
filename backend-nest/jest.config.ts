import type { Config } from 'jest';

const config: Config = {
  // NestJS 12 第一方包是 ESM-only。测试运行在 ESM 模式下，才能直接加载
  // @nestjs/common、@nestjs/core、@nestjs/terminus 等包。
  preset: 'ts-jest/presets/default-esm',
  extensionsToTreatAsEsm: ['.ts'],
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        useESM: true,
        // 测试代码由 ts-jest 转成 ESM；生产构建仍由 tsconfig.json 决定。
        tsconfig: {
          module: 'ESNext',
          moduleResolution: 'Bundler',
        },
      },
    ],
  },
  collectCoverageFrom: ['src/**/*.ts'],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
};

export default config;
