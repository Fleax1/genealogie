import { actFieldsOf, applyActFields, type ActStore } from '../edit/act-entry.ts'
import { isSingleEvent, isWebAddress, readActFields, type ActFields } from '../edit/acts.ts'
import { addClue, addHypothesis, CASE_TEXT_MAX, isSide, type CaseInput, type Side } from '../research/cases.ts'
import type { AdoptionInput } from '../edit/adoption.ts'
import { notesIn } from '../edit/notes.ts'
import type { ChangedRecord } from '../edit/changes.ts'
import {
  applyEdit, cite, EditError, FAMILY_EVENT_CHOICES, isFields, isRank, NAME_TYPES, needsType, PERSON_EVENT_CHOICES, QUALITIES, readEdit, readEditable, readLine, readText, rebuild, setText, TEXT_MAX,
  type EventInput, type Fields,
} from '../edit/edit.ts'
import { pedigreeOf } from '../gedcom/family-links.ts'
import { childOf, type GedcomStructure } from '../gedcom/model.ts'
import { readName } from '../gedcom/project.ts'
import { eventLabel, nameTypeLabel } from '../text/labels.ts'
import { displayName, ofPerson } from '../text/names.ts'
import type { Media } from '../tree/person-details.ts'
import {
  applyRelativeEdit, isBlank, PEDIGREE_CHOICES, pedigreeChoice, readDatedPlace, readNewPerson,
  type DatedPlace, type NewPerson, type PedigreeChoice, type RecordDraft, type RelativeEdit, type Who,
} from '../edit/relatives.ts'
import { searchKey } from '../text/text.ts'
import type { TreeSummary } from '../tree/trees.ts'

/**
 * Propositions de Claude, ou d'un proche qui contribue. Une proposition dit ce qu'elle veut changer, jamais comment écrire les fiches : celles-ci se
 * préparent avec les mêmes règles qu'une saisie, une fois pour montrer l'avant et l'après, une autre pour valider.
 */

/** Quelqu'un ou un acte de l'arbre, ou ce qu'une autre proposition veut y ajouter. */
export type Ref = { id: number } | { proposal: number }

export const RELATION_KINDS = ['parent', 'child', 'sibling', 'partner'] as const
export type RelationKind = (typeof RELATION_KINDS)[number]
/** La personne proposée est le parent, l'enfant… de `of`. */
export interface Relation {
  kind: RelationKind
  of: Ref
  /** Pour un enfant, son autre parent, s'il faut choisir l'union. Pour un conjoint, un enfant dont il est l'autre parent. */
  with: Ref | null
  /** L'autre parent de l'enfant n'est pas connu : il n'entre dans aucun couple. */
  isAlone?: true
  pedigree: PedigreeChoice
  marriage: DatedPlace
}

export type ProposalContent =
  | { kind: 'person'; person: NewPerson; relation: Relation | null }
  | { kind: 'link'; person: Ref; relation: Relation }
  /** `isUnion` : l'événement est celui du couple. `spouse` peut manquer s'il n'y a qu'une union. `target` : l'événement à corriger. */
  /**
   * `adopters` : pour une adoption, une ou deux personnes qui adoptent. Le lien de famille est ajouté avec l'événement s'il manque.
   */
  | { kind: 'event'; person: Ref; isUnion: boolean; spouse: Ref | null; target: EventInput | null; event: EventInput; adopters?: Ref[] }
  | { kind: 'identity'; person: Ref; given: string; surname: string; nickname: string; sex: string }
  /** Nom à ajouter après les autres : le nom principal ne change pas. */
  | { kind: 'name'; person: Ref; given: string; surname: string; type: string }
  | { kind: 'note'; person: Ref; text: string }
  /**
   * Note à retirer, reconnue à son texte. `event` : l'événement qui la porte, null si c'est la fiche ou l'union entière.
   * `copy` : son rang parmi les notes de même texte au même endroit.
   */
  | { kind: 'remove-note'; person: Ref; isUnion: boolean; spouse: Ref | null; event: EventInput | null; text: string; copy: number }
  /**
   * `act` : l'acte à compléter, null pour un nouveau. `images` : images et PDF rangés avec les photos de l'arbre. Aucune fiche
   * ne les cite avant la validation. Seul le serveur écrit cette liste : ce qui vient d'ailleurs n'est pas lu.
   */
  | { kind: 'act'; act: number | null; fields: ActFields; images?: string[] }
  /** Hypothèse ou indice à ajouter à un dossier d'énigme. L'arbre n'en est pas changé. */
  | { kind: 'hypothesis'; caseId: number; text: string; person: Ref | null }
  | { kind: 'clue'; caseId: number; text: string; reference: string; link: string; weights: LeadWeight[] }
/** `hypothesis` : celle du dossier, ou celle qu'une autre proposition veut y ajouter. */
export interface LeadWeight { hypothesis: Ref; side: Side }

export type LeadContent = Extract<ProposalContent, { kind: 'hypothesis' | 'clue' }>
export const LEAD_KINDS = ['hypothesis', 'clue'] as const
/** Elle vise un dossier d'énigme, réservé au propriétaire : aucun invité ne la lit, même s'il peut valider les autres. */
export const isLead = (content: ProposalContent): content is LeadContent => content.kind === 'hypothesis' || content.kind === 'clue'

export interface Proposal {
  content: ProposalContent
  /** Acte qui la prouve. Sans lui, c'est une hypothèse. */
  source: Ref | null
  page: string
  /** Niveau de confiance de la norme, de 0 à 3. */
  quality: string
  reason: string
}

export const PROPOSAL_STATES = ['pending', 'accepted', 'refused', 'withdrawn'] as const
export type ProposalState = (typeof PROPOSAL_STATES)[number]

/** D'où viennent les propositions d'une séance. */
export const PROPOSAL_ORIGINS = ['claude', 'contributor'] as const
export type ProposalOrigin = (typeof PROPOSAL_ORIGINS)[number]

/** Propositions de Claude en attente dans un arbre, au plus. */
export const MAX_PENDING = 300
/** Celles d'un même proche. */
export const MAX_CONTRIBUTED = 100
export const SESSION_TITLE_MAX = 120
export const SUMMARY_MAX = 10_000
export const REASON_MAX = 4000
export const REFUSAL_MAX = 1000
/** Images et PDF joints à une proposition. */
export const MAX_PROOFS = 6

// Ce que l'écran reçoit.

export interface ProposalSource {
  /** Acte de l'arbre, sinon la proposition qui l'ajoute. */
  actId?: number
  proposalId?: number
  fields: ActFields
  media: Media[]
}
/** Image ou PDF joint à une proposition, qui n'est pas encore dans l'arbre. */
export interface ProposalFile {
  proposalId: number
  /** Rang dans cette proposition. */
  rank: number
  kind: 'image' | 'pdf'
}
export interface ProposalView {
  id: number
  sessionId: number
  from: ProposalOrigin
  title: string
  state: ProposalState
  /** Contenu et arbre tels que montrés : le serveur refuse une validation faite sur autre chose. */
  revision: string
  proposal: Proposal
  /** Avant et après. Vide si elle ne peut pas se préparer, ou n'est plus en attente. */
  records: ChangedRecord[]
  source: ProposalSource | null
  /** Ce qui est joint à la source proposée, par celle-ci ou par celle qu'elle cite. */
  files: ProposalFile[]
  /** Dossier d'énigme qu'elle complète, avec ce que l'indice dit de chaque hypothèse. Absent s'il a été supprimé. */
  dossier?: { id: number; question: string; personId?: number; weights: { text: string; side: Side }[] }
  /** Proposition en attente à laquelle une image peut se joindre. */
  attachTo?: number
  /** L'arbre a changé depuis : elle ne se valide plus telle quelle. */
  isStale: boolean
  /** Ce qui empêche de la valider telle quelle. */
  problem: string
  /** Faux si rien de ce qu'on peut y changer ne la rendrait valable. */
  isCorrectable: boolean
  /** Propositions en attente à valider avant elle, dans l'ordre. */
  needs: { id: number; title: string; revision: string }[]
  /** Propositions en attente qui s'appuient sur elle. */
  neededBy: number
  refusal: string
  isCorrected: boolean
  createdAt: number
  decidedAt: number | null
}
export interface ProposalSession {
  id: number
  from: ProposalOrigin
  /** Le proche est l'utilisateur qui lit. */
  isMine?: true
  /** Adresse du proche, pour le propriétaire seulement. Absente s'il n'a plus accès à l'application. */
  email?: string
  /** Vide pour un proche : il ne range pas ses propositions par séance. */
  title: string
  summary: string
  /** Connexion de Claude qui l'a ouverte. */
  linkName: string
  createdAt: number
  proposals: ProposalView[]
}
export interface ProposalList {
  sessions: ProposalSession[]
  /** Des propositions déjà tranchées plus anciennes ne sont pas montrées. */
  hasMore: boolean
}

/** Réponse à un proche qui vient de proposer. */
export interface SentProposal {
  tree: TreeSummary
  id: number
  title: string
}

/** Elle peut se valider telle quelle, avec celles dont elle dépend. */
export const isReady = ({ isStale, problem }: Pick<ProposalView, 'isStale' | 'problem'>): boolean => !isStale && problem === ''
/** Ce qui se valide. Ce dont une proposition dépend n'arrive qu'avec son numéro. */
export interface Decided {
  id: number
  revision: string
  proposal?: Proposal
}
/** Ce qui peut entrer d'un coup dans l'arbre parmi ces propositions, avec ce dont elles dépendent ailleurs. */
export function readyAmong(list: readonly ProposalView[]): Decided[] {
  const found = new Map<number, Decided>()
  for (const one of list.filter(isReady)) for (const each of [...one.needs, one]) found.set(each.id, each)
  return [...found.values()]
}
/** Une proposition et toutes celles qui s'appuient sur elle, de proche en proche. */
export const lineageOf = (list: readonly ProposalView[], id: number): ProposalView[] => list.filter((one) => one.id === id || one.needs.some((need) => need.id === id))

// Une par une.

/** Ordre où les lire : ce que chacune demande d'abord, puis tout de suite ce qui s'appuie dessus. Une source et ce qu'elle prouve se suivent. */
export function reviewOrder(list: readonly Pick<ProposalView, 'id' | 'needs'>[]): number[] {
  const waiting = new Set(list.map(({ id }) => id))
  const order: number[] = []
  const place = ({ id, needs }: Pick<ProposalView, 'id' | 'needs'>) => {
    if (!waiting.has(id) || needs.some((need) => waiting.has(need.id))) return
    waiting.delete(id)
    order.push(id)
    for (const one of list) if (one.needs.some((need) => need.id === id)) place(one)
  }
  for (const one of list) place(one)
  return [...order, ...waiting]
}
/** Celle à lire après `from`, sans celles qui partent. À la fin, retour à la première qui reste. */
export function nextToReview(order: readonly number[], from: number | undefined, leaving: ReadonlySet<number>): number | undefined {
  const at = from === undefined ? -1 : order.indexOf(from)
  return [...order.slice(at + 1), ...order.slice(0, at + 1)].find((id) => !leaving.has(id))
}

/** Fichiers joints à une proposition. */
export const imagesOf = (content: ProposalContent): readonly string[] => (content.kind === 'act' ? (content.images ?? []) : [])

// Ce dont une proposition dépend.

const refsIn = (relation: Relation | null) => (relation ? [relation.of, ...(relation.with ? [relation.with] : [])] : [])
/** Personnes que cite une proposition. */
export function peopleOf(content: ProposalContent): Ref[] {
  if (content.kind === 'act' || content.kind === 'clue') return []
  if (content.kind === 'hypothesis') return content.person ? [content.person] : []
  if (content.kind === 'person') return refsIn(content.relation)
  if (content.kind === 'link') return [content.person, ...refsIn(content.relation)]
  return [content.person, ...('spouse' in content && content.spouse ? [content.spouse] : []), ...('adopters' in content ? (content.adopters ?? []) : [])]
}
/** La même demande, où une personne en remplace une autre : leurs deux fiches viennent d'être réunies. Rend la même si elle n'en parle pas. */
export function replacePerson(proposal: Proposal, from: number, to: number): Proposal {
  const { content } = proposal
  if (!peopleOf(content).some((ref) => 'id' in ref && ref.id === from)) return proposal
  const move = <T extends Ref | null>(ref: T): T => (ref && 'id' in ref && ref.id === from ? { ...ref, id: to } : ref)
  const next = {
    ...content,
    ...('person' in content && content.kind !== 'person' && { person: move(content.person) }),
    ...('relation' in content && content.relation && { relation: { ...content.relation, of: move(content.relation.of), with: move(content.relation.with) } }),
    ...('spouse' in content && { spouse: move(content.spouse) }),
    ...('adopters' in content && content.adopters && { adopters: content.adopters.map(move) }),
  } as ProposalContent
  return { ...proposal, content: next }
}
/** Propositions à valider avant celle-ci. */
export const needsOf = ({ content, source }: Proposal): number[] =>
  [...new Set([...peopleOf(content), ...(content.kind === 'clue' ? content.weights.map(({ hypothesis }) => hypothesis) : []), ...(source ? [source] : [])].flatMap((ref) => ('proposal' in ref ? [ref.proposal] : [])))]

/** Une proposition et tout ce qu'elle demande, dans l'ordre où cela se valide. Une boucle est coupée. */
export function inOrder(ids: readonly number[], needs: (id: number) => readonly number[]): number[] {
  const done = new Set<number>()
  const seen = new Set<number>()
  const visit = (id: number) => {
    if (seen.has(id)) return
    seen.add(id)
    needs(id).forEach(visit)
    done.add(id)
  }
  ids.forEach(visit)
  return [...done]
}

// L'arbre, avec des propositions par-dessus.

export interface Layer {
  store: ActStore
  /** Fiches changées jusqu'ici. */
  drafts: ReadonlyMap<number, GedcomStructure | null>
  add: (records: readonly RecordDraft[]) => void
}
const cites = (structure: GedcomStructure, xref: string): boolean => structure.children.some((child) => child.pointer === xref || cites(child, xref))
const MEMBER_ROLES: Record<string, 'partner' | 'child'> = { HUSB: 'partner', WIFE: 'partner', CHIL: 'child' }

/** L'arbre tel qu'il serait avec ces fiches. Rien n'y est écrit. */
export function layerOver(base: ActStore): Layer {
  const drafts = new Map<number, GedcomStructure | null>()
  const ids = new Map<string, number>()
  const idOf = (xref: string) => {
    const id = ids.get(xref) ?? base.idOf(xref)
    return id === undefined || drafts.get(id) === null ? undefined : id
  }
  const members: ActStore['members'] = (familyId) => {
    if (!drafts.has(familyId)) return base.members(familyId)
    // Une famille modifiée note tous ses liens elle-même : core/edit/relatives.ts y veille.
    const found = new Map<string, { id: number; role: 'partner' | 'child' }>()
    for (const { tag, pointer } of drafts.get(familyId)?.children ?? []) {
      const [role, id] = [MEMBER_ROLES[tag], pointer === undefined ? undefined : idOf(pointer)]
      if (role && id !== undefined && !found.has(`${role}${id}`)) found.set(`${role}${id}`, { id, role })
    }
    return [...found.values()]
  }
  return {
    drafts,
    add(records) {
      for (const { recordId, after } of records) {
        drafts.set(recordId, after)
        if (after?.xref !== undefined && base.idOf(after.xref) === undefined) ids.set(after.xref, recordId)
      }
    },
    store: {
      ...base,
      read: (id) => (drafts.has(id) ? (drafts.get(id) ?? undefined) : base.read(id)),
      idOf,
      members,
      familiesOf(personId) {
        const known = base.familiesOf(personId)
        const drafted = [...drafts].filter(([, one]) => one?.tag === 'FAM').flatMap(([id]) => members(id).flatMap((member) => (member.id === personId ? [{ id, role: member.role }] : [])))
        return [...known.filter(({ id }) => !drafts.has(id)), ...drafted]
      },
      citing: (xref) => [...base.citing(xref).filter((id) => !drafts.has(id)), ...[...drafts].flatMap(([id, one]) => (one && cites(one, xref) ? [id] : []))],
      repositories: () => [...base.repositories(), ...[...drafts.values()].flatMap((one) => (one?.tag === 'REPO' && one.xref !== undefined && base.idOf(one.xref) === undefined ? [{ xref: one.xref, name: childOf(one, 'NAME')?.payload?.trim() ?? '' }] : []))],
    },
  }
}

// Préparation des fiches.

/** L'information visée n'est plus la même : la proposition est périmée. */
export class StaleError extends EditError {}

export interface Prepared {
  records: RecordDraft[]
  /** Personne ou acte ajouté, que d'autres propositions peuvent citer. */
  madeId: number | null
  /** Ce que l'arbre dit aujourd'hui de l'information en jeu. S'il change, la proposition est périmée. */
  print: string
  /** Dossier d'énigme tel qu'il serait ensuite, pour une hypothèse ou un indice. */
  dossier?: { id: number; next: CaseInput }
}
/** Numéro d'une fiche citée. undefined si elle n'est pas là. */
export type Resolve = (ref: Ref) => number | undefined

const recordOf = (store: ActStore, id: number, kind: 'INDI' | 'FAM' | 'SOUR'): GedcomStructure => {
  const found = store.read(id)
  if (found?.tag === kind) return found
  throw new EditError(kind === 'SOUR' ? 'La source citée n’est plus dans l’arbre.' : 'La personne concernée n’est plus dans l’arbre.')
}
const sexOf = (store: ActStore, id: number) => childOf(recordOf(store, id, 'INDI'), 'SEX')?.payload ?? ''
const isSameSex = (a: string, b: string) => a === b && (a === 'M' || a === 'F')
const familiesOf = (store: ActStore, id: number, role: 'partner' | 'child') => store.familiesOf(id).flatMap((family) => (family.role === role ? [family.id] : []))
const membersOf = (store: ActStore, id: number, role: 'partner' | 'child') => store.members(id).flatMap((member) => (member.role === role ? [member.id] : []))
const givenOf = (store: ActStore, id: number) => {
  const name = childOf(recordOf(store, id, 'INDI'), 'NAME')
  return name ? searchKey(readName(name).given.split(' ')[0] ?? '') : ''
}

function pedigreeIn(store: ActStore, childId: number, familyId: number): PedigreeChoice | undefined {
  const xref = recordOf(store, familyId, 'FAM').xref
  const link = recordOf(store, childId, 'INDI').children.find(({ tag, pointer }) => tag === 'FAMC' && pointer !== undefined && pointer === xref)
  return link ? pedigreeChoice(pedigreeOf(link)) : 'birth'
}

interface Plan {
  edit: RelativeEdit
  print: unknown[]
  /** Personne dont la fiche reçoit la source d'un simple lien. null : la personne ajoutée ou reliée. */
  proven: number | null
}

/** Donne un parent à un enfant : dans la famille où sa place est libre, sinon dans une nouvelle. */
function planParent(store: ActStore, childId: number, who: Who, sex: string, pedigree: PedigreeChoice): Plan {
  const families = familiesOf(store, childId, 'child')
  const parents = families.flatMap((id) => membersOf(store, id, 'partner'))
  const known = 'id' in who ? families.find((id) => membersOf(store, id, 'partner').includes(who.id)) : undefined
  const same = parents.filter((id) => (!('id' in who) || id !== who.id) && isSameSex(sexOf(store, id), sex)).length
  const base = { proven: childId, print: ['parent', same, known === undefined ? null : (pedigreeIn(store, childId, known) ?? 'other')] }
  if (known !== undefined) return { ...base, edit: { kind: 'pedigree', personId: childId, familyId: known, pedigree } }

  const alike = families.filter((id) => pedigreeIn(store, childId, id) === pedigree)
  const open = alike.find((id) => {
    const partners = membersOf(store, id, 'partner')
    return partners.length < 2 && !partners.some((one) => isSameSex(sexOf(store, one), sex))
  })
  if (open === undefined && pedigree === 'birth' && alike.length > 0) {
    throw new EditError('La place de ce parent est déjà prise dans l’arbre. Corrige la fiche en place, ou propose une filiation incertaine.')
  }
  return { ...base, edit: { kind: 'parent', of: childId, familyId: open ?? null, who, pedigree } }
}

/** Famille où ces personnes adoptent l'enfant. Le lien est créé s'il manque : dans l'union des deux adoptants, sinon à part. */
function planAdoption(base: ActStore, childId: number, adopters: readonly number[]): { records: RecordDraft[]; adoption: AdoptionInput } {
  const layer = layerOver(base)
  const { store } = layer
  const records = new Map<number, RecordDraft>()
  const run = (edit: RelativeEdit) => {
    const found = applyRelativeEdit(store, edit).records
    for (const one of found) records.set(one.recordId, { ...one, before: records.get(one.recordId)?.before ?? one.before })
    layer.add(found)
  }
  const partnersOf = (id: number) => membersOf(store, id, 'partner')
  const adoptive = () => familiesOf(store, childId, 'child').filter((id) => pedigreeIn(store, childId, id) === 'adopted')
  const shared = () => adoptive().find((id) => adopters.every((one) => partnersOf(id).includes(one)))
  if (adopters.includes(childId)) throw new EditError('Une personne ne peut pas s’adopter elle-même.')
  const parent = adopters.find((one) => !adoptive().some((id) => partnersOf(id).includes(one)) && familiesOf(store, childId, 'child').some((id) => partnersOf(id).includes(one)))
  if (parent !== undefined) throw new EditError('L’un des adoptants est déjà son parent dans l’arbre. Ne cite que celui qui adopte, ou corrige d’abord la filiation.')
  if (shared() === undefined) {
    const union = adopters.length < 2 ? undefined : familiesOf(store, adopters[0]!, 'partner').find((id) => partnersOf(id).includes(adopters[1]!))
    if (union !== undefined && adoptive().length === 0) run({ kind: 'child', of: adopters[0]!, familyId: union, who: { id: childId }, pedigree: 'adopted' })
    else for (const id of adopters) if (!adoptive().some((family) => partnersOf(family).includes(id))) run(planParent(store, childId, { id }, sexOf(store, id), 'adopted').edit)
  }
  const familyId = shared()
  const family = familyId === undefined ? undefined : recordOf(store, familyId, 'FAM')
  if (family?.xref === undefined) throw new EditError('Ces deux personnes n’adoptent pas ensemble dans l’arbre. Propose d’abord leur lien, ou une adoption pour chacune.')
  const side = family.children.find(({ tag, pointer }) => (tag === 'HUSB' || tag === 'WIFE') && pointer !== undefined && store.idOf(pointer) === adopters[0])?.tag
  return { records: [...records.values()], adoption: { family: family.xref, by: adopters.length > 1 ? 'BOTH' : side === 'WIFE' ? 'WIFE' : 'HUSB' } }
}

/** Union de ces deux personnes, ou la seule union de la première. */
function unionOf(store: ActStore, personId: number, spouseId: number | null): number {
  const unions = familiesOf(store, personId, 'partner')
  const found = spouseId === null ? unions : unions.filter((id) => membersOf(store, id, 'partner').includes(spouseId))
  if (found.length === 0) throw new EditError(spouseId === null ? 'Cette personne n’a pas d’union dans l’arbre. Propose d’abord son conjoint.' : 'Ces deux personnes n’ont pas d’union dans l’arbre. Propose d’abord leur lien.')
  if (found.length > 1 && spouseId === null) throw new EditError('Cette personne a plusieurs unions. Dis avec quel conjoint.')
  return found[0]!
}

function planRelation(store: ActStore, who: Who, sex: string, { kind, pedigree, marriage, isAlone }: Relation, of: number, other: number | null): Plan {
  recordOf(store, of, 'INDI')
  if ('id' in who && who.id === of) throw new EditError('Une personne ne peut pas être son propre proche.')
  const given = 'id' in who ? givenOf(store, who.id) : searchKey(who.person.given.split(' ')[0] ?? '')
  const namesakes = (ids: readonly number[]) => (given === '' ? 0 : ids.filter((id) => givenOf(store, id) === given).length)

  if (kind === 'parent') return planParent(store, of, who, sex, pedigree)
  if (kind === 'child') {
    if ('id' in who && familiesOf(store, who.id, 'child').length > 0) return planParent(store, who.id, { id: of }, sexOf(store, of), pedigree)
    const unions = familiesOf(store, of, 'partner')
    const alone = unions.find((id) => membersOf(store, id, 'partner').length < 2)
    if (other === null && !isAlone && unions.length > 1) throw new EditError('Cette personne a plusieurs unions. Dis qui est l’autre parent.')
    const familyId = isAlone ? (alone ?? null) : other === null ? (unions[0] ?? null) : unionOf(store, of, other)
    return { edit: { kind, of, familyId, who, pedigree }, print: ['child', familyId === null ? 0 : namesakes(membersOf(store, familyId, 'child'))], proven: null }
  }
  if (kind === 'sibling') {
    if ('id' in who && familiesOf(store, who.id, 'child').length > 0) throw new EditError('Cette personne a déjà une famille. Propose plutôt ses parents.')
    const families = familiesOf(store, of, 'child')
    const familyId = families.find((id) => pedigreeIn(store, of, id) === 'birth') ?? families[0] ?? null
    return { edit: { kind, of, familyId, who, pedigree }, print: ['child', familyId === null ? 0 : namesakes(membersOf(store, familyId, 'child').filter((id) => id !== of))], proven: null }
  }
  const partners = familiesOf(store, of, 'partner').flatMap((id) => membersOf(store, id, 'partner')).filter((id) => id !== of)
  if ('id' in who && partners.includes(who.id)) throw new EditError('Ces deux personnes sont déjà en couple dans l’arbre.')
  const shared = other === null ? null : familiesOf(store, of, 'partner').find((id) => membersOf(store, id, 'child').includes(other))
  if (shared === undefined) throw new EditError('La personne citée n’est pas l’enfant de celle dont tu proposes le conjoint.')
  if (shared !== null && membersOf(store, shared, 'partner').length > 1) throw new EditError('Cet enfant a déjà deux parents dans cette famille.')
  return { edit: { kind, of, familyId: shared, who, marriage }, print: ['partner', namesakes(partners)], proven: null }
}

const factOf = ({ tag, type, value, date, place, cause }: EventInput) => [tag, type, value, date, place, cause]
const factPrint = (event: EventInput) => JSON.stringify(factOf(event))
/** Un événement sans ce qui ne le décrit pas : le rang de ses notes. Les propositions en attente gardent cette empreinte : en changer la forme les périmerait. */
const eventPrint = (event: EventInput) => JSON.stringify([...factOf(event), event.notes.map(({ text }) => text)])
/** Le même événement, dont des notes ont pu être retirées depuis. */
const isTarget = (event: EventInput, target: EventInput) => factPrint(event) === factPrint(target) && event.notes.every(({ text }) => target.notes.some((note) => note.text === text))
const isSameFact = (a: EventInput, b: EventInput) => a.tag === b.tag && searchKey(a.type) === searchKey(b.type) && searchKey(a.value) === searchKey(b.value) && a.date === b.date

/** La note visée, dans la première de ces fiches qui la porte. Un événement corrigé depuis se reconnaît s'il est seul de sa sorte à la porter. */
function findNote(store: ActStore, hosts: readonly number[], { event, text, copy }: Extract<ProposalContent, { kind: 'remove-note' }>) {
  const found = hosts.flatMap((hostId) => {
    const record = store.read(hostId)!
    const holders = event === null ? [{ at: null, input: null, parent: record }]
      : readEditable(record).events.filter(({ input }) => input.tag === event.tag).map(({ at, input }) => ({ at, input, parent: record.children[at]! }))
    return holders.flatMap(({ parent, ...holder }) => {
      const notes = notesIn(parent, (xref) => store.read(store.idOf(xref) ?? -1)).filter((note) => note.text === text)
      const note = notes[copy] ?? notes.at(-1)
      return note ? [{ hostId, ...holder, note }] : []
    })
  })
  if (event === null) return found[0]
  return found.find(({ input }) => factPrint(input!) === factPrint(event)) ?? (found.length === 1 ? found[0] : undefined)
}

/** Cite l'acte, avec sa page et son niveau de confiance. */
const citeAct = (parent: GedcomStructure, xref: string, { page, quality }: Proposal): GedcomStructure => {
  const next = cite(parent, xref, quality)
  if (page === '') return next
  const at = next.children.findIndex((child) => child.tag === 'SOUR' && child.pointer === xref)
  return rebuild(next, new Map([[at, setText(next.children[at]!, 'PAGE', page)]]))
}

/**
 * Dossier à écrire pour une hypothèse ou un indice. `proposalId` devient son numéro dans le dossier, une fois validé. `current` :
 * le dossier, avec ce que les propositions précédentes y ajouteraient. Lève une EditError s'il ne le permet pas.
 */
export function prepareLead(proposal: Proposal, proposalId: number, current: CaseInput | undefined, resolve: Resolve): Prepared {
  const { content, source } = proposal
  if (!isLead(content)) throw new Error('Cette proposition ne vise pas un dossier')
  if (!current) throw new EditError('Ce dossier n’existe plus.')
  const idOf = (ref: Ref) => {
    const id = resolve(ref)
    if (id === undefined) throw new EditError('Elle s’appuie sur une proposition qui n’est pas dans l’arbre.')
    return id
  }
  const next = content.kind === 'hypothesis'
    ? addHypothesis(current, proposalId, { text: content.text, personId: content.person && idOf(content.person) })
    : addClue(current, proposalId, {
      text: content.text, reference: content.reference, link: content.link, actId: source && idOf(source),
      weights: content.weights.map(({ hypothesis, side }) => ({ hypothesisId: 'id' in hypothesis ? hypothesis.id : -hypothesis.proposal, side }))
        // Une hypothèse validée depuis peut être citée de deux façons.
        .filter(({ hypothesisId }, rank, all) => all.findIndex((one) => one.hypothesisId === hypothesisId) === rank),
    })
  return { records: [], madeId: null, print: '[]', dossier: { id: content.caseId, next } }
}

/** Fiches à écrire pour une proposition. Lève une EditError si l'arbre ne le permet pas. */
export function prepareProposal(store: ActStore, proposal: Proposal, resolve: Resolve): Prepared {
  const { content, source } = proposal
  const idOf = (ref: Ref) => {
    const id = resolve(ref)
    if (id === undefined) throw new EditError('Elle s’appuie sur une proposition qui n’est pas dans l’arbre.')
    return id
  }
  const drafts = new Map<number, RecordDraft>()
  const change = (id: number, edit: (record: GedcomStructure) => GedcomStructure) => {
    const known = drafts.get(id)
    const before = known ? known.before : (store.read(id) ?? null)
    drafts.set(id, { recordId: id, before, after: edit((known ? known.after : before)!) })
  }
  const done = (madeId: number | null, print: unknown): Prepared => {
    const records = [...drafts.values()].filter(({ before, after }) => before !== after)
    if (records.length === 0) throw new EditError('L’arbre dit déjà la même chose.')
    return { records, madeId, print: JSON.stringify(print) }
  }

  const sourceId = source ? idOf(source) : undefined
  const xref = sourceId === undefined ? undefined : recordOf(store, sourceId, 'SOUR').xref
  if (sourceId !== undefined && xref === undefined) throw new EditError('Cette source n’a pas d’identifiant : elle ne peut pas être citée.')
  const prove = (id: number, isProven: (child: GedcomStructure, at: number) => boolean) => {
    if (xref !== undefined) change(id, (record) => rebuild(record, new Map(record.children.flatMap((child, at) => (isProven(child, at) ? [[at, citeAct(child, xref, proposal)] as const] : [])))))
  }
  const proveRecord = (id: number) => {
    if (xref !== undefined) change(id, (record) => citeAct(record, xref, proposal))
  }

  switch (content.kind) {
    case 'person':
    case 'link': {
      const { relation } = content
      const who: Who = content.kind === 'person' ? { person: content.person } : { id: idOf(content.person) }
      if (relation === null) {
        const { records, personId } = applyRelativeEdit(store, { kind: 'person', who })
        for (const one of records) drafts.set(one.recordId, one)
        prove(personId!, ({ tag }) => tag === 'BIRT' || tag === 'DEAT')
        proveRecord(personId!)
        return done(personId, [])
      }
      const sex = 'person' in who ? who.person.sex : sexOf(store, who.id)
      const { edit, print, proven } = planRelation(store, who, sex, relation, idOf(relation.of), relation.with ? idOf(relation.with) : null)
      const { records, personId } = applyRelativeEdit(store, edit)
      for (const one of records) drafts.set(one.recordId, one)
      if (records.length > 0) {
        const couple = relation.kind === 'partner' ? ('familyId' in edit ? edit.familyId : null) ?? records.find(({ before, after }) => before === null && after?.tag === 'FAM')?.recordId : undefined
        const isMarried = couple !== undefined && !isBlank(relation.marriage)
        if (isMarried) {
          const rank = drafts.get(couple)!.after!.children.findLastIndex(({ tag }) => tag === 'MARR')
          prove(couple, (_, at) => at === rank)
        }
        if ('person' in who) {
          prove(personId!, ({ tag }) => tag === 'BIRT' || tag === 'DEAT')
          proveRecord(personId!)
        } else if (couple === undefined) proveRecord(proven ?? personId!)
        else if (!isMarried) proveRecord(couple)
      }
      return done('person' in who ? personId : null, print)
    }
    case 'event': {
      const { target, event, isUnion } = content
      const personId = idOf(content.person)
      recordOf(store, personId, 'INDI')
      const planned = content.adopters?.length ? planAdoption(store, personId, content.adopters.map(idOf)) : undefined
      for (const one of planned?.records ?? []) drafts.set(one.recordId, one)
      const recordId = isUnion ? unionOf(store, personId, content.spouse ? idOf(content.spouse) : null) : personId
      const events = readEditable(drafts.get(recordId)?.after ?? recordOf(store, recordId, isUnion ? 'FAM' : 'INDI')).events
      const found = target && (events.find(({ input }) => eventPrint(input) === eventPrint(target)) ?? events.find(({ input }) => isTarget(input, target)))
      if (target && !found) throw new StaleError('L’information à corriger a changé depuis, ou n’est plus dans l’arbre.')
      const alike = events.filter(({ input }) => input.tag === event.tag)
      const print = target ? [] : isSingleEvent(event.tag) ? alike.map(({ input }) => eventPrint(input)) : [alike.filter(({ input }) => isSameFact(input, event)).length]
      const at = found?.at ?? null
      // Le rang d'une note a pu changer dans la fiche, pas son texte. Celle qui a été retirée depuis ne revient pas.
      const left = [...(found?.input.notes ?? [])]
      const notes = event.notes.flatMap((note) => {
        const known = note.at === null ? undefined : target?.notes.find((one) => one.at === note.at)
        const rank = known ? left.findIndex(({ text }) => text === known.text) : -1
        if (rank >= 0) return [{ ...note, at: left.splice(rank, 1)[0]!.at }]
        return known?.text === note.text ? [] : [{ ...note, at: null }]
      })
      // Ce que la correction ne change pas reste comme la fiche le dit aujourd'hui.
      const isKept = !planned && target !== null && JSON.stringify(event.adoption) === JSON.stringify(target.adoption)
      const { adoption: asked, ...told } = event
      const adoption = planned?.adoption ?? (isKept ? undefined : asked)
      change(recordId, (record) => applyEdit(record, { kind: 'event', at, event: { ...told, notes, ...(adoption && { adoption }) } }))
      const rank = at ?? drafts.get(recordId)!.after!.children.findLastIndex(({ tag }) => tag === event.tag)
      prove(recordId, (_, one) => one === rank)
      return done(null, print)
    }
    case 'identity': {
      const personId = idOf(content.person)
      const { given, surname, nickname, sex } = content
      const { names, sex: oldSex } = readEditable(recordOf(store, personId, 'INDI'))
      const [main, ...others] = names
      const isRenamed = !main || main.given !== given || main.surname !== surname || main.nickname !== nickname
      change(personId, (record) => applyEdit(record, { kind: 'identity', sex, names: [{ ...(main ?? { at: null, type: '' }), given, surname, nickname }, ...others] }))
      if (isRenamed) {
        const rank = drafts.get(personId)!.after!.children.findIndex(({ tag }) => tag === 'NAME')
        prove(personId, (_, at) => at === rank)
      } else proveRecord(personId)
      return done(null, [main?.given, main?.surname, main?.nickname, oldSex])
    }
    case 'name': {
      const personId = idOf(content.person)
      const { given, surname, type } = content
      const { names, sex } = readEditable(recordOf(store, personId, 'INDI'))
      if (names.some((one) => one.given === given && one.surname === surname && (one.type === type || type === ''))) throw new EditError('Ce nom est déjà dans la fiche.')
      change(personId, (record) => applyEdit(record, { kind: 'identity', sex, names: [...names, { at: null, given, surname, nickname: '', type }] }))
      const rank = drafts.get(personId)!.after!.children.findLastIndex(({ tag }) => tag === 'NAME')
      prove(personId, (_, at) => at === rank)
      return done(null, [])
    }
    case 'note': {
      const personId = idOf(content.person)
      if (content.text.trim() === '') throw new EditError('Cette note est vide.')
      const known = readEditable(recordOf(store, personId, 'INDI')).notes
      change(personId, (record) => applyEdit(record, { kind: 'notes', notes: [...known, { at: null, text: content.text }] }))
      const rank = drafts.get(personId)!.after!.children.findLastIndex(({ tag }) => tag === 'NOTE')
      prove(personId, (_, at) => at === rank)
      return done(null, [])
    }
    case 'remove-note': {
      const personId = idOf(content.person)
      recordOf(store, personId, 'INDI')
      const spouseId = content.spouse && idOf(content.spouse)
      const hosts = content.isUnion ? familiesOf(store, personId, 'partner').filter((id) => spouseId === null || membersOf(store, id, 'partner').includes(spouseId)) : [personId]
      const found = findNote(store, hosts, content)
      if (!found) throw new StaleError('Cette note a changé depuis, ou n’est plus dans l’arbre.')
      const { hostId, at, note } = found
      const without = (parent: GedcomStructure) => rebuild(parent, new Map([[note.at, null]]))
      change(hostId, (record) => (at === null ? without(record) : rebuild(record, new Map([[at, without(record.children[at]!)]]))))
      // Une note partagée que plus rien ne cite ne se verrait plus nulle part, mais resterait dans l'export.
      const { shared } = note
      const sharedId = shared === undefined ? undefined : store.idOf(shared)
      if (shared !== undefined && sharedId !== undefined && !cites(drafts.get(hostId)!.after!, shared) && store.citing(shared).every((id) => id === hostId)) {
        drafts.set(sharedId, { recordId: sharedId, before: store.read(sharedId)!, after: null })
      }
      return done(null, [])
    }
    case 'act': {
      const print = content.act === null ? [] : actFieldsOf(store, content.act)
      const { records, actId } = applyActFields(store, content.act, content.fields, content.images)
      for (const one of records) drafts.set(one.recordId, one)
      return done(actId, print)
    }
    case 'hypothesis':
    case 'clue': throw new Error('Un dossier d’énigme se prépare avec prepareLead')
  }
}

// Mots.

const RELATION_WORDS: Record<RelationKind, Record<string, string>> = {
  parent: { M: 'père', F: 'mère', '': 'parent' }, child: { M: 'fils', F: 'fille', '': 'enfant' },
  sibling: { M: 'frère', F: 'sœur', '': 'frère ou sœur' }, partner: { M: 'conjoint', F: 'conjointe', '': 'conjoint' },
}
export const relationWord = (kind: RelationKind, sex: string) => RELATION_WORDS[kind][sex] ?? RELATION_WORDS[kind]['']!

/** « Pierre Témoin, père de Jean Témoin ». `personOf` donne le nom et le sexe de qui est cité. */
export function proposalTitle(content: ProposalContent, personOf: (ref: Ref) => { name: string; sex: string }): string {
  const linked = (name: string, sex: string, { kind, of }: Relation) => `${name}, ${relationWord(kind, sex)} ${ofPerson(personOf(of).name)}`
  switch (content.kind) {
    case 'person': {
      const { person, relation } = content
      return relation ? linked(displayName(person), person.sex, relation) : `${displayName(person)}, sans lien de famille`
    }
    case 'link': {
      const { name, sex } = personOf(content.person)
      return `Lien : ${linked(name, sex, content.relation)}`
    }
    case 'event': {
      const { event, person, spouse, target } = content
      const label = needsType(event.tag) && event.type ? event.type : eventLabel(event.tag)
      return `${label} ${ofPerson(personOf(person).name)}${spouse ? ` et ${ofPerson(personOf(spouse).name)}` : ''}${target ? ', à corriger' : ''}`
    }
    case 'identity': return `Nom ou sexe ${ofPerson(personOf(content.person).name)}, à corriger`
    case 'name': return `${nameTypeLabel(content.type || undefined)} ${ofPerson(personOf(content.person).name)} : ${displayName(content)}`
    case 'note': return `Note sur ${personOf(content.person).name}`
    case 'remove-note': {
      const { person, spouse, isUnion, event } = content
      const who = `${ofPerson(personOf(person).name)}${spouse ? ` et ${ofPerson(personOf(spouse).name)}` : ''}`
      if (!event) return isUnion ? `Note à retirer : union ${who}` : `Note sur ${personOf(person).name}, à retirer`
      const label = needsType(event.tag) && event.type ? event.type : eventLabel(event.tag)
      return `Note à retirer : ${label.charAt(0).toLowerCase()}${label.slice(1)} ${who}`
    }
    case 'act': return `Source${content.act === null ? '' : ' à compléter'} : ${content.fields.title}`
    case 'hypothesis': return `Hypothèse : ${brief(content.text) || personOf(content.person!).name}`
    case 'clue': return `Indice : ${brief(content.text)}`
  }
}
const BRIEF_MAX = 90
const brief = (text: string) => (text.length > BRIEF_MAX ? `${text.slice(0, BRIEF_MAX).replace(/\s+\S*$/, '')}…` : text).replaceAll('\n', ' ')
/** Ce qu'une proposition ajoute, pour nommer qui la cite avant qu'elle soit validée. */
export const proposedPerson = ({ content }: Proposal): { name: string; sex: string } =>
  (content.kind === 'person' ? { name: displayName(content.person), sex: content.person.sex } : { name: displayName(undefined), sex: '' })

// Lecture d'une proposition venue de Claude, d'un proche ou corrigée à l'écran.

function readRef(value: unknown): Ref | undefined {
  if (!isFields(value)) return undefined
  if (isRank(value.id) && value.proposal === undefined) return { id: value.id }
  return isRank(value.proposal) && value.id === undefined ? { proposal: value.proposal } : undefined
}
const readOptional = <T>(value: unknown, read: (one: unknown) => T | undefined): T | null | undefined => (value === null ? null : read(value))

function readRelation(value: unknown): Relation | undefined {
  if (!isFields(value)) return undefined
  const [kind, pedigree] = [RELATION_KINDS.find((one) => one === value.kind), PEDIGREE_CHOICES.find((one) => one === value.pedigree)]
  const [of, other, marriage] = [readRef(value.of), readOptional(value.with, readRef), readDatedPlace(value.marriage)]
  if (value.isAlone !== undefined && value.isAlone !== true) return undefined
  return kind && pedigree && of && other !== undefined && marriage ? { kind, of, with: other, pedigree, marriage, ...(value.isAlone && { isAlone: true as const }) } : undefined
}
function readEventInput(value: unknown): EventInput | undefined {
  const edit = readEdit({ kind: 'event', at: null, event: value })
  return edit?.kind === 'event' ? edit.event : undefined
}
const EVENT_TAGS = { person: new Set<string>(PERSON_EVENT_CHOICES), union: new Set<string>(FAMILY_EVENT_CHOICES) }

function readWeight(value: unknown): LeadWeight | undefined {
  if (!isFields(value) || !isSide(value.side) || !isFields(value.hypothesis)) return undefined
  // Le numéro d'une hypothèse venue de Claude est négatif.
  const { id, proposal } = value.hypothesis
  if (proposal === undefined && Number.isSafeInteger(id) && id !== 0) return { hypothesis: { id: id as number }, side: value.side }
  const hypothesis = id === undefined ? readRef(value.hypothesis) : undefined
  return hypothesis && { hypothesis, side: value.side }
}
function readLead({ kind, caseId, text: raw, ...value }: Fields): LeadContent | undefined {
  const text = readText(raw, CASE_TEXT_MAX)?.trim()
  if (!isRank(caseId) || text === undefined) return undefined
  if (kind === 'hypothesis') {
    const person = readOptional(value.person, readRef)
    return person === undefined || (person === null && text === '') ? undefined : { kind, caseId, text, person }
  }
  const [reference, link] = [readLine(value.reference), readLine(value.link)]
  if (text === '' || reference === undefined || link === undefined || (link !== '' && !isWebAddress(link)) || !Array.isArray(value.weights)) return undefined
  const weights = value.weights.map(readWeight)
  if (weights.includes(undefined) || new Set(weights.map((one) => JSON.stringify(one!.hypothesis))).size < weights.length) return undefined
  return { kind: 'clue', caseId, text, reference, link, weights: weights as LeadWeight[] }
}

function readContent(value: Fields): ProposalContent | undefined {
  const { kind } = value
  if (kind === 'hypothesis' || kind === 'clue') return readLead(value)
  if (kind === 'act') {
    const [act, fields] = [value.act, readActFields(value.fields)]
    return fields && (act === null || isRank(act)) ? { kind, act, fields } : undefined
  }
  if (kind === 'person') {
    const [person, relation] = [readNewPerson(value.person), readOptional(value.relation, readRelation)]
    return person && relation !== undefined ? { kind, person, relation } : undefined
  }
  const person = readRef(value.person)
  if (!person) return undefined
  if (kind === 'link') {
    const relation = readRelation(value.relation)
    return relation && { kind, person, relation }
  }
  if (kind === 'note') {
    const text = readText(value.text, REASON_MAX * 5)
    return text === undefined ? undefined : { kind, person, text: text.trim() }
  }
  if (kind === 'name') {
    const [given, surname, type] = [readLine(value.given), readLine(value.surname), readLine(value.type)]
    if (given === undefined || surname === undefined || type === undefined || (type !== '' && !(NAME_TYPES as readonly string[]).includes(type))) return undefined
    return { kind, person, given, surname, type }
  }
  if (kind === 'remove-note') {
    const { isUnion, copy } = value
    const [spouse, event, text] = [readOptional(value.spouse, readRef), readOptional(value.event, readEventInput), readText(value.text, TEXT_MAX)]
    // Ce qui n'est encore que proposé se corrige ou se retire autrement.
    if (!('id' in person) || typeof isUnion !== 'boolean' || !isRank(copy) || spouse === undefined || (spouse && !isUnion) || event === undefined || !text) return undefined
    return { kind, person, isUnion, spouse, event, text, copy }
  }
  if (kind === 'identity') {
    const [given, surname, nickname, sex] = [readLine(value.given), readLine(value.surname), readLine(value.nickname), readLine(value.sex)]
    return given === undefined || surname === undefined || nickname === undefined || sex === undefined ? undefined : { kind, person, given, surname, nickname, sex }
  }
  if (kind !== 'event' || typeof value.isUnion !== 'boolean') return undefined
  const { isUnion } = value
  const [spouse, target, event] = [readOptional(value.spouse, readRef), readOptional(value.target, readEventInput), readEventInput(value.event)]
  if (spouse === undefined || target === undefined || !event || (spouse && !isUnion)) return undefined
  if (target ? target.tag !== event.tag : !EVENT_TAGS[isUnion ? 'union' : 'person'].has(event.tag)) return undefined
  if (value.adopters === undefined) return { kind, person, isUnion, spouse, target, event }
  const adopters = Array.isArray(value.adopters) ? value.adopters.map(readRef) : []
  if (event.tag !== 'ADOP' || adopters.length < 1 || adopters.length > 2 || adopters.includes(undefined) || new Set(adopters.map((one) => JSON.stringify(one))).size < adopters.length) return undefined
  return { kind, person, isUnion, spouse, target, event, adopters: adopters as Ref[] }
}

/** undefined si elle n'a pas la bonne forme. */
export function readProposal(value: unknown): Proposal | undefined {
  if (!isFields(value) || !isFields(value.content)) return undefined
  const [content, source, page, quality, reason] = [readContent(value.content), readOptional(value.source, readRef), readLine(value.page), readLine(value.quality), readText(value.reason, REASON_MAX)?.trim()]
  if (!content || source === undefined || page === undefined || quality === undefined || reason === undefined) return undefined
  if (!(QUALITIES as readonly string[]).includes(quality) || ((content.kind === 'act' || content.kind === 'hypothesis' || content.kind === 'remove-note') && source !== null)) return undefined
  return { content, source, page, quality, reason }
}

/** La proposition corrigée à l'écran. Ce qu'elle vise, sa source et sa justification ne changent pas. undefined si la correction n'a pas la bonne forme. */
export function correctProposal(before: Proposal, value: unknown): Proposal | undefined {
  const next = readProposal(value)
  if (!next || next.content.kind !== before.content.kind) return undefined
  const { source, reason } = before
  return { ...next, source, reason, content: aimAs(before.content, next.content) }
}
function aimAs(before: ProposalContent, next: ProposalContent): ProposalContent {
  const relation = (from: Relation, to: Relation): Relation =>
    ({ kind: from.kind, of: from.of, with: from.with, ...(from.isAlone && { isAlone: true as const }), pedigree: to.pedigree, marriage: to.marriage })
  if (before.kind === 'act' && next.kind === 'act') return { ...next, act: before.act, ...(before.images && { images: before.images }) }
  if (before.kind === 'hypothesis' && next.kind === 'hypothesis') return { ...before, text: next.text }
  if (before.kind === 'clue' && next.kind === 'clue') return { ...next, caseId: before.caseId, weights: before.weights }
  if (before.kind === 'person' && next.kind === 'person') return { ...next, relation: before.relation && next.relation ? relation(before.relation, next.relation) : before.relation }
  if (before.kind === 'link' && next.kind === 'link') return { ...next, person: before.person, relation: relation(before.relation, next.relation) }
  if (before.kind === 'event' && next.kind === 'event') {
    return { ...before, event: { ...next.event, tag: before.event.tag } }
  }
  if (isLead(before) || isLead(next) || before.kind === 'remove-note' || before.kind === 'act' || next.kind === 'act' || before.kind === 'person' || next.kind === 'person') return before
  return { ...next, person: before.person } as ProposalContent
}

export const blankRelation = (kind: RelationKind, of: Ref): Relation => ({ kind, of, with: null, pedigree: 'birth', marriage: { date: '', place: '' } })
