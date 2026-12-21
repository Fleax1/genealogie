import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const server = join(import.meta.dirname, '../server')

describe('service d’écriture unique', () => {
  it('est le seul fichier du serveur qui modifie la base', () => {
    const writers = readdirSync(server, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => {
        const code = readFileSync(join(server, file), 'utf8')
        return /\b(db|tx)\s*\.(insert|update|delete)\(|\b(INSERT INTO|DELETE FROM|UPDATE \w+ SET)\b/i.test(code)
      })
    expect(writers).toEqual([join('trees', 'writer.ts')])
  })
})
