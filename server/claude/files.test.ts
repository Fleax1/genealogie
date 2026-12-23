import type { Client } from '@modelcontextprotocol/client'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { NewClaudeLink } from '../../core/proposals/claude-link.ts'
import { MAX_PROOFS, type ProposalList, type ProposalView } from '../../core/proposals/proposals.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { family, file, tinyJpeg } from '../../tests/support/family.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { startServices } from '../start.ts'
import { DownloadError } from './download.ts'

const pdf = Buffer.from('%PDF-1.7 acte fictif')
const png = Buffer.from('\x89PNG\r\n\x1a\nacte fictif', 'latin1')
const WEB: Record<string, Buffer> = {
  'https://archives.test/1.jpg': tinyJpeg('vue 1'), 'https://archives.test/2.pdf': pdf, 'https://archives.test/visionneuse': Buffer.from('<!DOCTYPE html><html></html>'),
  'https://archives.test/3.tif': Buffer.from('II*\0 acte'),
}
let server: TestServer
let id: number, pierre: number, sessionId: number
let ask: Awaited<ReturnType<typeof connectClaude>>['ask']
let linkId: string
const clients: Client[] = []
beforeEach(async () => {
  server = await startTestServer({
    download: async (address) => {
      if (!WEB[address]) throw new DownloadError('Le site refuse de donner ce fichier à l’application (réponse 403).')
      return WEB[address]
    },
  })
  id = await server.createTree()
  await server.importFile(id, file(...family))
  pierre = (await server.people(id, 'pierre'))[0]!.id
  const { token, links } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId: id, seesLiving: false }] })).body as NewClaudeLink & { links: { links: { id: string }[] } }
  linkId = JSON.stringify(links).match(/"id":"([^"]+)"/)![1]!
  ;({ ask } = await connectClaude(server, clients, token))
  sessionId = (await ask('start_session', { treeId: id, title: 'Actes' })).value.sessionId
})
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
  server.close()
})

const photos = () => {
  try {
    return readdirSync(join(server.dataDir, 'trees', String(id), 'photos'))
  } catch {
    return []
  }
}
const official = (): Record<string, unknown[]> => ({ ...dumpTree(server.db, id), proposals: [], proposal_sessions: [] })
const views = async (view = 'pending') => ((await server.call('GET', `/trees/${id}/proposals?view=${view}`)).body as ProposalList).sessions.flatMap(({ proposals }) => proposals)
const accept = (some: readonly ProposalView[], correction?: unknown) =>
  server.call('POST', `/trees/${id}/proposals/accept`, { proposals: some.map(({ id: one, revision }) => ({ id: one, revision })), correction })
const read = (path: string) => server.app.request(`/api/trees/${id}/${path}`)
const source = async (more: object = {}) =>
  (await ask('propose_source', { treeId: id, sessionId, reason: 'Lu dans un registre fictif', title: 'Mariage fictif', ...more }))
const upload = async (proposalId: number) => new URL((await ask('create_upload_link', { treeId: id, proposalId })).value.url).pathname
const send = (path: string, content: Uint8Array) => server.app.request(path, { method: 'PUT', body: Buffer.from(content) })

it('montre l’acte avant la validation, puis l’ajoute à l’arbre avec sa source', async () => {
  const before = official()
  const { value } = await source({ imageUrls: ['https://archives.test/1.jpg', 'https://archives.test/2.pdf'], transcription: 'L’an 1765…' })
  expect(value).toMatchObject({ state: 'pending', files: 2 })
  expect(value.missingFiles).toBeUndefined()
  await ask('propose_person', { treeId: id, sessionId, reason: 'Nommé dans l’acte', given: 'Marc', surname: 'Témoin', sex: 'M', isDead: true, relation: { kind: 'parent', of: { personId: pierre } }, source: { proposalId: value.proposalId, confidence: 'proven' } })
  expect(official()).toEqual(before)
  expect((await server.acts(id)).acts.map(({ title }) => title)).not.toContain('Mariage fictif')

  const [act, marc] = await views()
  // L'acte se lit aussi à côté de la personne qu'il prouve.
  const files = [{ proposalId: value.proposalId, rank: 0, kind: 'image' }, { proposalId: value.proposalId, rank: 1, kind: 'pdf' }]
  expect([act!.files, marc!.files, marc!.attachTo]).toEqual([files, files, value.proposalId])
  const shown = await read(`proposals/${value.proposalId}/files/0`)
  expect([shown.headers.get('content-type'), Buffer.from(await shown.arrayBuffer())]).toEqual(['image/jpeg', tinyJpeg('vue 1')])
  expect((await read(`proposals/${value.proposalId}/files/1`)).headers.get('content-type')).toBe('application/pdf')
  expect((await read(`proposals/${value.proposalId}/files/2`)).status).toBe(404)
  const other = await server.createTree()
  expect((await server.app.request(`/api/trees/${other}/proposals/${value.proposalId}/files/0`)).status).toBe(404)

  expect((await accept([act!, marc!])).status).toBe(200)
  const added = (await server.acts(id)).acts.find(({ title }) => title === 'Mariage fictif')!
  const { media } = await server.act(id, added.id)
  expect(media.map(({ kind, state }) => [kind, state])).toEqual([['image', 'stored'], ['pdf', 'stored']])
  const stored = await read(`media/${media[1]!.recordId}/${media[1]!.position}`)
  expect([stored.headers.get('content-type'), Buffer.from(await stored.arrayBuffer())]).toEqual(['application/pdf', pdf])
  expect(photos()).toHaveLength(2)
  expect((await views('decided')).map(({ files: left, source: from }) => [left, from?.media.length])).toEqual([[[], 2], [[], 2]])

  // Un export garde le PDF, et l'arbre le reconnaît s'il revient.
  const { content } = await server.exportTree(id)
  expect(Buffer.from(content).toString('latin1')).toContain(`images/photo-${media[1]!.recordId}.pdf`)

  // L'annulation remet la proposition en attente, avec ses images.
  const { changes } = await server.history(id)
  for (const { id: change } of changes) expect((await server.undo(id, change)).status).toBe(200)
  expect(official().records).toEqual(before.records)
  expect((await views())[0]!.files).toEqual(files)
})

it('redemander la même source avec son image complète celle qui attend', async () => {
  const { value: { proposalId } } = await source()
  for (const url of ['https://archives.test/1.jpg', 'https://archives.test/1.jpg']) expect((await source({ imageUrls: [url] })).value).toMatchObject({ proposalId, alreadyPending: true })
  expect((await views()).map(({ files }) => files.length)).toEqual([1])
})

it('fait la proposition sans image, et dit pourquoi elle manque', async () => {
  const { value } = await source({ imageUrls: ['https://archives.test/visionneuse', 'https://archives.test/1.jpg', 'https://archives.test/ferme', 'https://archives.test/3.tif'], link: 'https://archives.test/visionneuse' })
  expect(value).toMatchObject({
    files: 1,
    missingFiles: [
      { url: 'https://archives.test/visionneuse', problem: expect.stringContaining('page web') }, { url: 'https://archives.test/ferme', problem: expect.stringContaining('403') },
      { url: 'https://archives.test/3.tif', problem: expect.stringContaining('ni une image') },
    ],
  })
  expect((await ask('attach_image', { treeId: id, proposalId: value.proposalId, imageUrl: 'https://archives.test/ferme' })).text).toContain('refuse')
  expect((await ask('attach_image', { treeId: id, proposalId: value.proposalId, imageUrl: 'https://archives.test/2.pdf' })).value.files).toBe(2)
  expect((await ask('list_proposals', { treeId: id })).value.sessions[0].proposals).toMatchObject([{ files: 2 }])
  // Une proposition refusée par les règles ne laisse aucun fichier.
  expect((await source({ title: '', imageUrls: ['https://archives.test/1.jpg'] })).isError).toBe(true)
  expect(photos()).toHaveLength(2)
})

it('reçoit un fichier par une adresse qui ne sert qu’une fois', async () => {
  const { value: { proposalId } } = await source()
  const path = await upload(proposalId)
  expect((await send(path, Buffer.from('<svg onload="alert(1)">'))).status).toBe(400)
  expect(await (await send(path, png)).json()).toEqual({ files: 1 })
  expect((await send(path, png)).status).toBe(404)
  expect((await send('/api/claude-files/inconnu', png)).status).toBe(404)
  expect((await read(`proposals/${proposalId}/files/0`)).headers.get('content-type')).toBe('image/png')

  for (let rank = 1; rank < MAX_PROOFS; rank++) await send(await upload(proposalId), png)
  expect(await (await send(await upload(proposalId), png)).json()).toEqual({ error: `Une proposition porte ${MAX_PROOFS} fichiers au plus.` })
  expect(photos()).toHaveLength(MAX_PROOFS)

  const [late, cut] = [await source({ title: 'Autre acte' }), await source({ title: 'Troisième acte' })].map(({ value }) => value.proposalId as number)
  const [latePath, cutPath] = [await upload(late!), await upload(cut!)]
  await ask('withdraw_proposal', { treeId: id, proposalId: late })
  expect((await send(latePath, png)).status).toBe(400)
  await server.call('DELETE', `/claude/${linkId}`)
  expect((await send(cutPath, png)).status).toBe(404)
  expect(photos()).toHaveLength(MAX_PROOFS)
})

it('ne joint rien à une proposition d’une autre sorte, tranchée ou absente', async () => {
  const note = (await ask('propose_note', { treeId: id, sessionId, reason: 'Essai', person: { personId: pierre }, text: 'Une note.' })).value.proposalId
  for (const proposalId of [note, 9999]) {
    expect((await ask('create_upload_link', { treeId: id, proposalId })).text).toContain('n’est plus en attente')
    expect((await ask('attach_image', { treeId: id, proposalId, imageUrl: 'https://archives.test/1.jpg' })).text).toContain('n’est plus en attente')
    expect((await server.sendForm(`/trees/${id}/proposals/${proposalId}/files`, { photo: tinyJpeg() })).status).toBe(409)
  }
  expect(photos()).toEqual([])
})

it('l’utilisateur ajoute l’image lui-même, corrige, et ce qu’il lisait avant ne se valide plus', async () => {
  const { value: { proposalId } } = await source()
  const [old] = await views()
  expect((await server.sendForm(`/trees/${id}/proposals/${proposalId}/files`, { photo: tinyJpeg() })).status).toBe(200)
  expect((await accept([old!])).status).toBe(409)
  // Claude réécrit sa source : l'image reste.
  await source({ replaces: proposalId, title: 'Mariage corrigé' })
  const [now] = await views()
  expect(now).toMatchObject({ title: 'Source : Mariage corrigé', files: [{ rank: 0, kind: 'image' }] })
  // Une correction ne peut nommer aucun fichier.
  const forged = structuredClone(now!.proposal) as { content: { images: string[]; fields: { title: string } } }
  forged.content.fields.title = 'Mariage relu'
  forged.content.images = ['../../genealogie.sqlite', '000000000000000000000000.jpg']
  expect((await accept([now!], forged)).status).toBe(200)
  const added = (await server.acts(id)).acts.find(({ title }) => title === 'Mariage relu')!
  expect((await server.act(id, added.id)).media).toHaveLength(1)
})

it('complète une source connue avec sa seule image', async () => {
  const { acts: [known] } = await server.acts(id).then((found) => (found.acts.length > 0 ? found : server.saveAct(id, { kind: 'deposit', title: 'Acte connu' }, [tinyJpeg('a')]).then(() => server.acts(id))))
  const count = (await server.act(id, known!.id)).media.length
  const { value } = await ask('propose_source', { treeId: id, sessionId, reason: 'Vue suivante', actId: known!.id, imageUrls: ['https://archives.test/2.pdf'] })
  expect(value.files).toBe(1)
  await accept(await views())
  expect((await server.act(id, known!.id)).media).toHaveLength(count + 1)
})

it('reconnaît ses propres fichiers quand un export revient', async () => {
  await source({ imageUrls: ['https://archives.test/1.jpg', 'https://archives.test/2.pdf'] })
  await accept(await views())
  const names = photos().toSorted()
  const { content } = await server.exportTree(id)
  if (await server.importFile(id, content, 'retour.gdz')) await server.confirm(id)
  const { acts } = await server.acts(id)
  const { media } = await server.act(id, acts.find(({ title }) => title === 'Mariage fictif')!.id)
  expect(media.map(({ kind, state }) => [kind, state])).toEqual([['image', 'stored'], ['pdf', 'stored']])
  expect(photos().toSorted()).toEqual(names)
})

it('garde les fichiers en attente au redémarrage, et efface ceux d’une proposition retirée', async () => {
  const [kept, gone] = [(await source({ imageUrls: ['https://archives.test/1.jpg'] })).value, (await source({ title: 'Autre', imageUrls: ['https://archives.test/2.pdf'] })).value]
  await ask('withdraw_proposal', { treeId: id, proposalId: gone.proposalId })
  await server.call('POST', `/trees/${id}/proposals/refuse`, { ids: [kept.proposalId], reason: '' })
  const { utimesSync } = await import('node:fs')
  for (const name of photos()) utimesSync(join(server.dataDir, 'trees', String(id), 'photos', name), 0, 0)
  const { db } = await startServices(server.dataDir)
  db.$client.close()
  expect(photos()).toHaveLength(1)
  expect(photos()[0]).toMatch(/\.jpg$/)
})
