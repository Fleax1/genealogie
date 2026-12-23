import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MIN_POINTS } from '../../core/print/print.ts'
import type { Download, Share, ShareInput } from '../../core/sharing/sharing.ts'
import type { TreeSummary } from '../../core/tree/trees.ts'
import { file, person, tinyJpeg, tinyPng, witnesses } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { livingArchive, REVEALING } from '../../tests/support/living.ts'
import { readPdf } from '../../tests/support/pdf.ts'
import { printing, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { buildZip } from '../../tests/support/zip.ts'

let server: TestServer
afterEach(() => {
  vi.unstubAllGlobals()
  server.close()
})

const open = async (response: Response) => {
  if (response.status !== 200) throw new Error(`${response.status} ${await response.text()}`)
  return readPdf(new Uint8Array(await response.arrayBuffer()))
}

describe('impression', () => {
  beforeEach(async () => {
    server = await startTestServer()
  })
  const load = async (...lines: string[]) => {
    const id = await server.createTree('Famille : Témoin')
    await server.importFile(id, file(...lines))
    return id
  }
  const idOf = async (id: number, name: string) => (await server.people(id, name))[0]!.id

  it('met une fiche sur une page A4, avec un texte lisible et recherchable', async () => {
    const id = await load(...witnesses, '0 @S1@ SOUR', '1 TITL Registre #fictif *gras* $x$')
    const jean = await idOf(id, 'jean')
    await server.call('PATCH', `/trees/${id}`, { rootId: jean })
    const response = await server.print(id, { kind: 'person', personId: jean })
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(decodeURIComponent(response.headers.get('content-disposition')!)).toContain('Fiche Jean Témoin.pdf')
    expect([response.headers.get('x-pages'), response.headers.get('x-images-left-out')]).toEqual(['1', '0'])
    const { pages, text, smallest, isInside, info } = await open(response)
    expect(pages.map(({ width, height }) => [width, height])).toEqual([[210, 297]])
    for (const word of ['Jean Témoin', 'Sosa 1', '12 mars 1802', 'Pierre Témoin', 'Marraine : Rose Modèle', 'Famille : Témoin', 'Page 1 sur 1']) expect(text).toContain(word)
    expect(info).toContain('Jean Témoin')
    expect(smallest).toBeGreaterThanOrEqual(MIN_POINTS)
    expect(isInside).toBe(true)
  })

  it('imprime une famille et une liste en A3 couché, avec un texte plus grand', async () => {
    const id = await load(...witnesses)
    const familyId = (await server.compact(id)).families[0]!.id
    const large = { paper: 'a3', textSize: 'large' }
    const family = await open(await server.print(id, { kind: 'family', familyId }, large))
    expect(family.pages[0]).toMatchObject({ width: 420, height: 297 })
    expect(family.text).toMatch(/Pierre Témoin et Anne Fictif/)
    expect(family.text).toContain('Enfants')
    expect(family.smallest).toBeGreaterThanOrEqual(9.9)
    const list = await open(await server.print(id, { kind: 'ancestors', personId: await idOf(id, 'jean') }, large))
    for (const word of ['Ascendance de Jean Témoin', '3 personnes, 2 générations', 'Génération 2 : parents', 'Mariage : 1800']) expect(list.text).toContain(word)
    expect(list.pages[0]!.width).toBe(420)
  })

  it('garde dans la page les noms longs, les mots démesurés et le code Typst écrit dans une note', async () => {
    const long = 'Marie Antoinette Joséphine Philomène Bernadette Catherine Marguerite'
    const id = await load(...person('I1', `${long} /de la Tour Fictive du Bourg/`, '14 BRUM 9'), `1 NOTE https://exemple.fr/${'a'.repeat(300)}`,
      '1 NOTE #panic("non") $ *a* @b <c> // d', '1 OCCU laboureur', `2 PLAC ${'Testigny, '.repeat(30)}`, '1 NOTE Suite', ...Array.from({ length: 80 }, (_, line) => `2 CONT Ligne ${line}`))
    const subject = { kind: 'person', personId: await idOf(id, 'marie') }
    for (const paper of ['a4', 'a3']) {
      const { text, pages, isInside, smallest } = await open(await server.print(id, subject, { paper }))
      expect(isInside).toBe(true)
      expect(smallest).toBeGreaterThanOrEqual(MIN_POINTS)
      expect(text.replace(/\s+/g, ' ')).toContain(long)
      expect(text).toContain('#panic("non") $ *a* @b <c> // d')
      expect(text).toContain('Ligne 79')
      expect(text).toContain(`Page 1 sur ${pages.length}`)
    }
  })

  it('place les photos, et laisse de côté une image abîmée en le disant', async () => {
    const id = await server.createTree()
    const lines = [...person('I1', 'Jean /Témoin/'), '1 OBJE @O1@', '1 OBJE @O2@', '0 @O1@ OBJE', '1 FILE bonne.png', '2 FORM image/png', '2 TITL Au moulin', '0 @O2@ OBJE', '1 FILE abimee.jpg', '2 FORM image/jpeg', '2 TITL Abîmée']
    await server.importFile(id, buildZip([{ name: 'gedcom.ged', content: file(...lines) }, { name: 'bonne.png', content: tinyPng }, { name: 'abimee.jpg', content: tinyJpeg() }]), 'a.gdz')
    const subject = { kind: 'person', personId: await idOf(id, 'jean') }
    const response = await server.print(id, subject)
    expect(response.headers.get('x-images-left-out')).toBe('1')
    const { text } = await open(response)
    expect(text).toContain('Au moulin')
    expect(text).not.toContain('Abîmée')
    expect((await open(await server.print(id, subject, { contents: [] }))).text).not.toContain('Photos')
  })

  it('dessine un arbre du A4 à l’affiche, en vrai texte et dans les trois styles', async () => {
    const id = await load(...witnesses)
    const jean = await idOf(id, 'jean')
    const pierre = await idOf(id, 'pierre')
    const kinds = [['ascent', jean, 'Ascendance de Jean Témoin', 'Arbre d’ascendance Jean Témoin.pdf'], ['wheel', jean, 'Ascendance de Jean Témoin', 'Roue d’ascendance Jean Témoin.pdf'], ['descent', pierre, 'Descendance de Pierre Témoin', 'Arbre de descendance Pierre Témoin.pdf']] as const
    for (const [kind, personId, title, name] of kinds) {
      for (const [paper, theme, side] of [['a4', 'sober', 210], ['a3', 'ink', 297], ['a0', 'decorative', 841]] as const) {
        const response = await server.print(id, { kind, personId }, { paper, theme })
        expect(decodeURIComponent(response.headers.get('content-disposition')!)).toContain(name)
        const [body = 0, small = 0] = response.headers.get('x-text-points')!.split(' ').map(Number)
        const { pages, text, smallest, isInside } = await open(response)
        expect(pages).toHaveLength(1)
        expect(Math.min(pages[0]!.width, pages[0]!.height)).toBe(side)
        for (const word of [title, 'Pierre', 'Jean', 'Famille : Témoin', 'Page 1 sur 1']) expect(text).toContain(word)
        expect(isInside).toBe(true)
        expect(small).toBeGreaterThanOrEqual(MIN_POINTS)
        expect(body).toBeGreaterThan(small)
        expect(smallest).toBeGreaterThanOrEqual(MIN_POINTS)
      }
    }
    // Une fiche garde le papier de la maison, mais suit le style choisi.
    expect((await server.print(id, { kind: 'person', personId: jean }, { paper: 'a0' })).status).toBe(400)
    expect((await open(await server.print(id, { kind: 'person', personId: jean }, { theme: 'decorative' }))).isInside).toBe(true)
  })

  const everything = { kind: 'statistics', themes: ['jobs', 'ages', 'families', 'places', 'names', 'calendar', 'research'], filter: { place: '' }, axis: 'century' }
  const gaps = { kind: 'missing', fields: ['birth', 'marriage', 'death', 'places', 'job', 'father', 'mother', 'record'], filter: { name: '', place: '', event: 'any', states: {} }, sort: { by: 'name' } }

  it('imprime un lien de parenté, les statistiques et les lacunes, dans les trois styles', async () => {
    const id = await load(...witnesses)
    const [jean, pierre] = [await idOf(id, 'jean'), await idOf(id, 'pierre')]
    await server.call('PATCH', `/trees/${id}`, { rootId: jean })
    const kinds = [
      [{ kind: 'link', personId: jean, otherId: pierre }, 'Lien de parenté Jean Témoin et Pierre Témoin.pdf', ['Jean Témoin est l’enfant de Pierre Témoin.', 'Degré civil', 'Sosa 2']],
      [everything, 'Statistiques Famille Témoin.pdf', ['Statistiques', 'tout l’arbre', 'Métiers', 'Naissances par mois', 'Complétude par génération', 'Petit effectif']],
      [{ ...everything, comparison: { scope: 'direct', place: '' } }, 'Statistiques Famille Témoin.pdf', ['A : ', 'B : ', 'ancêtres directs', 'Mesure']],
      [gaps, 'Informations manquantes Famille Témoin.pdf', ['Personne', 'À trouver', 'à chercher', 'Jean Témoin', '12 mars 1802', 'Sosa 1']],
    ] as const
    for (const [subject, name, words] of kinds) {
      for (const [paper, theme, textSize] of [['a4', 'sober', 'normal'], ['a4', 'decorative', 'large'], ['a3', 'ink', 'normal']] as const) {
        const response = await server.print(id, subject, { paper, theme, textSize })
        const { text, smallest, isInside, pages } = await open(response)
        expect(decodeURIComponent(response.headers.get('content-disposition')!)).toContain(name)
        for (const word of words) expect(text.replace(/\s+/g, ' ')).toContain(word)
        expect(text).toContain(`Page 1 sur ${pages.length}`)
        expect(isInside).toBe(true)
        expect(smallest).toBeGreaterThanOrEqual(MIN_POINTS)
        expect(pages[0]!.width === 210 || pages[0]!.width === 297 || pages[0]!.width === 420).toBe(true)
      }
    }
    const nobody = await server.print(id, { ...gaps, filter: { ...gaps.filter, name: 'zzz' } })
    expect([nobody.status, await nobody.json()]).toEqual([400, { error: 'Personne ne correspond à ces filtres.' }])
  })

  it('calcule les distances avec les communes de la carte, et garde l’information ignorée', async () => {
    const id = await load(
      ...person('I1', 'Jean /Témoin/', '1802'), '2 PLAC Rouen, Seine-Maritime, France', ...person('I2', 'Rose /Modèle/', '1804'), '2 PLAC Dieppe, Seine-Maritime, France',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1825',
    )
    const { text } = await open(await server.print(id, { ...everything, themes: ['places'] }))
    expect(text.replace(/\s+/g, ' ')).toMatch(/Distance entre les conjoints .*Médiane 5\d km/)
    const jean = await idOf(id, 'jean')
    await server.mark(id, jean, 'birth', true)
    const own = { ...gaps, fields: ['birth'] }
    expect((await open(await server.print(id, own))).text).toMatch(/Ignoré, 1802/)
    expect((await open(await server.print(id, { ...own, isSought: true }))).text).not.toContain('Jean Témoin')
  })

  it('refuse clairement une demande impossible, sans rien laisser derrière elle', async () => {
    const id = await load(...witnesses)
    const refuse = async (subject: unknown, more = {}) => {
      const response = await server.print(id, subject, more)
      return [response.status, ((await response.json()) as { error: string }).error]
    }
    expect(await refuse({ kind: 'person', personId: 99_999 })).toEqual([400, 'Cette personne n’est plus dans l’arbre.'])
    expect(await refuse({ kind: 'livre' })).toEqual([400, 'Cette demande n’est pas valide.'])
    expect((await server.print(await server.createTree('Vide'), { kind: 'person', personId: 1 })).status).toBe(400)
    // Une personne d'un autre arbre n'existe pas dans celui-ci.
    const other = await load(...person('I1', 'Zoé /Ailleurs/'))
    expect(await refuse({ kind: 'person', personId: await idOf(other, 'zoé') })).toEqual([400, 'Cette personne n’est plus dans l’arbre.'])
  })

  it('fait un livre complet dans les trois styles, avec les mots de l’utilisateur', async () => {
    const id = await server.createTree('Famille : Témoin')
    const lines = [...witnesses.flatMap((line) => (line === '0 @I1@ INDI' ? [line, '1 SOUR @S1@'] : [line])), '0 @S1@ SOUR', '1 TITL Registre de Testigny', '1 OBJE @O1@', '1 OBJE @O2@', '0 @O1@ OBJE', '1 FILE acte.png', '2 FORM image/png', '0 @O2@ OBJE', '1 FILE abimee.jpg', '2 FORM image/jpeg']
    await server.importFile(id, buildZip([{ name: 'gedcom.ged', content: file(...lines) }, { name: 'acte.png', content: tinyPng }, { name: 'abimee.jpg', content: Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(500, 7)]) }]), 'a.gdz')
    const books = [
      [{ way: 'ancestors', personId: await idOf(id, 'jean'), preface: 'À mes #cousins, *tous* $x$\n<fin>' }, 'Les ancêtres de Jean Témoin.pdf', ['Jean naît le 12 mars 1802', 'Ses parents', 'À mes #cousins, *tous* $x$', '<fin>', 'Les actes et les sources', 'Registre de Testigny']],
      [{ way: 'descendants', personId: await idOf(id, 'pierre'), title: 'Chez nous' }, 'Chez nous.pdf', ['Chez nous', 'Ses enfants', 'Jean Témoin']],
    ] as const
    for (const [subject, name, words] of books) {
      for (const [theme, textSize] of [['sober', 'normal'], ['decorative', 'large'], ['ink', 'normal']] as const) {
        const response = await server.print(id, { kind: 'book', ...subject }, { theme, textSize })
        const { text, smallest, isInside, pages } = await open(response)
        expect(decodeURIComponent(response.headers.get('content-disposition')!)).toMatch(new RegExp(`''${name}$`))
        const flat = text.replace(/\s+/g, ' ')
        for (const word of [...words, 'Sommaire', 'Index des personnes']) expect(flat).toContain(word)
        expect(isInside).toBe(true)
        expect(smallest).toBeGreaterThanOrEqual(MIN_POINTS)
        expect(new Set(pages.map(({ width, height }) => `${width} ${height}`))).toEqual(new Set(['210 297']))
        expect(response.headers.get('x-images-left-out')).toBe('1')
      }
    }
    const jean = books[0][0].personId
    for (const [subject, more] of [[{ way: 'ancestors' }, { paper: 'a3' }], [{ way: 'cousins' }, {}], [{ way: 'descendants', side: 'paternal' }, {}], [{ way: 'ancestors', title: 'x'.repeat(500) }, {}]] as const) {
      expect((await server.print(id, { kind: 'book', personId: jean, ...subject }, more)).status).toBe(400)
    }
  })

  it('un document abandonné laisse sa place au suivant', async () => {
    const id = await load(...witnesses)
    const body = JSON.stringify(printing({ kind: 'person', personId: await idOf(id, 'jean') }))
    const controller = new AbortController()
    const left = server.app.request(`/api/trees/${id}/print`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: controller.signal })
    const next = server.print(id, { kind: 'person', personId: await idOf(id, 'rose') })
    controller.abort()
    expect((await Promise.resolve(left).catch(() => ({ status: 400 }))).status).toBe(400)
    expect((await open(await next)).text).toContain('Rose Modèle')
  })
})

describe('impression par un invité', () => {
  const profile = { sub: 'google-cousine', email: 'cousine@example.com' }
  let owner: Browser
  let id: number
  beforeEach(async () => {
    server = await startTestServer({ access })
    owner = new Browser(server)
    await owner.signIn(ownerProfile)
    id = ((await (await owner.request('POST', '/api/trees', { name: 'Arbre fictif', color: 'teal' })).json()) as TreeSummary).id
    await server.app.request(`${access.publicUrl}/api/trees/${id}/import?name=a.gdz`, {
      method: 'POST', headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: owner.cookie, 'content-type': 'application/octet-stream' }, body: Buffer.from(livingArchive),
    })
    await vi.waitFor(async () => expect(((await (await owner.request('GET', `/api/trees/${id}`)).json()) as TreeSummary).job).toBeNull(), { timeout: 5000 })
  })
  const invite = async (input: Partial<ShareInput>) => {
    await owner.request('POST', `/api/trees/${id}/shares`, { email: profile.email, role: 'reader', seesLiving: true, canDownload: true, ...input })
    const guest = new Browser(server)
    await guest.signIn(profile)
    return guest
  }
  const people = () => (server.db.$client.prepare("SELECT id FROM records WHERE tree_id = ? AND kind = 'INDI' ORDER BY position").all(id) as { id: number }[]).map((row) => row.id)
  const print = (one: Browser, subject: unknown, more: object = {}) => one.request('POST', `/api/trees/${id}/print`, { ...printing(subject), ...more })

  it('ne dit rien d’une personne vivante masquée, dans aucun document', async () => {
    const [paul, , lea, , tomas] = people() as [number, number, number, number, number]
    await owner.request('PATCH', `/api/trees/${id}`, { rootId: tomas })
    const familyId = (server.db.$client.prepare("SELECT id FROM records WHERE tree_id = ? AND kind = 'FAM' ORDER BY position").all(id) as { id: number }[])[0]!.id
    const guest = await invite({ seesLiving: false })
    const subjects = [{ kind: 'person', personId: paul }, { kind: 'family', familyId }, { kind: 'ancestors', personId: tomas },
      { kind: 'ascent', personId: tomas }, { kind: 'wheel', personId: tomas }, { kind: 'descent', personId: paul }, { kind: 'link', personId: paul, otherId: tomas },
      { kind: 'book', personId: paul, way: 'descendants' }, { kind: 'book', personId: paul, way: 'ancestors' }, { kind: 'book', personId: tomas, way: 'ancestors' }]
    for (const subject of subjects) {
      // Le même contrôle trouve bien ces mots dans le document du propriétaire.
      expect((await open(await print(owner, subject))).text).toMatch(REVEALING)
      const { text, info } = await open(await print(guest, subject))
      expect(REVEALING.exec(text + info)).toBeNull()
      expect(text.replace(/\s+/g, ' ')).toContain('Paul Témoin')
      expect(text.replace(/\s+/g, ' ')).toContain('Personne vivante')
    }
    // Le propriétaire peut retirer lui-même les personnes vivantes d'un livre à donner.
    for (const subject of subjects.filter(({ kind }) => kind === 'book')) {
      const { text, info } = await open(await print(owner, { ...subject, hidesLiving: true }))
      expect(REVEALING.exec(text + info)).toBeNull()
      expect(text.replace(/\s+/g, ' ')).toContain('Paul Témoin')
    }
    // Une personne masquée ne compte ni dans les nombres, ni dans la liste des lacunes.
    const whole = [
      { kind: 'statistics', themes: ['jobs', 'ages', 'families', 'places', 'names', 'calendar', 'research'], filter: { place: '' }, axis: 'commune' },
      { kind: 'missing', fields: ['birth', 'marriage', 'places', 'job', 'father'], filter: { name: '', place: '', event: 'any', states: {} }, sort: { by: 'name' } },
    ]
    for (const subject of whole) {
      expect((await open(await print(owner, subject))).text).toMatch(REVEALING)
      const { text, info } = await open(await print(guest, subject))
      expect(REVEALING.exec(text + info)).toBeNull()
      expect(text.replace(/\s+/g, ' ')).toContain('2 personnes, tout l’arbre')
    }
    const refused = await print(guest, { kind: 'person', personId: lea })
    expect(refused.status).toBe(400)
    expect(await refused.text()).not.toMatch(REVEALING)
  })

  it('suit l’autorisation de télécharger, et le propriétaire voit ce qui a été emporté', async () => {
    const [paul] = people()
    const subject = { kind: 'person', personId: paul }
    const guest = await invite({})
    expect((await print(guest, subject)).status).toBe(200)
    expect((await print(guest, subject, { paper: 'a3' })).status).toBe(200)
    expect((await print(owner, subject)).status).toBe(200)
    const downloads = (await (await owner.request('GET', `/api/trees/${id}/downloads`)).json()) as Download[]
    expect(downloads.map(({ email, format, isBranch }) => [email, format, isBranch])).toEqual([[profile.email, 'pdf', true]])

    const [share] = (await (await owner.request('GET', `/api/trees/${id}/shares`)).json()) as Share[]
    await owner.request('PATCH', `/api/trees/${id}/shares/${share!.userId}`, { canDownload: false })
    expect((await print(guest, subject)).status).toBe(403)
    await owner.request('DELETE', `/api/trees/${id}/shares/${share!.userId}`)
    expect((await print(guest, subject)).status).not.toBe(200)
  })
})
