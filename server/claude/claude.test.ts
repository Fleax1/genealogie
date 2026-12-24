import type { Client } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLAUDE_LINK_DAYS, MAX_CLAUDE_LINKS, type ClaudeLink, type NewClaudeLink } from '../../core/proposals/claude-link.ts'
import type { TreeSummary } from '../../core/tree/trees.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { family, file, person } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { livingFamily, REVEALING } from '../../tests/support/living.ts'
import { snapshot, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { openClaudeTrees } from '../trees/access.ts'
import { ensureOwners, forgetExpired, forgetSessions } from '../trees/writer/accounts.ts'

const DAY = 24 * 3600 * 1000
let server: TestServer
const clients: Client[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const client of clients.splice(0)) await client.close()
  server.close()
})

const connect = (token: string, base?: string) => connectClaude(server, clients, token, base)
const raw = (token: string | undefined, headers: Record<string, string> = {}, base = 'http://localhost') =>
  server.app.request(`${base}/api/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token && { authorization: `Bearer ${token}` }), ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  })

describe('sans connexion Google', () => {
  beforeEach(async () => {
    server = await startTestServer()
  })
  const link = async (trees: { treeId: number; seesLiving?: boolean }[], name = 'Essai') => (await server.call('POST', '/claude', { name, trees })).body as NewClaudeLink
  const idOf = async (treeId: number, name: string) => (await server.people(treeId, name))[0]!.id

  it('répond aux questions sur l’arbre choisi, et ne fait que lire', async () => {
    const id = await server.createTree('Famille fictive')
    await server.importFile(id, file(...family, '1 MARR', '2 DATE 1800', '2 PLAC Testigny'))
    const jean = await idOf(id, 'jean')
    await server.call('PATCH', `/trees/${id}`, { rootId: jean })
    const { token } = await link([{ treeId: id }])
    const before = snapshot(server, id)
    const { client, ask } = await connect(token)

    const { tools } = await client.listTools()
    const reading = ['get_ancestors', 'get_person', 'get_relationship', 'get_statistics', 'list_acts_by_site', 'list_cases', 'list_duplicates', 'list_gaps', 'list_issues', 'list_next_acts', 'list_proposals', 'list_recurring_witnesses', 'list_trees', 'search_people']
    const proposing = ['attach_image', 'create_upload_link', 'propose_clue', 'propose_event', 'propose_hypothesis', 'propose_link', 'propose_name', 'propose_note', 'propose_note_removal', 'propose_person', 'propose_source', 'start_session', 'summarize_session', 'withdraw_proposal']
    expect(tools.map(({ name }) => name).toSorted()).toEqual([...reading, ...proposing].toSorted())
    expect(tools.filter(({ annotations }) => annotations?.readOnlyHint === true).map(({ name }) => name).toSorted()).toEqual(reading)

    expect((await ask('list_trees')).value).toEqual({ trees: [{ treeId: id, name: 'Famille fictive', status: 'active', people: 3, families: 1, root: { id: jean, name: 'Jean Témoin' }, showsLivingPeople: false }] })
    const found = (await ask('search_people', { treeId: id, name: 'pierre' })).value
    expect(found).toMatchObject({ total: 1, people: [{ name: 'Pierre Témoin', sosa: ['2'], birth: '1770' }] })
    const pierre = found.people[0].id
    expect((await ask('get_person', { treeId: id, personId: pierre })).value).toMatchObject({
      name: 'Pierre Témoin', events: [{ event: 'Naissance', date: '1770' }, { event: 'Mariage', place: 'Testigny', with: [{ name: 'Anne Fictif' }] }],
      family: { unions: [{ children: [{ id: jean }] }] }, gaps: expect.arrayContaining([expect.objectContaining({ field: 'death' })]),
    })
    expect((await ask('get_ancestors', { treeId: id })).value).toMatchObject({ total: 3 })
    expect((await ask('get_relationship', { treeId: id, firstPersonId: pierre, secondPersonId: jean })).value.sentence).toBe('Pierre Témoin est le parent de Jean Témoin.')
    expect((await ask('list_gaps', { treeId: id, fields: ['death'] })).value).toMatchObject({ total: 3 })
    expect((await ask('list_next_acts', { treeId: id })).value).toMatchObject({
      total: 2, people: [{ id: pierre, missingParents: ['père', 'mère'], acts: expect.arrayContaining([expect.objectContaining({ act: 'Acte de mariage', place: 'Testigny' })]) }, { name: 'Anne Fictif' }],
    })
    expect((await ask('get_statistics', { treeId: id })).value).toMatchObject({ people: 3 })
    expect(snapshot(server, id)).toEqual(before)
  })

  it('suit les changements de l’arbre : fiche modifiée, information ignorée, racine', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const { ask } = await connect((await link([{ treeId: id, seesLiving: true }])).token)
    const jean = await idOf(id, 'jean')
    const gaps = async () => (await ask('list_gaps', { treeId: id, fields: ['death'] })).value.total
    expect(await gaps()).toBe(3)
    await server.mark(id, jean, 'death')
    expect(await gaps()).toBe(2)
    expect((await ask('get_ancestors', { treeId: id })).text).toContain('individu racine')
    expect((await ask('list_next_acts', { treeId: id })).text).toContain('individu racine')
    await server.call('PATCH', `/trees/${id}`, { rootId: jean })
    expect((await ask('get_ancestors', { treeId: id })).value.total).toBe(3)
    const pierre = await idOf(id, 'pierre')
    const wanted = async () => (await ask('list_next_acts', { treeId: id })).value.people.map(({ name }: { name: string }) => name)
    expect(await wanted()).toEqual(['Pierre Témoin', 'Anne Fictif'])
    for (const field of ['father', 'mother']) await server.mark(id, pierre, field)
    expect(await wanted()).toEqual(['Anne Fictif'])
    await server.edit(id, jean, { kind: 'delete-event', at: 1 })
    expect((await ask('search_people', { treeId: id, name: 'jean' })).value.people[0]).not.toHaveProperty('birth')
  })

  it('range les actes à chercher par site d’archives, avec son adresse', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(
      ...person('I1', 'Jean /Témoin/', '1832'), '2 PLAC Rouen, Seine-Maritime, France', '1 DEAT', '2 DATE 1890', '2 PLAC Arras, Pas-de-Calais, France',
      ...person('I2', 'Anne /Fictif/', '1805'), '2 PLAC Dieppe (76)', '1 DEAT', '2 DATE 1870', '2 PLAC Pologne',
    ))
    const { ask } = await connect((await link([{ treeId: id }])).token)
    const { sites } = (await ask('list_acts_by_site', { treeId: id })).value
    expect(sites).toMatchObject([
      { site: 'FR-76', state: 'en ligne', url: 'https://www.archivesdepartementales76.net/archive/resultats/etatcivil/n:113?type=etatcivil', years: expect.stringContaining('ne connaît pas'), acts: 2,
        communes: [{ commune: 'Dieppe', acts: 1, url: expect.stringContaining('RECH_commune=Dieppe') }, { commune: 'Rouen', acts: 1, url: expect.stringContaining('RECH_commune=Rouen') }] },
      { site: 'FR-62', state: 'site coupé', note: expect.stringContaining('sans date de retour') }, { site: 'PL', state: 'aucun site connu' },
    ])
    expect(sites[2]).not.toHaveProperty('url')
    const seine = (await ask('list_acts_by_site', { treeId: id, site: 'FR-76', search: 'jean' })).value
    expect(seine).toMatchObject({ total: 1, list: [{ commune: 'Rouen', people: [{ name: 'Jean Témoin' }], place: 'Rouen, Seine-Maritime, France' }] })
    const first = (await ask('list_acts_by_site', { treeId: id, site: 'FR-76', limit: 1 })).value
    expect([first.list.length, first.nextOffset]).toEqual([1, 1])
    expect(await ask('list_acts_by_site', { treeId: id, site: 'FR-99' })).toMatchObject({ isError: true })
    expect(await ask('list_acts_by_site', { treeId: id + 1 })).toMatchObject({ isError: true })
  })

  it('masque aussitôt une personne que plus rien ne date', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...person('I1', 'Jean /Témoin/', '1802')))
    const { ask } = await connect((await link([{ treeId: id }])).token)
    const total = async () => (await ask('search_people', { treeId: id, name: 'jean' })).value.total
    expect(await total()).toBe(1)
    await server.edit(id, await idOf(id, 'jean'), { kind: 'delete-event', at: 1 })
    expect(await total()).toBe(0)
  })

  it('masque les personnes vivantes par défaut, dans toutes les réponses', async () => {
    const id = await server.createTree()
    await server.importFile(id, livingFamily)
    const everyone = await server.people(id)
    const paul = await idOf(id, 'paul')
    await server.call('PATCH', `/trees/${id}`, { rootId: await idOf(id, 'tomas') })
    const { token, links } = await link([{ treeId: id }])
    const { ask } = await connect(token)
    const everything = async () => {
      const answers = [
        await ask('list_trees'), await ask('search_people', { treeId: id }), await ask('search_people', { treeId: id, name: 'léa' }), await ask('list_gaps', { treeId: id }),
        await ask('get_ancestors', { treeId: id }), await ask('list_next_acts', { treeId: id }), await ask('get_statistics', { treeId: id }), await ask('list_acts_by_site', { treeId: id }),
      ]
      for (const { site } of answers.at(-1)!.value.sites) answers.push(await ask('list_acts_by_site', { treeId: id, site }))
      for (const { id: personId } of everyone) {
        answers.push(await ask('get_person', { treeId: id, personId, fullTexts: true }), await ask('get_relationship', { treeId: id, firstPersonId: paul, secondPersonId: personId }))
      }
      expect(answers.filter(({ isError }) => isError)).toEqual([])
      return answers.map(({ text }) => text).join('\n')
    }
    const masked = await everything()
    expect(masked).not.toMatch(REVEALING)
    expect(masked).toContain('Personne vivante')
    expect(masked).toContain('Vieuxbourg')

    // Le réglage se change arbre par arbre, avec effet dès la question suivante.
    await server.call('PATCH', `/claude/${links[0]!.id}`, { trees: [{ treeId: id, seesLiving: true }] })
    expect(await everything()).toContain('Léa Témoin')
    await server.call('PATCH', `/claude/${links[0]!.id}`, { trees: [{ treeId: id }] })
    expect(await everything()).not.toMatch(REVEALING)
  })

  it('n’ouvre que les arbres choisis, et se coupe aussitôt', async () => {
    const [a, b, empty] = [await server.createTree('A'), await server.createTree('B'), await server.createTree('Vide')]
    await server.importFile(a, file(...family))
    await server.importFile(b, file(...person('I1', 'Rose /Modèle/', '1780')))
    const { token, links } = await link([{ treeId: a }, { treeId: empty }])
    const { ask } = await connect(token)
    expect((await ask('list_trees')).value.trees.map(({ name }: { name: string }) => name)).toEqual(['A', 'Vide'])
    const closed = await ask('search_people', { treeId: b })
    expect(closed).toMatchObject({ isError: true })
    expect(closed.text).toEqual((await ask('search_people', { treeId: 999 })).text)
    expect((await ask('search_people', { treeId: empty })).text).toBe('Cet arbre est vide.')
    // Une personne d'un autre arbre n'existe pas ici.
    expect(await ask('get_person', { treeId: a, personId: await idOf(b, 'rose') })).toMatchObject({ isError: true })

    await server.call('DELETE', `/trees/${a}`)
    expect((await ask('list_trees')).value.trees).toHaveLength(1)
    expect((await raw(token)).status).toBe(200)
    expect((await server.call('DELETE', `/claude/${links[0]!.id}`)).body).toEqual([])
    expect((await raw(token)).status).toBe(401)
    expect((await server.call('DELETE', `/claude/${links[0]!.id}`)).status).toBe(404)
  })

  it('refuse les valeurs non prévues sans rien écrire dans le journal de ce qui est demandé', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const { ask } = await connect((await link([{ treeId: id }])).token)
    expect((await ask('search_people', { treeId: 'Confidentiel' })).isError).toBe(true)
    expect((await ask('search_people', { treeId: id, limit: 5000 })).isError).toBe(true)
    expect(JSON.stringify(log.mock.calls)).not.toContain('Confidentiel')
    log.mockRestore()
  })

  it('ne garde que l’empreinte du jeton, et note sa dernière utilisation', async () => {
    const id = await server.createTree()
    const { token, links } = await link([{ treeId: id }])
    expect(token).toMatch(/^gen_[\w-]{43}$/)
    expect(links).toEqual([{ id: expect.any(String), name: 'Essai', trees: [{ treeId: id, seesLiving: false }], createdAt: expect.any(Number), expiresAt: links[0]!.createdAt + CLAUDE_LINK_DAYS * DAY, lastUsedAt: null }])
    expect(JSON.stringify(server.db.$client.prepare('SELECT * FROM claude_tokens').all())).not.toContain(token.slice(4))
    await raw(token)
    await vi.waitFor(async () => expect(((await server.call('GET', '/claude')).body as ClaudeLink[])[0]!.lastUsedAt).toEqual(expect.any(Number)))
  })

  it('expire au bout d’un an, et ne survit pas dans une sauvegarde', async () => {
    const id = await server.createTree()
    const { token, links } = await link([{ treeId: id }])
    const { expiresAt } = links[0]!
    expect(openClaudeTrees(server.db, links[0]!.id, expiresAt - 1)).toHaveLength(1)
    expect(openClaudeTrees(server.db, links[0]!.id, expiresAt)).toEqual([])
    forgetExpired(server.db, expiresAt - 1)
    expect((await raw(token)).status).toBe(200)
    forgetExpired(server.db, expiresAt)
    expect((await raw(token)).status).toBe(401)
    const { token: other } = await link([{ treeId: id }])
    forgetSessions(server.db)
    expect((await raw(other)).status).toBe(401)
  })

  it('demande un nom et des arbres à soi, et limite le nombre de connexions', async () => {
    const id = await server.createTree()
    const status = async (body: unknown) => (await server.call('POST', '/claude', body)).status
    expect([await status({ name: '', trees: [{ treeId: id }] }), await status({ name: 'a', trees: [] }), await status({ name: 'a', trees: [{ treeId: 99 }] })]).toEqual([400, 400, 404])
    for (let rank = 0; rank < MAX_CLAUDE_LINKS; rank++) expect(await status({ name: 'a', trees: [{ treeId: id }] })).toBe(201)
    expect(await status({ name: 'a', trees: [{ treeId: id }] })).toBe(409)
  })

  it('reste fermé derrière un nom de domaine ou un autre site, même avec un jeton', async () => {
    const { token } = await link([{ treeId: await server.createTree() }])
    expect((await raw(token, { origin: 'https://ailleurs.example' })).status).toBe(403)
    expect((await raw(token, {}, 'https://genealogie.example')).status).toBe(403)
    expect((await raw(undefined)).status).toBe(401)
  })
})

describe('en ligne', () => {
  let owner: Browser
  beforeEach(async () => {
    server = await startTestServer({ access })
    owner = new Browser(server)
    await owner.signIn(ownerProfile)
  })
  const json = async <T>(browser: Browser, method: string, path: string, body?: unknown) => {
    const response = await browser.request(method, `/api${path}`, body)
    return { status: response.status, body: (await response.json().catch(() => undefined)) as T }
  }
  const newTree = async (browser = owner) => (await json<TreeSummary>(browser, 'POST', '/trees', { name: 'Arbre fictif', color: 'teal' })).body.id
  const guest = { sub: 'google-cousine', email: 'cousine@example.com' }

  it('un jeton n’ouvre rien d’autre, et une session n’ouvre pas la porte de Claude', async () => {
    const id = await newTree()
    const { token } = (await json<NewClaudeLink>(owner, 'POST', '/claude', { name: 'Essai', trees: [{ treeId: id }] })).body
    expect((await raw(token, {}, access.publicUrl)).status).toBe(200)
    const refused = await raw(undefined, { cookie: owner.cookie, origin: access.publicUrl, host: new URL(access.publicUrl).host }, access.publicUrl)
    expect([refused.status, refused.headers.get('www-authenticate')]).toEqual([401, `Bearer resource_metadata="${access.publicUrl}/.well-known/oauth-protected-resource/api/mcp"`])
    for (const [method, path] of [['GET', '/trees'], ['GET', `/trees/${id}/compact`], ['DELETE', `/trees/${id}`], ['GET', '/claude'], ['POST', '/claude'], ['GET', '/account']]) {
      expect((await server.app.request(`${access.publicUrl}/api${path}`, { method: method!, headers: { authorization: `Bearer ${token}` } })).status, path).toBe(401)
    }
    const { ask } = await connect(token, access.publicUrl)
    expect((await ask('list_trees')).value.trees).toHaveLength(1)
  })

  it('un invité ne connecte pas Claude, même à un arbre partagé avec lui', async () => {
    const id = await newTree()
    await owner.request('POST', `/api/trees/${id}/shares`, { email: guest.email, role: 'editor', seesLiving: true })
    const cousin = new Browser(server)
    await cousin.signIn(guest)
    expect((await json(cousin, 'GET', '/claude')).status).toBe(403)
    expect((await json(cousin, 'POST', '/claude', { name: 'a', trees: [{ treeId: id }] })).status).toBe(403)

    // Avec son propre espace, il connecte ses arbres, mais pas celui des autres.
    await owner.request('POST', '/api/account/authorized', { email: guest.email })
    expect((await json(cousin, 'POST', '/claude', { name: 'a', trees: [{ treeId: id }] })).status).toBe(404)
    const own = await newTree(cousin)
    const { token, links } = (await json<NewClaudeLink>(cousin, 'POST', '/claude', { name: 'a', trees: [{ treeId: own }] })).body
    expect((await json(owner, 'DELETE', `/claude/${links[0]!.id}`)).status).toBe(404)
    expect((await json(owner, 'PATCH', `/claude/${links[0]!.id}`, { trees: [{ treeId: id }] })).status).toBe(404)
    expect((await raw(token, {}, access.publicUrl)).status).toBe(200)

    // Son espace fermé, son jeton ne vaut plus rien, même si un arbre reste partagé avec lui.
    await owner.request('DELETE', `/api/account/authorized/${guest.email}`)
    expect((await raw(token, {}, access.publicUrl)).status).toBe(401)
    expect(server.db.$client.prepare('SELECT count(*) AS n FROM claude_tokens').get()).toEqual({ n: 0 })
  })

  it('remplacer l’adresse du propriétaire coupe ses connexions', async () => {
    const { token } = (await json<NewClaudeLink>(owner, 'POST', '/claude', { name: 'a', trees: [{ treeId: await newTree() }] })).body
    ensureOwners(server.db, ['nouvelle@example.com'])
    expect((await raw(token, {}, access.publicUrl)).status).toBe(401)
  })
})
