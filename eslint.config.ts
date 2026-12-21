import js from '@eslint/js'
import vue from 'eslint-plugin-vue'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import ts from 'typescript-eslint'

// core/ tourne dans le navigateur et sur le serveur : aucune dépendance à l'un ou à l'autre.
const forbiddenInCore =
  '^(vue|vue-.*|@vue|@vueuse|@nuxt|hono|@hono|drizzle-.*|better-sqlite3)(/|$)|^node:|(^|/)(server|web)/'
const coreMessage = 'core/ reste en TypeScript pur : ni Vue, ni Hono, ni Drizzle, ni server/, ni web/.'

export default defineConfig(
  globalIgnores(['dist', 'data', 'coverage', 'test-results', 'playwright-report', 'web/*.d.ts']),
  js.configs.recommended,
  ts.configs.recommended,
  vue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: ts.parser } },
  },
  {
    // TypeScript vérifie déjà les noms inconnus, et la mise en forme n'est pas l'objet du lint.
    rules: {
      'no-undef': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
    },
  },
  { files: ['web/**'], languageOptions: { globals: globals.browser } },
  {
    files: ['core/**/*.ts'],
    ignores: ['core/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: forbiddenInCore, message: coreMessage }] },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: `ImportExpression[source.value=/${forbiddenInCore.replaceAll('/', '\\u002F')}/]`,
          message: coreMessage,
        },
      ],
    },
  },
)
