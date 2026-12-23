import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'
import { forbidOutsideRequests } from './support.ts'

// Partout ailleurs, playwright.config.ts coupe le service worker, qui échappe aux réponses simulées.
test.use({ serviceWorkers: 'allow' })

interface Manifest {
  id: string
  start_url: string
  scope: string
  display: string
  lang: string
  icons: { src: string; sizes: string; type: string; purpose?: string }[]
}

/** Largeur et hauteur écrites en tête d'un PNG. */
const sizeOf = (png: Buffer) => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`

test('l’appli s’installe sur l’écran d’accueil, avec ses icônes', async ({ page, baseURL, request }) => {
  forbidOutsideRequests(page, baseURL)
  await page.goto('/')
  const answer = await request.get((await page.locator('link[rel=manifest]').getAttribute('href'))!)
  expect(answer.headers()['content-type']).toContain('application/manifest+json')
  const manifest = (await answer.json()) as Manifest
  expect(manifest).toMatchObject({ id: '/', start_url: '/', scope: '/', display: 'standalone', lang: 'fr' })
  expect(manifest.icons.map(({ sizes, purpose = 'any' }) => `${sizes} ${purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable'])

  // L'iPhone ne lit que cette adresse-là pour son icône.
  const apple = (await page.locator('link[rel=apple-touch-icon]').getAttribute('href'))!
  for (const { src, sizes } of [...manifest.icons, { src: apple, sizes: '180x180' }]) {
    const icon = await request.get(src)
    expect(icon.headers()['content-type']).toBe('image/png')
    expect(sizeOf(await icon.body())).toBe(sizes)
  }
  // Sans ce réglage, l'iPhone ne dit pas la place de sa barre du bas, qui couvrirait le menu.
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/)
})

/** L'appli derrière un relais que l'on peut couper : couper le réseau du navigateur ne touche pas toujours son service worker. */
async function openRelay(target: string) {
  const server = createServer((incoming, outgoing) => {
    const { hostname, port } = new URL(target)
    incoming.pipe(request({ hostname, port, path: incoming.url, method: incoming.method, headers: incoming.headers }, (answer) => {
      outgoing.writeHead(answer.statusCode!, answer.headers)
      answer.pipe(outgoing)
    }).on('error', () => outgoing.destroy()))
  })
  const listen = (port: number) => new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  await listen(0)
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/`,
    cut: () => new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    }),
    restore: () => listen(port),
  }
}

test('sans connexion, une page l’explique, et aucune donnée n’est gardée sur l’appareil', async ({ page, baseURL }) => {
  const relay = await openRelay(baseURL!)
  await page.goto(relay.url)
  await page.evaluate('navigator.serviceWorker.ready.then(() => undefined)')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const kept = await page.evaluate('caches.keys().then((names) => Promise.all(names.map((name) => caches.open(name).then((cache) => cache.keys())))).then((lists) => lists.flat().map(({ url }) => new URL(url).pathname))')
  expect(kept).toEqual(['/hors-ligne.html'])

  await relay.cut()
  await page.goto(relay.url)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pas de connexion internet')
  await relay.restore()
  await page.getByRole('link', { name: 'Réessayer' }).click()
  await expect(page).toHaveTitle('Généalogie')
  await relay.cut()
})
