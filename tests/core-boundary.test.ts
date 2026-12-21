import { join } from 'node:path'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const eslint = new ESLint({ cwd: root })

async function lintErrors(code: string, file: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(root, file) })
  return (result?.messages ?? [])
    .filter((message) => message.severity === 2)
    .map((message) => message.ruleId ?? message.message)
}

const forbidden = [
  'vue',
  'vue/server-renderer',
  'vue-router',
  '@vue/reactivity',
  '@nuxt/ui',
  'hono',
  'hono/cookie',
  '@hono/node-server',
  'drizzle-orm',
  'drizzle-orm/better-sqlite3',
  'drizzle-kit',
  '../server/config.ts',
  '../../web/src/main.ts',
  'node:fs',
]

describe('frontière de core/', () => {
  it.each(forbidden)('refuse « %s » sous toutes les formes d’import', async (name) => {
    const forms = [
      `import * as lib from '${name}'\nexport const value = lib\n`,
      `import type { Thing } from '${name}'\nexport type Value = Thing\n`,
      `export * from '${name}'\n`,
      `export const value = import('${name}')\n`,
    ]
    for (const code of forms) {
      for (const file of ['core/example.ts', 'core/gedcom/example.ts']) {
        expect(await lintErrors(code, file), `${file} : ${code}`).toContainEqual(
          expect.stringMatching(/^no-restricted-/),
        )
      }
    }
  })

  it('accepte un import interne à core/', async () => {
    const code = `import { APP_NAME } from './app.ts'\nexport const value = APP_NAME\n`
    expect(await lintErrors(code, 'core/example.ts')).toEqual([])
  })

  it('laisse le serveur importer Hono et core/', async () => {
    const code = `import { Hono } from 'hono'\nimport { APP_NAME } from '../core/app.ts'\nexport const value = [Hono, APP_NAME]\n`
    expect(await lintErrors(code, 'server/example.ts')).toEqual([])
  })
})
