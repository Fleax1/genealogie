import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from './app.ts'

let root: string
let dataDir: string
let webDir: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'genealogie-'))
  dataDir = join(root, 'data')
  webDir = join(root, 'web')
  await mkdir(join(webDir, 'assets'), { recursive: true })
  await writeFile(join(webDir, 'index.html'), '<p>page</p>')
  await writeFile(join(webDir, 'assets', 'app.js'), 'const ok = 1')
  await writeFile(join(root, 'secret.txt'), 'secret')
})

afterEach(() => rm(root, { recursive: true, force: true }))

describe('/api/health', () => {
  it('répond 200 quand le dossier de données accepte l’écriture, sans laisser de trace', async () => {
    const response = await createApp({ dataDir, webDir }).request('/api/health')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok', storage: 'ok' })
    expect(await readdir(dataDir)).toEqual([])
  })

  it('donne la version de l’image, pour savoir laquelle est en ligne', async () => {
    const response = await createApp({ dataDir, webDir, version: 'abc123' }).request('/api/health')
    expect(await response.json()).toEqual({ status: 'ok', storage: 'ok', version: 'abc123' })
  })

  it('répond 503 quand le dossier de données est inutilisable', async () => {
    await writeFile(dataDir, 'un fichier à la place du dossier')
    const response = await createApp({ dataDir, webDir }).request('/api/health')
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ status: 'error', storage: 'error' })
  })
})

describe('routes', () => {
  it('sert la page, y compris sur une adresse interne', async () => {
    const app = createApp({ dataDir, webDir })
    for (const path of ['/', '/une/adresse/interne']) {
      const response = await app.request(path)
      expect(response.status).toBe(200)
      expect(await response.text()).toBe('<p>page</p>')
    }
  })

  it('sert les fichiers générés et répond 404 quand ils manquent', async () => {
    const app = createApp({ dataDir, webDir })
    expect(await (await app.request('/assets/app.js')).text()).toBe('const ok = 1')
    expect((await app.request('/assets/absent.js')).status).toBe(404)
  })

  it('compresse les listes de la carte et les laisse au navigateur, qui les garde', async () => {
    await mkdir(join(webDir, 'carte'))
    await writeFile(join(webDir, 'carte', 'FR.json'), JSON.stringify({ places: 'Testigny'.repeat(500) }))
    const app = createApp({ dataDir, webDir })
    const response = await app.request('/carte/FR.json', { headers: { 'Accept-Encoding': 'gzip' } })
    expect(response.headers.get('Content-Encoding')).toBe('gzip')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=86400')
    const absent = await app.request('/carte/XX.json')
    expect([absent.status, absent.headers.get('Cache-Control')]).toEqual([404, null])
  })

  it('fait revérifier la page à chaque ouverture : une nouvelle version s’affiche aussitôt', async () => {
    const app = createApp({ dataDir, webDir })
    for (const path of ['/', '/index.html', '/arbres/1/famille']) expect((await app.request(path)).headers.get('Cache-Control')).toBe('no-cache')
    expect((await app.request('/assets/app.js')).headers.get('Cache-Control')).toBeNull()
  })

  it('sert le manifeste de l’appli avec son type, et répond 404 pour une icône absente', async () => {
    await writeFile(join(webDir, 'manifest.webmanifest'), '{}')
    const app = createApp({ dataDir, webDir })
    const manifest = await app.request('/manifest.webmanifest')
    expect(manifest.headers.get('Content-Type')).toContain('application/manifest+json')
    expect((await app.request('/icones/absente.png')).status).toBe(404)
  })

  it('répond 404 en JSON sur une route d’API inconnue', async () => {
    const response = await createApp({ dataDir, webDir }).request('/api/inconnue')
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Route inconnue' })
  })

  it.each(['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/..%2f..%2fsecret.txt'])(
    'ne sert aucun fichier hors du dossier de la page : %s',
    async (path) => {
      const response = await createApp({ dataDir, webDir }).request(path)
      expect(await response.text()).not.toContain('secret')
    },
  )
})
