import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readConfig } from './config.ts'

describe('readConfig', () => {
  it('applique des valeurs par défaut accessibles depuis la machine locale seulement', () => {
    expect(readConfig({})).toEqual({
      host: '127.0.0.1',
      port: 3000,
      dataDir: resolve('data/app'),
    })
  })

  it('lit les variables d’environnement', () => {
    expect(readConfig({ HOST: '0.0.0.0', PORT: '8080', DATA_DIR: '/data' })).toEqual({
      host: '0.0.0.0',
      port: 8080,
      dataDir: resolve('/data'),
    })
  })

  it.each(['abc', '0', '70000', '80.5'])('refuse le port « %s »', (port) => {
    expect(() => readConfig({ PORT: port })).toThrow(/PORT/)
  })
})
