import { lookup as resolve } from 'node:dns'
import { request as requestHttp, type IncomingMessage } from 'node:http'
import { request as requestHttps } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { MAX_ACT_SIZE } from '../photo-files.ts'

/**
 * Télécharge une image dont Claude donne l'adresse. Cette adresse peut venir d'une page piégée : le serveur ne joint que des
 * machines publiques, jamais lui-même ni son réseau, et ne rend que ce qui tient dans la taille permise.
 */

/** Téléchargement impossible. Le message s'adresse à Claude, et ne dit rien du réseau du serveur. */
export class DownloadError extends Error {}

const MAX_REDIRECTS = 5
const TIMEOUT = 25_000

const PRIVATE = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) PRIVATE.addSubnet(network, prefix)
// En IPv6, seules les adresses attribuées sont publiques. Celles-ci en font partie mais mènent ailleurs, parfois vers une adresse IPv4.
const GLOBAL = new BlockList()
GLOBAL.addSubnet('2000::', 3, 'ipv6')
for (const [network, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) PRIVATE.addSubnet(network, prefix, 'ipv6')

/** Vrai pour une adresse que tout Internet peut joindre. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return !PRIVATE.check(address)
  return family === 6 && GLOBAL.check(address, 'ipv6') && !PRIVATE.check(address, 'ipv6')
}

export interface DownloadOptions {
  /** Remplacés dans les tests, qui n'ont que leur propre machine. */
  isAllowed?: (address: string) => boolean
  hasUsualPort?: (url: URL) => boolean
  maxSize?: number
  timeout?: number
}
export type Download = (address: string) => Promise<Uint8Array>

const REFUSED = 'Cette adresse n’est pas celle d’un site public.'

/** Lit une adresse web, redirections comprises. Chaque étape repasse les mêmes contrôles. */
export async function download(address: string, { isAllowed = isPublicAddress, hasUsualPort = ({ port }) => port === '', maxSize = MAX_ACT_SIZE, timeout = TIMEOUT }: DownloadOptions = {}): Promise<Uint8Array> {
  const signal = AbortSignal.timeout(timeout)
  // Contrôlée au moment de se connecter : une seconde résolution du nom pourrait répondre autre chose.
  const lookup: LookupFunction = (host, options, done) => resolve(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error, '', 0)
    if (found.length === 0 || !found.every((one) => isAllowed(one.address))) return done(new DownloadError(REFUSED), '', 0)
    if (options.all) done(null, found)
    else done(null, found[0]!.address, found[0]!.family)
  })
  const open = (url: URL) => new Promise<IncomingMessage>((done, fail) => {
    const request = url.protocol === 'https:' ? requestHttps : requestHttp
    // Connexion à part : aucune n'est reprise d'une adresse déjà contrôlée sous un autre nom.
    request(url, { agent: false, lookup, signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; genealogie)', accept: 'image/jpeg, image/png, image/webp, application/pdf, */*;q=0.1' } }, done).on('error', fail).end()
  })

  try {
    let url = URL.parse(address)
    for (let step = 0; step <= MAX_REDIRECTS; step++) {
      if (!url || !['http:', 'https:'].includes(url.protocol) || url.username !== '' || url.password !== '' || !hasUsualPort(url)) throw new DownloadError(REFUSED)
      // Une adresse chiffrée ne passe pas par la résolution du nom.
      const host = url.hostname.replace(/^\[|\]$/g, '')
      if (isIP(host) !== 0 && !isAllowed(host)) throw new DownloadError(REFUSED)
      const response = await open(url)
      const status = response.statusCode ?? 0
      if (status >= 300 && status < 400 && response.headers.location !== undefined) {
        response.destroy()
        url = URL.parse(response.headers.location, url)
        continue
      }
      if (status !== 200) {
        response.destroy()
        throw new DownloadError([401, 403, 429].includes(status) ? `Le site refuse de donner ce fichier à l’application (réponse ${status}).` : `Le site ne donne pas ce fichier (réponse ${status}).`)
      }
      return await readAll(response, maxSize)
    }
    throw new DownloadError('Cette adresse renvoie sans fin vers une autre.')
  } catch (error) {
    if (error instanceof DownloadError) throw error
    throw new DownloadError(signal.aborted ? 'Le site met trop de temps à répondre.' : 'Le site ne répond pas.')
  }
}

async function readAll(response: IncomingMessage, maxSize: number): Promise<Uint8Array> {
  const tooBig = () => new DownloadError(`Ce fichier dépasse ${Math.round(maxSize / 1024 ** 2)} Mo. Donne une version plus petite.`)
  if (Number(response.headers['content-length'] ?? 0) > maxSize) {
    response.destroy()
    throw tooBig()
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length
    // Quitter la boucle ferme la connexion.
    if (size > maxSize) throw tooBig()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
