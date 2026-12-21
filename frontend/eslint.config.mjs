import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'

export default defineConfigWithVueTs(
  {
    ignores: ['dist/**', 'coverage/**'],
  },
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
  pluginVue.configs['flat/essential'],
  vueTsConfigs.recommended,
  {
    rules: {
      'vue/multi-word-component-names': 'off',
      // 前端代码统一 camelCase；常量允许 UPPER_CASE，类型和组件使用 PascalCase。
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'default', format: ['camelCase'], leadingUnderscore: 'allow' },
        {
          selector: 'variable',
          format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
          leadingUnderscore: 'allow',
        },
        { selector: 'parameter', format: ['camelCase'], leadingUnderscore: 'allow' },
        // 外部协议键、HTTP Header、Vue 事件名等必须带引号的字符串键不受变量命名规则限制。
        { selector: 'property', modifiers: ['requiresQuotes'], format: null },
        { selector: 'typeProperty', modifiers: ['requiresQuotes'], format: null },
        { selector: 'property', format: ['camelCase', 'UPPER_CASE'], leadingUnderscore: 'allow' },
        { selector: 'typeProperty', format: ['camelCase'], leadingUnderscore: 'allow' },
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'import', format: ['camelCase', 'PascalCase'] },
      ],
    },
  },
  {
    // Vite 注入的环境变量名由构建工具规定，必须保持 VITE_* 大写格式。
    files: ['env.d.ts'],
    rules: {
      '@typescript-eslint/naming-convention': 'off',
    },
  },
)
