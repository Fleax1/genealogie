import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { generateKeys } from './backup/keys.ts'
import { readConfig } from './config.ts'

const google = {
  PUBLIC_URL: 'https://genealogie.example/',
  OWNER_EMAIL: 'Proprietaire@Example.com',
  GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret-google',
  SESSION_SECRET: 'x'.repeat(32),
}
let keys: Awaited<ReturnType<typeof generateKeys>>
let online: Record<string, string>
beforeAll(async () => {
  keys = await generateKeys()
  online = { NODE_ENV: 'production', HOST: '0.0.0.0', ...google, BACKUP_PUBLIC_KEY: keys.publicKey, BACKUP_DIR: '/backups' }
})

describe('readConfig', () => {
  it('fonctionne sans aucun réglage, pour la machine locale seulement', () => {
    expect(readConfig({})).toEqual({
      host: '127.0.0.1',
      port: 3000,
      dataDir: resolve('data/app'),
      access: { mode: 'local' },
      backup: undefined,
    })
  })

  it('lit les variables d’environnement', () => {
    expect(readConfig({ ...online, PORT: '8080', DATA_DIR: '/data' })).toEqual({
      host: '0.0.0.0',
      port: 8080,
      dataDir: resolve('/data'),
      access: {
        mode: 'google',
        publicUrl: 'https://genealogie.example',
        ownerEmails: ['proprietaire@example.com'],
        clientId: 'client',
        clientSecret: 'secret-google',
        sessionSecret: 'x'.repeat(32),
      },
      backup: { folder: resolve('/backups'), publicKey: keys.publicKey },
    })
  })

  it.each(['abc', '0', '70000', '80.5'])('refuse le port « %s »', (port) => {
    expect(() => readConfig({ PORT: port })).toThrow(/PORT/)
  })
})

describe('mode sans connexion', () => {
  it('est refusé en production, même sur la machine locale', () => {
    expect(() => readConfig({ NODE_ENV: 'production' })).toThrow(/connexion n’est pas configurée/)
  })

  it.each(['0.0.0.0', '::', '192.168.1.10'])('est refusé quand l’appli écoute le réseau : %s', (host) => {
    expect(() => readConfig({ HOST: host })).toThrow(/HOST/)
  })

  it.each(Object.keys(google))('n’est jamais un repli quand %s manque', (name) => {
    expect(() => readConfig({ ...google, [name]: ' ' })).toThrow(name)
    expect(() => readConfig({ ...online, [name]: undefined })).toThrow(name)
  })
})

describe('réglages de la mise en ligne', () => {
  it.each(['http://genealogie.example', 'genealogie.example', 'https://genealogie.example/appli', 'ftp://genealogie.example'])(
    'refuse l’adresse « %s »',
    (url) => expect(() => readConfig({ ...online, PUBLIC_URL: url })).toThrow(/PUBLIC_URL/),
  )

  it('accepte http pour un essai sur la machine locale', () => {
    expect(readConfig({ ...online, PUBLIC_URL: 'http://127.0.0.1:3200' }).access).toMatchObject({ publicUrl: 'http://127.0.0.1:3200' })
  })

  it('accepte plusieurs adresses, avec ou sans espaces et répétitions', () => {
    const { access } = readConfig({ ...online, OWNER_EMAIL: 'A@example.com, b@example.com,a@example.com' })
    expect(access).toMatchObject({ ownerEmails: ['a@example.com', 'b@example.com'] })
  })

  it.each(['a@example.com b@example.com', 'a@example.com,', 'proprietaire'])('refuse l’adresse e-mail « %s »', (email) => {
    expect(() => readConfig({ ...online, OWNER_EMAIL: email })).toThrow(/OWNER_EMAIL/)
  })

  it('refuse un secret trop court', () => {
    expect(() => readConfig({ ...online, SESSION_SECRET: 'court' })).toThrow(/SESSION_SECRET/)
  })

  it('exige les sauvegardes', () => {
    expect(() => readConfig({ ...online, BACKUP_PUBLIC_KEY: '' })).toThrow(/BACKUP_PUBLIC_KEY/)
    expect(() => readConfig({ ...online, BACKUP_DIR: '' })).toThrow(/BACKUP_DIR/)
  })

  it('refuse la clé privée à la place de la clé publique, sans la répéter', () => {
    const read = () => readConfig({ ...online, BACKUP_PUBLIC_KEY: keys.privateKey })
    expect(read).toThrow(/clé publique/)
    expect(read).not.toThrow(keys.privateKey)
  })
})
