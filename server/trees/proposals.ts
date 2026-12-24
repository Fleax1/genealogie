import { createHash } from 'node:crypto'
import { and, asc, count, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm'
import type { CaseInput } from '../../core/research/cases.ts'
import { EditError } from '../../core/edit/edit.ts'
import { draftFamily, draftId, draftPerson, type DraftProposal, type DraftTree } from '../../core/tree/drafts.ts'
import { pedigreeOf } from '../../core/gedcom/family-links.ts'
import { childOf } from '../../core/gedcom/model.ts'
import { readName } from '../../core/gedcom/project.ts'
import { displayName } from '../../core/text/names.ts'
import { typeOfFile } from '../../core/edit/photos.ts'
import { describeAct } from '../../core/tree/person-details.ts'
import {
  imagesOf, inOrder, isLead, layerOver, LEAD_KINDS, needsOf, peopleOf, prepareLead, prepareProposal, proposalTitle, proposedPerson, StaleError,
  type Prepared, type Proposal, type ProposalContent, type ProposalFile, type ProposalList, type ProposalSource, type ProposalState, type ProposalView, type Ref,
} from '../../core/proposals/proposals.ts'
import { LoopError, type RecordDraft } from '../../core/edit/relatives.ts'
import { canModify, canPropose, isOwner } from '../../core/sharing/sharing.ts'
import type { Shield } from '../../core/sharing/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import { proposals, proposalSessions, users } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { describeDrafts } from './history.ts'
import { findCase, readVersion } from './queries.ts'
import { openRecordReader } from './record-reader.ts'
import { findRecord, openRecordStore, type Reader } from './record-store.ts'

/** Lecture des propositions de Claude et des proches. L'écriture est dans writer.ts : aucune fonction d'ici ne change l'arbre. */

export type StoredProposal = typeof proposals.$inferSelect
/** Propositions déjà tranchées montrées au plus. */
export const DECIDED_PAGE = 100

const hash = (text: string) => createHash('sha256').update(text).digest('base64url').slice(0, 22)

/** Elle s'appuie sur une proposition qui ne peut pas passer avant elle. */
export class BlockedError extends EditError {
  readonly proposalId: number
  readonly plain: string

  constructor(proposalId: number, title: string, reason: string) {
    super(`Elle s’appuie sur « ${title} », ${reason}.`)
    this.proposalId = proposalId
    this.plain = `Elle s’appuie sur la proposition ${proposalId}, ${reason}.`
  }
}
/** Ce qu'un refus peut dire à Claude : jamais le nom de quelqu'un. */
export const plainMessage = (error: EditError): string => (error instanceof LoopError || error instanceof BlockedError ? error.plain : error.message)

const BLOCKED: Record<Exclude<ProposalState, 'pending' | 'accepted'>, string> = { refused: 'qui est refusée', withdrawn: 'qui a été retirée' }

/**
 * Séances ouvertes à qui demande. Un proche ne lit que ce qu'il a proposé. Claude ne lit que ses propres séances, jamais celles
 * d'une connexion qui voyait plus de monde que lui, ni ce qu'un proche a écrit.
 */
const isOwnSession = (scope: TreeScope) => and(
  eq(proposalSessions.treeId, scope.treeId),
  canModify(scope) ? undefined
    : scope.role === 'contributor' ? and(eq(proposalSessions.origin, 'contributor'), eq(proposalSessions.authorId, scope.userId))
    : and(eq(proposalSessions.origin, 'claude'), scope.seesLiving ? undefined : eq(proposalSessions.seesLiving, false)),
)
/**
 * Les pistes d'un dossier d'énigme ne sont qu'au propriétaire, et à Claude qui les propose : lui seul ouvre cette file avec les
 * droits d'un lecteur. Pour un éditeur, elles n'existent pas.
 */
const seesLeads = (scope: TreeScope) => isOwner(scope) || scope.role === 'reader'
/** Propositions de ces séances. */
const isOpenTo = (tx: Pick<AppDatabase, 'select'>, scope: TreeScope) => and(
  eq(proposals.treeId, scope.treeId),
  canModify(scope) ? undefined : inArray(proposals.sessionId, tx.select({ id: proposalSessions.id }).from(proposalSessions).where(isOwnSession(scope))),
  seesLeads(scope) ? undefined : sql`json_extract(${proposals.content}, '$.content.kind') not in ${[...LEAD_KINDS]}`,
)

export interface Evaluation {
  /** Propositions en attente à valider avant, dans l'ordre. */
  needs: number[]
  /** Fiches que celles-ci changeraient. */
  around: RecordDraft[]
  /** Absent si elle ne peut pas se préparer : `error` dit pourquoi. */
  prepared?: Prepared
  print?: string
  error?: EditError
}

/** Les propositions d'un arbre, évaluées sur son contenu du moment. À appeler dans une transaction. */
export function openProposals(tx: Reader, scope: TreeScope) {
  const { treeId } = scope
  const base = openRecordStore(tx, scope)
  const known = new Map<number, StoredProposal | undefined>()
  const find = (id: number) => {
    if (!known.has(id)) {
      const one = tx.select().from(proposals).where(and(eq(proposals.treeId, treeId), eq(proposals.id, id))).get()
      known.set(id, one && isLead(one.content.content) && !seesLeads(scope) ? undefined : one)
    }
    return known.get(id)
  }
  const isPending = (id: number) => find(id)?.state === 'pending'
  const nameOf = (id: number) => {
    const structure = findRecord(tx, scope, id)?.structure
    const name = structure && childOf(structure, 'NAME')
    return { name: displayName(name && readName(name)), sex: (structure && childOf(structure, 'SEX')?.payload) ?? '' }
  }
  const personOf = (ref: Ref) => {
    if ('id' in ref) return nameOf(ref.id)
    const one = find(ref.proposal)
    return one?.state === 'accepted' && one.madeId !== null ? nameOf(one.madeId) : one ? proposedPerson(one.content) : { name: displayName(undefined), sex: '' }
  }
  const titleOf = (content: ProposalContent) => proposalTitle(content, personOf)

  /** Fiche citée, dans l'arbre ou parmi celles que d'autres propositions viennent de préparer. */
  const resolver = (made: ReadonlyMap<number, number | null>) => (ref: Ref): number | undefined => {
    if ('id' in ref) return ref.id
    const one = find(ref.proposal)
    return (one?.state === 'accepted' ? one.madeId : made.get(ref.proposal)) ?? undefined
  }

  /** `id` : son numéro, s'il est déjà connu. */
  const evaluate = (proposal: Proposal, id = 0): Evaluation => {
    const order = inOrder(needsOf(proposal), (id) => (isPending(id) ? needsOf(find(id)!.content) : []))
    const needs = order.filter(isPending)
    const [layer, made] = [layerOver(base), new Map<number, number | null>()]
    const resolve = resolver(made)
    /** Dossiers d'énigme, avec ce que les propositions précédentes y ajoutent. */
    const dossiers = new Map<number, CaseInput | undefined>()
    const prepare = (one: Proposal, proposalId: number): Prepared => {
      if (!isLead(one.content)) return prepareProposal(layer.store, one, resolve)
      const { caseId } = one.content
      const cites = (ref: Ref | null, tag: 'INDI' | 'SOUR') => {
        const cited = ref ? resolve(ref) : undefined
        if (cited !== undefined && layer.store.read(cited)?.tag !== tag) throw new EditError(tag === 'SOUR' ? 'La source citée n’est plus dans l’arbre.' : 'La personne concernée n’est plus dans l’arbre.')
      }
      cites(one.source, 'SOUR')
      if (one.content.kind === 'hypothesis') cites(one.content.person, 'INDI')
      const prepared = prepareLead(one, proposalId, dossiers.has(caseId) ? dossiers.get(caseId) : findCase(tx, scope, caseId), resolve)
      dossiers.set(caseId, prepared.dossier!.next)
      return prepared
    }
    const around = () => [...layer.drafts].map(([recordId, after]) => ({ recordId, before: null, after }))
    try {
      for (const need of order) {
        const one = find(need)
        if (!one) throw new EditError('Elle s’appuie sur une proposition qui n’existe pas.')
        if (one.state === 'accepted') continue
        const block = (reason: string) => new BlockedError(need, one.title, reason)
        if (one.state !== 'pending') throw block(BLOCKED[one.state])
        let prepared: Prepared
        try {
          prepared = prepare(one.content, need)
        } catch (error) {
          throw error instanceof EditError ? block('qui ne peut plus être validée') : error
        }
        if (hash(prepared.print) !== one.print) throw block('qui est périmée')
        layer.add(prepared.records)
        made.set(need, prepared.madeId)
      }
      const before = around()
      const prepared = prepare(proposal, id)
      return { needs, around: before, prepared, print: hash(prepared.print) }
    } catch (error) {
      if (error instanceof EditError) return { needs, around: around(), error }
      throw error
    }
  }
  const isStale = ({ print }: Pick<StoredProposal, 'print'>, found: Evaluation) => found.error instanceof StaleError || (found.print !== undefined && found.print !== print)
  /** Contenu montré et état de l'arbre. Une validation la redonne : elle porte ainsi sur ce que l'utilisateur a lu. */
  const revisionOf = ({ content }: Pick<StoredProposal, 'content'>, { print, error }: Evaluation) => hash(JSON.stringify([content, print ?? error?.message]))
  /** Ce qu'elle demande, sans son motif ni ses fichiers. Une personne déjà ajoutée est citée de la même façon, qu'elle vienne de l'arbre ou d'une proposition. */
  const askOf = ({ content, source, page, quality }: Proposal) => JSON.stringify([{ ...content, images: undefined }, source, page, quality], (_, value: unknown) => {
    const cited = typeof value === 'object' && value !== null && 'proposal' in value ? find(value.proposal as number) : undefined
    return cited?.state === 'accepted' && cited.madeId !== null ? { id: cited.madeId } : value
  })
  /** Propositions en attente qui demandent exactement la même chose. Deux enfants sans prénom ne sont pas forcément le même. */
  const twinsOf = (proposal: Proposal): StoredProposal[] => {
    if (proposal.content.kind === 'person' && proposal.content.person.given.trim() === '') return []
    const ask = askOf(proposal)
    return tx.select().from(proposals).where(and(eq(proposals.treeId, treeId), eq(proposals.state, 'pending'))).orderBy(asc(proposals.id)).all().filter(({ content }) => askOf(content) === ask)
  }
  return { find, isPending, nameOf, personOf, titleOf, resolver, evaluate, isStale, revisionOf, twinsOf }
}

function sourceOf(tx: Reader, scope: TreeScope, book: ReturnType<typeof openProposals>, { content: { source, content }, madeId }: StoredProposal): ProposalSource | null {
  const describe = (actId: number): ProposalSource | null => {
    const record = findRecord(tx, scope, actId)
    if (record?.kind !== 'SOUR') return null
    const { fields, media } = describeAct(record.structure, openRecordReader(tx, scope))
    return { actId, fields, media }
  }
  if (content.kind === 'act') return (madeId ?? content.act) === null ? null : describe((madeId ?? content.act)!)
  if (source === null) return null
  if ('id' in source) return describe(source.id)
  const one = book.find(source.proposal)
  if (one?.state === 'accepted' && one.madeId !== null) return describe(one.madeId)
  return one?.content.content.kind === 'act' ? { proposalId: one.id, fields: one.content.content.fields, media: [] } : null
}

/** Proposition qui porte les fichiers de la source : elle-même, ou celle qu'elle cite. Une fois validée, ils sont dans l'arbre. */
function holderOf(book: ReturnType<typeof openProposals>, one: StoredProposal): StoredProposal | undefined {
  const { content, source } = one.content
  const holder = content.kind === 'act' ? one : source && 'proposal' in source ? book.find(source.proposal) : undefined
  return holder?.state === 'pending' || holder?.state === 'refused' ? holder : undefined
}
const filesOf = ({ id, content }: StoredProposal): ProposalFile[] => imagesOf(content.content).map((name, rank) => ({ proposalId: id, rank, kind: typeOfFile(name) === 'pdf' ? 'pdf' : 'image' }))

/** Dossier que complète une piste, et ce qu'elle dit de chaque hypothèse. */
function dossierOf(tx: Reader, scope: TreeScope, book: ReturnType<typeof openProposals>, { content: { content } }: StoredProposal): Pick<ProposalView, 'dossier'> {
  const current = isLead(content) ? findCase(tx, scope, content.caseId) : undefined
  if (!isLead(content) || !current) return {}
  const textOf = (ref: Ref) => {
    const known = 'id' in ref ? current.hypotheses.find(({ id }) => id === ref.id) : undefined
    if (known) return known.text || book.nameOf(known.personId!).name
    const one = 'id' in ref ? undefined : book.find(ref.proposal)?.content.content
    return one?.kind === 'hypothesis' ? one.text || book.personOf(one.person!).name : 'Hypothèse retirée'
  }
  const personId = content.kind === 'hypothesis' && content.person && book.resolver(new Map())(content.person)
  return { dossier: {
    id: current.id, question: current.question, ...(typeof personId === 'number' && { personId }),
    weights: content.kind === 'clue' ? content.weights.map(({ hypothesis, side }) => ({ text: textOf(hypothesis), side })) : [],
  } }
}

/** Nom du fichier joint à une proposition, si elle est ouverte à qui le demande. */
export function readProposalFile(db: AppDatabase, scope: TreeScope, id: number, rank: number): string | undefined {
  const one = db.select({ content: proposals.content }).from(proposals).where(and(isOpenTo(db, scope), eq(proposals.id, id))).get()
  return one && imagesOf(one.content.content)[rank]
}

/** Propositions en attente, ou les dernières tranchées, par séance. Elles citent tout le monde, personnes vivantes comprises : core/sharing/sharing.ts, `seesProposals`, dit qui les lit. */
export function readProposals(db: AppDatabase, scope: TreeScope, view: 'pending' | 'decided' = 'pending'): ProposalList {
  return db.transaction((tx) => {
    const { treeId, userId } = scope
    const isShown = view === 'pending' ? eq(proposals.state, 'pending') : ne(proposals.state, 'pending')
    const found = tx.select().from(proposals).where(and(isOpenTo(tx, scope), isShown))
      .orderBy(...(view === 'pending' ? [asc(proposals.id)] : [desc(proposals.decidedAt), desc(proposals.id)])).limit(view === 'pending' ? -1 : DECIDED_PAGE + 1).all()
    const page = view === 'pending' ? found : found.slice(0, DECIDED_PAGE)
    const book = openProposals(tx, scope)
    const evaluated = new Map<number, Evaluation>()
    const evaluationOf = (one: StoredProposal) => {
      const known = evaluated.get(one.id) ?? book.evaluate(one.content, one.id)
      evaluated.set(one.id, known)
      return known
    }
    const neededBy = new Map<number, number>()
    if (view === 'pending') for (const { content } of page) for (const id of needsOf(content)) neededBy.set(id, (neededBy.get(id) ?? 0) + 1)

    const bySession = Map.groupBy(page, ({ sessionId }) => sessionId)
    const sessions = new Map(bySession.size === 0 ? [] : tx.select().from(proposalSessions)
      .where(and(eq(proposalSessions.treeId, treeId), inArray(proposalSessions.id, [...bySession.keys()]))).orderBy(desc(proposalSessions.id)).all().map((one) => [one.id, one]))
    const guests = [...sessions.values()].flatMap(({ origin, authorId }) => (origin === 'contributor' ? [authorId] : []))
    // Un éditeur n'a pas à connaître l'adresse des autres invités.
    const emails = new Map(!isOwner(scope) || guests.length === 0 ? [] : tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, guests)).all().map(({ id, email }) => [id, email]))

    const viewOf = (one: StoredProposal): ProposalView => {
      const { id, sessionId, title, state, content: proposal, refusal, isCorrected, createdAt, decidedAt } = one
      const holder = holderOf(book, one)
      const base = { id, sessionId, from: sessions.get(sessionId)!.origin, title, state, proposal, refusal, isCorrected, createdAt, neededBy: neededBy.get(id) ?? 0, source: sourceOf(tx, scope, book, one), files: holder ? filesOf(holder) : [], ...dossierOf(tx, scope, book, one) }
      if (state !== 'pending') return { ...base, revision: '', records: [], isStale: false, problem: '', isCorrectable: false, needs: [], decidedAt }
      const own = evaluationOf(one)
      return {
        ...base, ...(holder?.state === 'pending' && { attachTo: holder.id }), decidedAt: null, revision: book.revisionOf(one, own), isStale: book.isStale(one, own), problem: own.error?.message ?? '',
        // Rien ne se corrige dans le retrait d'une note : il se valide ou se refuse.
        isCorrectable: proposal.content.kind !== 'remove-note' && !(own.error instanceof BlockedError || own.error instanceof StaleError),
        records: own.prepared ? describeDrafts(tx, scope, own.prepared.records, own.around) : [],
        needs: own.needs.map((need) => {
          const other = book.find(need)!
          return { id: need, title: other.title, revision: book.revisionOf(other, evaluationOf(other)) }
        }),
      }
    }
    return {
      sessions: [...sessions.values()].map(({ id, origin, title, summary, linkName, createdAt, authorId }) => {
        const [isGuest, email] = [origin === 'contributor', emails.get(authorId)]
        return { id, from: origin, ...(isGuest && authorId === userId && { isMine: true as const }), ...(isGuest && email && { email }), title, summary, linkName, createdAt, proposals: bySession.get(id)!.map(viewOf) }
      }),
      hasMore: found.length > page.length,
    }
  })
}

/**
 * Ce que les propositions en attente ajouteraient au dessin, toutes ensemble. Une proposition périmée, bloquée, ou qui en
 * contredit une plus ancienne n'y est pas posée : elle reste dans la file. Rien n'est écrit. Mêmes droits que `readProposals`.
 */
export function readDrafts(db: AppDatabase, scope: TreeScope): DraftTree {
  return db.transaction((tx) => {
    const book = openProposals(tx, scope)
    const pending = tx.select({ id: proposals.id }).from(proposals).where(and(isOpenTo(tx, scope), eq(proposals.state, 'pending'))).orderBy(asc(proposals.id)).all().map(({ id }) => id)
      // Une piste ne change pas l'arbre : rien n'est à dessiner.
      .filter((id) => !isLead(book.find(id)!.content.content))
    const base = openRecordStore(tx, scope)
    let [current, reserved] = [0, 0]
    const layer = layerOver({ ...base, reserve(kind) {
      const id = draftId(current, reserved++)
      return { id, xref: base.freeXref(kind, id) }
    } })
    const made = new Map<number, number | null>()
    const resolve = book.resolver(made)
    for (const id of inOrder(pending, (one) => needsOf(book.find(one)!.content).filter(book.isPending))) {
      const one = book.find(id)!
      ;[current, reserved] = [id, 0]
      try {
        const prepared = prepareProposal(layer.store, one.content, resolve)
        if (hash(prepared.print) !== one.print) continue
        layer.add(prepared.records)
        made.set(id, prepared.madeId)
      } catch (error) {
        if (!(error instanceof EditError)) throw error
      }
    }
    const pedigreeIn = (childId: number, xref: string | undefined) => {
      const link = layer.store.read(childId)?.children.find(({ tag, pointer }) => tag === 'FAMC' && pointer !== undefined && pointer === xref)
      return link && pedigreeOf(link)
    }
    const drafts = [...layer.drafts].flatMap(([id, structure]) => (structure ? [{ id, structure }] : []))
    return {
      version: readVersion(tx, scope) ?? '',
      people: drafts.flatMap(({ id, structure }) => (id < 0 && structure.tag === 'INDI' ? [draftPerson(id, structure)] : [])),
      families: drafts.flatMap(({ id, structure }) => (structure.tag === 'FAM' ? [draftFamily(id, structure, layer.store.members(id), (child) => pedigreeIn(child, structure.xref))] : [])),
      proposals: pending.map((id): DraftProposal => {
        const { title, content: { content } } = book.find(id)!
        const adds = content.kind === 'person' ? (made.get(id) ?? undefined) : undefined
        return { id, title, personIds: [...new Set([...(adds === undefined ? [] : [adds]), ...peopleOf(content).flatMap((ref) => resolve(ref) ?? [])])], ...(adds !== undefined && { adds }) }
      }),
    }
  })
}

/** Propositions en attente parmi celles que cette personne, ou cette connexion de Claude, peut lire. */
export const countPending = (tx: Pick<AppDatabase, 'select'>, scope: TreeScope): number =>
  tx.select({ total: count() }).from(proposals).where(and(isOpenTo(tx, scope), eq(proposals.state, 'pending'))).get()?.total ?? 0

/** Séance que l'on peut lire et compléter. */
export const findSession = (tx: Pick<AppDatabase, 'select'>, scope: TreeScope, id: number) =>
  tx.select().from(proposalSessions).where(and(isOwnSession(scope), eq(proposalSessions.id, id))).get()

/** Dernière séance d'un proche, si elle est assez récente pour y ranger sa nouvelle proposition. */
export const findOpenSession = (tx: Pick<AppDatabase, 'select'>, scope: TreeScope, since: number) =>
  canPropose(scope) ? tx.select({ id: proposalSessions.id }).from(proposalSessions).where(and(isOwnSession(scope), gte(proposalSessions.createdAt, since))).orderBy(desc(proposalSessions.id)).limit(1).get()?.id : undefined

/** Ce que Claude relit de ses propositions. */
export interface ProposalStatus {
  proposalId: number
  title: string
  state: ProposalState
  /** Motif que l'utilisateur a donné. */
  refusal?: string
  correctedByUser?: true
  /** Personne ou acte ajouté, une fois validée. */
  personId?: number
  actId?: number
  /** Son numéro dans le dossier, une fois validée. */
  hypothesisId?: number
  isStale?: true
  problem?: string
  needs?: number[]
  /** Images et PDF joints à une source proposée. */
  files?: number
}
export interface SessionStatus {
  sessionId: number
  title: string
  summary: string
  proposals: ProposalStatus[]
}
const HIDDEN_TITLE = 'Proposition sur une personne masquée'

/** Séances de Claude, de la plus récente à la plus ancienne. Le titre d'une proposition se tait si elle cite une personne masquée depuis. */
export function readSessionStatuses(db: AppDatabase, scope: TreeScope, shield: Shield | undefined, { sessionId, limit, isCaseShown = () => !shield }: { sessionId?: number | undefined; limit: number; /** Dossiers d'énigme que cette connexion lit. */ isCaseShown?: (caseId: number) => boolean }): SessionStatus[] {
  return db.transaction((tx) => {
    const { treeId } = scope
    const sessions = tx.select().from(proposalSessions).where(and(isOwnSession(scope), sessionId === undefined ? undefined : eq(proposalSessions.id, sessionId))).orderBy(desc(proposalSessions.id)).limit(limit).all()
    const book = openProposals(tx, scope)
    const isHidden = (one: StoredProposal, seen = new Set<number>()): boolean => {
      if (!shield || seen.has(one.id)) return false
      seen.add(one.id)
      if (one.madeId !== null && shield.hidden.has(one.madeId)) return true
      const { content } = one.content
      if (isLead(content) && !isCaseShown(content.caseId)) return true
      return peopleOf(content).some((ref) => {
        const other = 'id' in ref ? undefined : book.find(ref.proposal)
        return 'id' in ref ? shield.hidden.has(ref.id) : other !== undefined && isHidden(other, seen)
      })
    }
    const statusOf = (one: StoredProposal): ProposalStatus => {
      const { id, state, refusal, isCorrected, madeId, content } = one
      const base = { proposalId: id, title: isHidden(one) || shield?.isRevealing(one.title) ? HIDDEN_TITLE : one.title, state }
      if (state === 'pending') {
        const own = book.evaluate(content, id)
        return { ...base, ...(own.needs.length > 0 && { needs: own.needs }), ...(content.content.kind === 'act' && { files: imagesOf(content.content).length }), ...(book.isStale(one, own) && { isStale: true }), ...(own.error && { problem: plainMessage(own.error) }) }
      }
      const made = state !== 'accepted' ? {} : content.content.kind === 'hypothesis' ? { hypothesisId: -id } : madeId !== null ? (content.content.kind === 'act' ? { actId: madeId } : { personId: madeId }) : {}
      return { ...base, ...(state === 'refused' && refusal && { refusal: shield?.isRevealing(refusal) ? 'Motif masqué' : refusal }), ...(state === 'accepted' && isCorrected && { correctedByUser: true }), ...made }
    }
    return sessions.map(({ id, title, summary }) => ({
      sessionId: id, title, summary,
      proposals: tx.select().from(proposals).where(and(eq(proposals.treeId, treeId), eq(proposals.sessionId, id))).orderBy(asc(proposals.id)).all().map(statusOf),
    }))
  })
}
