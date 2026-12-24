import { and, eq, inArray } from 'drizzle-orm'
import { EditError } from '../../../core/edit/edit.ts'
import { correctProposal, imagesOf, inOrder, isLead, MAX_CONTRIBUTED, MAX_PENDING, MAX_PROOFS, needsOf, type Proposal } from '../../../core/proposals/proposals.ts'
import { canPropose } from '../../../core/sharing/sharing.ts'
import type { AppDatabase } from '../../db/database.ts'
import { proposals, proposalSessions } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { countPending, findOpenSession, findSession, openProposals } from '../proposals.ts'
import { readCurrentImport } from '../queries.ts'
import { type EditOutcome, saveChange } from './records.ts'
import { writeCase } from './research.ts'
import { DAY, type Writer } from './shared.ts'

// Propositions de Claude et des proches. Les quatre premières fonctions et `attachToProposal` sont les seules que la porte de Claude appelle : aucune ne touche à l'arbre.

/** Ouvre une séance de recherche. Renvoie son numéro. */
export function openSession(db: AppDatabase, { treeId, userId, seesLiving }: TreeScope, linkName: string, title: string): number {
  return db.insert(proposalSessions).values({ treeId, title, linkName, seesLiving, authorId: userId, createdAt: Date.now() }).returning({ id: proposalSessions.id }).get().id
}

/** Faux si cette connexion n'a pas accès à la séance. */
export function summarizeSession(db: AppDatabase, scope: TreeScope, sessionId: number, summary: string): boolean {
  return db.transaction(
    (tx) => {
      if (!findSession(tx, scope, sessionId)) return false
      tx.update(proposalSessions).set({ summary }).where(and(eq(proposalSessions.treeId, scope.treeId), eq(proposalSessions.id, sessionId))).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

interface QueueWords {
  noSession: string
  full: string
  decide: string
  max: number
}
const CLAUDE_QUEUE: QueueWords = {
  noSession: 'Cette séance n’existe pas. Ouvre-en une avec start_session.', max: MAX_PENDING,
  full: `Il y a déjà ${MAX_PENDING} propositions en attente dans cet arbre.`, decide: 'L’utilisateur doit d’abord en trancher.',
}
const CONTRIBUTOR_QUEUE: QueueWords = {
  noSession: 'Cette proposition n’est plus en attente.', max: MAX_CONTRIBUTED,
  full: `Tu as déjà ${MAX_CONTRIBUTED} propositions en attente dans cet arbre.`, decide: 'Le propriétaire de l’arbre doit d’abord en trancher.',
}

/** Propositions qui peuvent s'enchaîner. Au-delà, chacune demanderait de relire toutes les autres. */
const MAX_NEEDS = 40

interface SavedProposal {
  id: number
  title: string
  /** Propositions en attente à valider avant elle. */
  needs: number[]
  /** La même attendait déjà : aucune n'a été ajoutée. */
  isKnown?: true
}
function queueProposal(tx: Writer, scope: TreeScope, sessionId: number, proposal: Proposal, replaces: number | undefined, words: QueueWords): SavedProposal {
  const { treeId } = scope
  if (!findSession(tx, scope, sessionId)) throw new EditError(words.noSession)
  const book = openProposals(tx, scope)
  const before = replaces === undefined ? undefined : book.find(replaces)
  if (replaces !== undefined && (before?.state !== 'pending' || before.sessionId !== sessionId)) throw new EditError('Cette proposition n’est plus en attente dans cette séance : elle ne se remplace pas.')
  if (before && before.content.content.kind !== proposal.content.kind) throw new EditError('Une proposition se remplace par une autre de même sorte. Retire-la, puis fais-en une nouvelle.')
  if (!before && countPending(tx, scope) >= words.max) throw new EditError(`${words.full} ${words.decide}`)
  for (const id of needsOf(proposal)) {
    const one = book.find(id)
    if (!one || !findSession(tx, scope, one.sessionId)) throw new EditError(`La proposition ${id} n’existe pas.`)
  }
  const chain = inOrder(needsOf(proposal), (id) => (book.isPending(id) ? needsOf(book.find(id)!.content) : []))
  if (replaces !== undefined && chain.includes(replaces)) throw new EditError('Une proposition ne peut pas s’appuyer sur elle-même.')
  const { prepared, print, error, needs } = book.evaluate(proposal)
  if (!prepared || print === undefined) throw error!
  if (needs.length > MAX_NEEDS) throw new EditError(`Trop de propositions s’enchaînent : ${MAX_NEEDS} au plus. ${words.decide}`)

  // Claude redemande parfois la même chose : il retrouve sa proposition, au lieu d'en ajouter une deuxième.
  const twin = before ? undefined : book.twinsOf(proposal).find((one) => one.print === print && findSession(tx, scope, one.sessionId))
  if (twin) {
    const [{ content }, images] = [twin.content, imagesOf(proposal.content)]
    // Elle attendait sans image : celle-ci la complète.
    if (content.kind === 'act' && imagesOf(content).length === 0 && images.length > 0) tx.update(proposals).set({ content: { ...twin.content, content: { ...content, images: [...images] } } }).where(and(eq(proposals.treeId, treeId), eq(proposals.id, twin.id))).run()
    return { id: twin.id, title: twin.title, needs, isKnown: true }
  }

  // Une source réécrite garde les images déjà jointes, sauf si d'autres les remplacent.
  const joined = before ? imagesOf(before.content.content) : []
  const kept: Proposal = joined.length > 0 && proposal.content.kind === 'act' && !proposal.content.images ? { ...proposal, content: { ...proposal.content, images: [...joined] } } : proposal
  const row = { content: kept, title: book.titleOf(proposal.content), print, changeId: null, madeId: null, isCorrected: false }
  if (replaces !== undefined) {
    tx.update(proposals).set(row).where(and(eq(proposals.treeId, treeId), eq(proposals.id, replaces))).run()
    return { id: replaces, title: row.title, needs }
  }
  const { id } = tx.insert(proposals).values({ ...row, treeId, sessionId, state: 'pending', createdAt: Date.now() }).returning({ id: proposals.id }).get()
  return { id, title: row.title, needs }
}

/**
 * Enregistre une proposition, ou en remplace une encore en attente. Elle doit pouvoir s'appliquer à l'arbre d'aujourd'hui,
 * avec celles dont elle dépend. Lève une EditError sinon.
 */
export const saveProposal = (db: AppDatabase, scope: TreeScope, sessionId: number, proposal: Proposal, replaces?: number): SavedProposal =>
  db.transaction((tx) => queueProposal(tx, scope, sessionId, proposal, replaces, CLAUDE_QUEUE), { behavior: 'immediate' })

/** La même chose pour un proche. Ses propositions d'une même journée sont rangées ensemble : il n'a pas de séance à ouvrir. */
export function contribute(db: AppDatabase, scope: TreeScope, proposal: Proposal, replaces?: number): SavedProposal {
  if (!canPropose(scope)) throw new Error('Seul un contributeur propose depuis l’application')
  // Une piste ou le retrait d'une note ne se propose que par la porte de Claude.
  if (isLead(proposal.content) || proposal.content.kind === 'remove-note') throw new EditError('Cette proposition n’est pas valide.')
  const { treeId, userId, seesLiving } = scope
  return db.transaction(
    (tx) => {
      const now = Date.now()
      const before = replaces === undefined ? undefined : tx.select({ sessionId: proposals.sessionId }).from(proposals).where(and(eq(proposals.treeId, treeId), eq(proposals.id, replaces))).get()
      if (replaces !== undefined && !before) throw new EditError(CONTRIBUTOR_QUEUE.noSession)
      const sessionId = before?.sessionId ?? findOpenSession(tx, scope, now - DAY)
        ?? tx.insert(proposalSessions).values({ treeId, origin: 'contributor', title: '', linkName: '', seesLiving, authorId: userId, createdAt: now }).returning({ id: proposalSessions.id }).get().id
      return queueProposal(tx, scope, sessionId, proposal, replaces, CONTRIBUTOR_QUEUE)
    },
    { behavior: 'immediate' },
  )
}

/**
 * Joint des images ou des PDF, déjà rangés sur le disque, à une source encore en attente. Aucune fiche ne les cite avant sa
 * validation. Renvoie leur nombre, undefined si cette proposition n'en reçoit pas.
 */
export function attachToProposal(db: AppDatabase, scope: TreeScope, id: number, names: readonly string[]): number | undefined {
  return db.transaction(
    (tx) => {
      const one = openProposals(tx, scope).find(id)
      if (one?.state !== 'pending' || one.content.content.kind !== 'act' || !findSession(tx, scope, one.sessionId)) return undefined
      const { content } = one.content
      const images = [...(content.images ?? []), ...names]
      if (images.length > MAX_PROOFS) throw new EditError(`Une proposition porte ${MAX_PROOFS} fichiers au plus.`)
      tx.update(proposals).set({ content: { ...one.content, content: { ...content, images } } }).where(and(eq(proposals.treeId, scope.treeId), eq(proposals.id, id))).run()
      return images.length
    },
    { behavior: 'immediate' },
  )
}

/** Claude ou un proche retire de ses propositions en attente. Faux, sans rien changer, si l'une ne l'est plus ou n'est pas à lui. */
export function withdrawProposals(db: AppDatabase, scope: TreeScope, ids: readonly number[]): boolean {
  return db.transaction(
    (tx) => {
      const book = openProposals(tx, scope)
      if (!ids.every((id) => book.isPending(id) && findSession(tx, scope, book.find(id)!.sessionId))) return false
      tx.update(proposals).set({ state: 'withdrawn', decidedAt: Date.now() }).where(and(eq(proposals.treeId, scope.treeId), inArray(proposals.id, [...ids]))).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/**
 * L'utilisateur valide des propositions : toutes entrent dans l'arbre, ou aucune. `revision` est ce qu'il a sous les yeux :
 * « stale » si la proposition ou l'arbre a changé depuis. `correction` : la dernière de la liste, telle qu'il l'a corrigée.
 */
export function acceptProposals(db: AppDatabase, scope: TreeScope, list: readonly { id: number; revision: string }[], correction?: unknown): EditOutcome {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      const shown = openProposals(tx, scope)
      if (importId === undefined || !list.every(({ id }) => shown.find(id))) return { state: 'missing' }
      const isSame = ({ id, revision }: { id: number; revision: string }) => shown.isPending(id) && shown.revisionOf(shown.find(id)!, shown.evaluate(shown.find(id)!.content, id)) === revision
      if (!list.every(isSame)) return { state: 'stale' }
      const ids = new Set(list.map(({ id }) => id))
      const correctedId = correction === undefined ? undefined : list.at(-1)!.id
      const order = inOrder([...ids], (id) => (shown.isPending(id) ? needsOf(shown.find(id)!.content) : [])).filter((id) => shown.isPending(id))
      const absent = order.find((id) => !ids.has(id))
      if (absent !== undefined) throw new EditError(`Valide d’abord « ${shown.find(absent)!.title} » : cette proposition s’appuie dessus.`)

      let outcome: EditOutcome = { state: 'unchanged' }
      for (const id of order) {
        // Relu à chaque fois : la précédente a changé l'arbre.
        const book = openProposals(tx, scope)
        const one = book.find(id)!
        // Une autre de la liste demandait la même chose : elle vient d'entrer avec elle.
        if (one.state !== 'pending') continue
        // Deux hypothèses semblables gardent chacune leur numéro : d'autres pistes le citent.
        const twins = one.content.content.kind === 'hypothesis' ? [] : book.twinsOf(one.content).filter((twin) => twin.id !== id && imagesOf(twin.content.content).every((name) => imagesOf(one.content.content).includes(name)))
        const content = id !== correctedId ? one.content : correctProposal(one.content, correction)
        if (!content) throw new EditError('Cette correction n’est pas valide.')
        const found = book.evaluate(content, id)
        const about = order.length > 1 ? `« ${one.title} » : ` : ''
        if (!found.prepared) throw new EditError(`${about}${found.error!.message}`)
        if (id !== correctedId && book.isStale(one, found)) {
          throw new EditError(order.length > 1 ? `« ${one.title} » ne correspond plus à l’arbre une fois les autres validées. Valide-les une par une.` : 'Cette proposition est périmée : corrige-la, ou refuse-la.')
        }
        const { records: drafts, madeId, dossier } = found.prepared
        const from = tx.select({ origin: proposalSessions.origin, authorId: proposalSessions.authorId }).from(proposalSessions).where(and(eq(proposalSessions.treeId, treeId), eq(proposalSessions.id, one.sessionId))).get()!
        if (dossier) writeCase(tx, scope, dossier.id, dossier.next)
        const changeId = dossier ? null : saveChange(tx, scope, importId, drafts, from.origin === 'claude' ? { origin: 'claude' } : { proposedBy: from.authorId })
        tx.update(proposals)
          .set({
            content, title: book.titleOf(content.content), print: found.print!, state: 'accepted', refusal: '', changeId, madeId,
            isCorrected: one.isCorrected || JSON.stringify(content) !== JSON.stringify(one.content), decidedAt: Date.now(), decidedBy: userId,
          })
          .where(and(eq(proposals.treeId, treeId), eq(proposals.id, id))).run()
        // La même chose proposée deux fois n'entre qu'une fois. Ce qui s'appuie sur l'autre retrouve la fiche ajoutée.
        if (twins.length > 0) {
          tx.update(proposals).set({ state: 'accepted', refusal: '', changeId, madeId, decidedAt: Date.now(), decidedBy: userId })
            .where(and(eq(proposals.treeId, treeId), inArray(proposals.id, twins.map((twin) => twin.id)))).run()
        }
        outcome = { state: 'done', changeId, personId: content.content.kind === 'person' ? madeId : null }
      }
      return outcome
    },
    { behavior: 'immediate' },
  )
}

/** L'utilisateur refuse des propositions, avec un motif que Claude ou le proche pourra relire. Faux, sans rien changer, si l'une n'est plus en attente. */
export function refuseProposals(db: AppDatabase, scope: TreeScope, ids: readonly number[], refusal: string): boolean {
  return db.transaction(
    (tx) => {
      const book = openProposals(tx, scope)
      if (!ids.every((id) => book.isPending(id))) return false
      tx.update(proposals).set({ state: 'refused', refusal, decidedAt: Date.now(), decidedBy: scope.userId })
        .where(and(eq(proposals.treeId, scope.treeId), inArray(proposals.id, [...ids]))).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Remet en attente une proposition refusée. Faux si elle ne l'est pas. */
export const reopenProposal = (db: AppDatabase, scope: TreeScope, id: number): boolean =>
  openProposals(db, scope).find(id) !== undefined && db.update(proposals).set({ state: 'pending', refusal: '', decidedAt: null, decidedBy: null })
    .where(and(eq(proposals.treeId, scope.treeId), eq(proposals.id, id), eq(proposals.state, 'refused'))).run().changes > 0
