import { afterEach, describe, expect, it, vi } from 'vitest'
import { blankReading } from '../../core/journal.ts'
import { MIN_POINTS } from '../../core/print.ts'
import type { TreeSummary } from '../../core/trees.ts'
import { file, person } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { readPdf } from '../../tests/support/pdf.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
afterEach(() => {
  vi.unstubAllGlobals()
  server.close()
})

const request = (treeIds: number[], subject: object = {}, more: object = {}) => ({ subject: { treeIds, text: '', field: 'all', ...subject }, paper: 'a4', theme: 'sober', textSize: 'normal', ...more })
const print = (body: unknown) => server.app.request('/api/roadmap/print', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const open = async (response: Response) => {
  if (response.status !== 200) throw new Error(`${response.status} ${await response.text()}`)
  const read = await readPdf(new Uint8Array(await response.arrayBuffer()))
  return { ...read, text: read.text.replace(/\s+/g, ' ') }
}
const someone = (name: string, place: string) => file(...person('I1', name, '1802'), `2 PLAC ${place}`, '1 DEAT', '2 DATE 1870', '2 PLAC Évreux, Eure, France')

describe('feuille de route à emporter', () => {
  it('réunit les arbres demandés, dans les trois styles, sans texte trop petit ni coupé', async () => {
    server = await startTestServer()
    const [one, other, unused] = [await server.createTree('Arbre Alpha'), await server.createTree('Arbre Bêta'), await server.createTree('Arbre Gamma')]
    await server.importFile(one, someone('Jean /Témoin/', 'Rouen, Seine-Maritime, France'))
    await server.importFile(other, someone('Rose /Modèle/', 'Rouen (76)'))
    await server.importFile(unused, someone('Zoé /Ailleurs/', 'Rouen (76)'))
    for (const [paper, theme, textSize] of [['a4', 'sober', 'normal'], ['a4', 'decorative', 'large'], ['a3', 'ink', 'normal']]) {
      const response = await print(request([one, other], {}, { paper, theme, textSize }))
      expect(decodeURIComponent(response.headers.get('content-disposition')!)).toContain('Feuille de route.pdf')
      const { text, smallest, isInside } = await open(response)
      for (const word of ['Archives départementales de la Seine-Maritime', 'Archives départementales de l’Eure', 'Rouen', 'Jean Témoin', 'Rose Modèle', 'Arbre Alpha', 'Arbre Bêta', 'Cote, vue, note']) expect(text).toContain(word)
      expect(text).not.toMatch(/Zoé|Gamma/)
      expect(isInside).toBe(true)
      expect(smallest).toBeGreaterThanOrEqual(MIN_POINTS)
    }
    const alone = await print(request([one, other], { repository: 'FR-27' }))
    expect(decodeURIComponent(alone.headers.get('content-disposition')!)).toContain('Feuille de route Archives départementales de l’Eure.pdf')
    expect((await open(alone)).text).not.toContain('Seine-Maritime')
  })

  it('tient compte du journal de chaque arbre, et refuse clairement une demande impossible', async () => {
    server = await startTestServer()
    const id = await server.createTree('Arbre Alpha')
    await server.importFile(id, someone('Jean /Témoin/', 'Rouen (76)'))
    const read = (kind: string, place: string, year: number) => server.call('POST', `/trees/${id}/readings`, { ...blankReading('2026-12-01'), kinds: [kind], place, from: year, to: year })
    await read('birth', 'Rouen (76)', 1802)
    expect((await open(await print(request([id])))).text).not.toContain('Rouen')
    await read('death', 'Évreux, Eure', 1870)
    const refuse = async (body: unknown) => {
      const response = await print(body)
      return [response.status, ((await response.json()) as { error: string }).error]
    }
    expect(await refuse(request([id]))).toEqual([400, 'Aucun acte ne correspond à ces choix.'])
    expect(await refuse(request([id, 9999]))).toEqual([400, 'Un de ces arbres n’est plus à toi. Recommence.'])
    expect(await refuse({})).toEqual([400, 'Cette demande n’est pas valide.'])
    expect(await refuse(request([await server.createTree('Vide')]))).toEqual([400, 'Aucun acte ne correspond à ces choix.'])
  })

  it('ne sort jamais le journal d’un arbre partagé par un autre propriétaire', async () => {
    const [mine, theirs] = [ownerProfile, { sub: 'google-cousine', email: 'cousine@example.com' }]
    server = await startTestServer({ access: { ...access, ownerEmails: [mine.email, theirs.email] } })
    const one = new Browser(server)
    await one.signIn(mine)
    const { id } = (await (await one.request('POST', '/api/trees', { name: 'Arbre fictif', color: 'teal' })).json()) as TreeSummary
    await one.request('POST', `/api/trees/${id}/shares`, { email: theirs.email, role: 'editor', seesLiving: true, canDownload: true })
    const other = new Browser(server)
    await other.signIn(theirs)
    expect((await other.request('GET', `/api/trees/${id}`)).status).toBe(200)
    const response = await other.request('POST', '/api/roadmap/print', request([id]))
    expect([response.status, await response.json()]).toEqual([400, { error: 'Un de ces arbres n’est plus à toi. Recommence.' }])
  })

  it.each(['reader', 'editor'])('est fermée à un invité « %s »', async (role) => {
    server = await startTestServer({ access })
    const owner = new Browser(server)
    await owner.signIn(ownerProfile)
    const { id } = (await (await owner.request('POST', '/api/trees', { name: 'Arbre fictif', color: 'teal' })).json()) as TreeSummary
    expect((await owner.request('POST', `/api/trees/${id}/start`, { person: { given: 'Jean', surname: 'Témoin', sex: 'M', birth: { date: '1802', place: 'Rouen (76)' }, isDead: true, death: { date: '', place: '' } } })).status).toBe(200)
    await owner.request('POST', `/api/trees/${id}/shares`, { email: 'cousine@example.com', role, seesLiving: true, canDownload: true })
    const guest = new Browser(server)
    await guest.signIn({ sub: 'google-cousine', email: 'cousine@example.com' })
    expect((await guest.request('POST', '/api/roadmap/print', request([id]))).status).toBe(403)
    expect((await owner.request('POST', '/api/roadmap/print', request([id]))).status).toBe(200)
  })
})
