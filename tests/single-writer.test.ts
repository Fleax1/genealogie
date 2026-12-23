import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const server = join(import.meta.dirname, '../server')

describe('service d’écriture unique', () => {
  it('est le seul dossier du serveur qui modifie la base', () => {
    const writers = readdirSync(server, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => {
        const code = readFileSync(join(server, file), 'utf8')
        return /\b(db|tx)\s*\.(insert|update|delete)\(|\b(INSERT INTO|DELETE FROM|UPDATE \w+ SET)\b/i.test(code)
      })
    const isInService = (file: string) => dirname(file) === join('trees', 'writer')
    expect(writers.filter((file) => !isInService(file))).toEqual([])
    // Sans cela, une recherche qui ne trouve plus rien passerait pour un succès.
    expect(writers).toContain(join('trees', 'writer', 'records.ts'))
  })
})
