import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { download, isPublicAddress } from './download.ts'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
})
/** Un site d'archives, sur cette machine. */
async function site(answer: RequestListener) {
  const server = createServer(answer)
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
const open = { isAllowed: () => true, hasUsualPort: () => true }

describe('adresses permises', () => {
  it('refuse toute adresse qui n’est pas publique', () => {
    for (const address of [
      '127.0.0.1', '10.0.1.5', '172.17.0.1', '172.31.255.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
      '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::', '2001:db8::1', 'localhost', '',
    ]) expect(isPublicAddress(address), address).toBe(false)
    for (const address of ['1.1.1.1', '172.32.0.1', '194.199.8.10', '2606:4700::1111', '2a00:1450:4007::1']) expect(isPublicAddress(address), address).toBe(true)
  })

  it('ne se connecte jamais à une adresse interne, sous aucune écriture', async () => {
    let calls = 0
    const { port } = new URL(await site((_, response) => {
      calls++
      response.end('secret')
    }))
    for (const host of ['127.0.0.1', 'localhost', '2130706433', '0x7f.1', '0177.0.0.1', '[::1]', '[::ffff:127.0.0.1]', '0']) {
      await expect(download(`http://${host}:${port}/`, { hasUsualPort: () => true }), host).rejects.toThrow('n’est pas celle d’un site public')
    }
    expect(calls).toBe(0)
  })

  it('refuse un autre protocole, un port inhabituel et des identifiants', async () => {
    for (const address of ['file:///etc/passwd', 'ftp://1.1.1.1/a.jpg', 'data:image/png,a', 'http://1.1.1.1:8000/', 'https://1.1.1.1:22/', 'https://moi:secret@1.1.1.1/', 'acte.jpg', '']) {
      await expect(download(address), address).rejects.toThrow('n’est pas celle d’un site public')
    }
  })

  it('contrôle de nouveau l’adresse après une redirection', async () => {
    let calls = 0
    const inside = new URL(await site((_, response) => {
      calls++
      response.end('secret')
    }))
    const outside = await site((_, response) => response.writeHead(302, { location: `http://localhost:${inside.port}/` }).end())
    // Seule la première adresse, écrite en chiffres, passe pour publique.
    let isFirst = true
    const isAllowed = () => [isFirst, (isFirst = false)][0]!
    await expect(download(outside, { hasUsualPort: () => true, isAllowed })).rejects.toThrow('n’est pas celle d’un site public')
    expect(calls).toBe(0)
  })
})

describe('téléchargement', () => {
  it('rend le fichier, en suivant une redirection', async () => {
    const base = await site((request, response) => (request.url === '/vue' ? response.writeHead(301, { location: '/acte.jpg' }).end() : response.end('contenu')))
    expect(Buffer.from(await download(`${base}/vue`, open)).toString()).toBe('contenu')
  })

  it('s’arrête à la taille permise, annoncée ou non', async () => {
    const announced = await site((_, response) => response.writeHead(200, { 'content-length': '5000' }).end('a'.repeat(5000)))
    const silent = await site((_, response) => {
      response.write('a'.repeat(3000))
      response.end('a'.repeat(3000))
    })
    for (const base of [announced, silent]) await expect(download(base, { ...open, maxSize: 4000 })).rejects.toThrow('dépasse')
  })

  it('dit pourquoi un site ne donne rien', async () => {
    const base = await site(({ url }, response) => {
      if (url === '/refus') response.writeHead(403).end()
      else if (url === '/absent') response.writeHead(404).end()
      else if (url === '/boucle') response.writeHead(302, { location: '/boucle' }).end()
      else if (url === '/coupe') response.destroy()
    })
    await expect(download(`${base}/refus`, open)).rejects.toThrow('refuse de donner')
    await expect(download(`${base}/absent`, open)).rejects.toThrow('réponse 404')
    await expect(download(`${base}/boucle`, open)).rejects.toThrow('sans fin')
    await expect(download(`${base}/coupe`, open)).rejects.toThrow('ne répond pas')
    await expect(download(`${base}/lent`, { ...open, timeout: 200 })).rejects.toThrow('trop de temps')
  })
})
