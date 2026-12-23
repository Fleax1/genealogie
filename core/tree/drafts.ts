import type { CompactEvent, CompactFamily, CompactPerson, TreeIndex } from './compact.ts'
import type { GedcomStructure } from '../gedcom/model.ts'
import { readRecord } from '../gedcom/project.ts'
import { lifespan, yearLabel } from '../dates/lifespan.ts'
import type { Ref } from '../proposals/proposals.ts'
import { BIRTH_TAGS, DEATH_TAGS, eventFrom, hasHappened } from './life-events.ts'

/**
 * Brouillons : ce que les propositions en attente ajouteraient à l'arbre, pour les arbres dessinés et les fiches.
 * Les statistiques, la recherche et les exports lisent toujours l'arbre officiel, sans eux.
 */

/** Une proposition en attente, et qui elle concerne. */
export interface DraftProposal {
  id: number
  title: string
  /** Personnes de l'arbre ou proposées qu'elle cite, celle qu'elle ajoute comprise. */
  personIds: number[]
  /** Personne qu'elle ajoute au dessin. */
  adds?: number
}

export interface DraftTree {
  /** Version de l'arbre sur laquelle elles se posent. */
  version: string
  /** Personnes proposées. Leur numéro est négatif, et reste le même tant que leur proposition attend. */
  people: CompactPerson[]
  /** Familles nouvelles, de numéro négatif, ou complétées : tous leurs membres sont donnés. */
  families: CompactFamily[]
  proposals: DraftProposal[]
}

/** Numéros gardés pour les fiches d'une même proposition. */
const DRAFT_IDS = 1000
/** Un numéro négatif ne rencontre jamais une vraie fiche, et ne change pas quand d'autres propositions sont tranchées. */
export const draftId = (proposalId: number, rank: number): number => -(proposalId * DRAFT_IDS + rank)
/** Une personne telle qu'une proposition la cite : dans l'arbre, ou ajoutée par une autre proposition. */
export const refOf = (id: number): Ref => (id < 0 ? { proposal: Math.floor(-id / DRAFT_IDS) } : { id })
/** Une personne proposée n'a pas de fiche à ouvrir. */
export const isDraftId = (id: number | undefined): boolean => id !== undefined && id < 0

const linkKey = (familyId: number, personId: number) => `${familyId} ${personId}`
/** Vrai si l'appartenance de cette personne à cette famille n'est qu'une proposition. */
export const isDraftLink = ({ draftLinks }: Pick<TreeIndex, 'draftLinks'>, familyId: number, personId: number): boolean => draftLinks?.has(linkKey(familyId, personId)) ?? false

function eventsIn(structure: GedcomStructure) {
  const events = readRecord(structure).events.map(({ tag, value, dateRaw: date, datePhrase: phrase, place, hasProof }) => ({ tag, value, date, phrase, place, hasProof })).filter(hasHappened)
  return {
    firstDate: (tag: string) => events.find((event) => event.tag === tag && event.date)?.date,
    /** Sans le lieu : son rang n'existe que dans l'arbre officiel. */
    find: (tags: readonly string[]): CompactEvent | undefined => eventFrom(events.map(({ tag, date, phrase, hasProof }) => ({ tag, ...(date && { date }), ...(!date && phrase && { phrase }), ...(hasProof && { hasProof }) })), tags),
  }
}

export function draftPerson(id: number, structure: GedcomStructure): CompactPerson {
  const { sex, names: [name] } = readRecord(structure)
  const events = eventsIn(structure)
  const [life, birth, death] = [lifespan(events.firstDate('BIRT'), events.firstDate('DEAT')), events.find(BIRTH_TAGS), events.find(DEATH_TAGS)]
  return { id, given: name?.given ?? '', surname: name?.surname ?? '', ...(sex && { sex }), ...(life && { life }), ...(birth && { birth }), ...(death && { death }) }
}

export function draftFamily(
  id: number, structure: GedcomStructure, members: readonly { id: number; role: 'partner' | 'child' }[], pedigreeOf: (childId: number) => string | undefined,
): CompactFamily {
  const events = eventsIn(structure)
  const [married, marriage] = [yearLabel(events.firstDate('MARR') ?? ''), events.find(['MARR'])]
  const of = (role: 'partner' | 'child') => members.flatMap((member) => (member.role === role ? [member.id] : []))
  const children = of('child')
  const pedigrees = Object.fromEntries(children.flatMap((child) => {
    const pedigree = pedigreeOf(child)
    return pedigree ? [[child, pedigree]] : []
  }))
  return { id, partners: of('partner'), children, ...(Object.keys(pedigrees).length > 0 && { pedigrees }), ...(married && { married }), ...(marriage && { marriage }) }
}

/** L'arbre avec ses brouillons par-dessus, pour le dessiner. L'arbre donné ne change pas. `people` reste la liste officielle. */
export function withDrafts<T extends TreeIndex>(tree: T, { people, families }: DraftTree): T {
  const personOf = new Map(tree.personOf)
  for (const person of people) personOf.set(person.id, person)
  const [parentFamilies, unions] = [new Map(tree.parentFamilies), new Map(tree.unions)]
  const draftLinks = new Set<string>()
  const put = (map: Map<number, readonly CompactFamily[]>, id: number, family: CompactFamily, isKnown: boolean) => {
    const list = map.get(id) ?? []
    map.set(id, isKnown ? list.map((one) => (one.id === family.id ? family : one)) : [...list, family])
    if (!isKnown) draftLinks.add(linkKey(family.id, id))
  }
  for (const drafted of families) {
    const [partners, children] = [drafted.partners, drafted.children].map((ids) => [...new Set(ids)].filter((id) => personOf.has(id))) as [number[], number[]]
    const known = [...partners.flatMap((id) => tree.unions.get(id) ?? []), ...children.flatMap((id) => tree.parentFamilies.get(id) ?? [])].find(({ id }) => id === drafted.id)
    // Ce que l'arbre dit déjà d'une famille reste affiché : une correction proposée se lit dans la proposition.
    const pedigrees = { ...Object.fromEntries(Object.entries(drafted.pedigrees ?? {}).filter(([id]) => personOf.has(Number(id)) && !known?.children.includes(Number(id)))), ...known?.pedigrees }
    const family: CompactFamily = { ...(known ?? drafted), partners, children }
    if (Object.keys(pedigrees).length > 0) family.pedigrees = pedigrees
    else delete family.pedigrees
    for (const id of partners) put(unions, id, family, known?.partners.includes(id) ?? false)
    for (const id of children) put(parentFamilies, id, family, known?.children.includes(id) ?? false)
  }
  return { ...tree, personOf, parentFamilies, unions, draftLinks }
}

/** Tout ce qui attend une décision sur cette personne. */
export const proposalsAbout = ({ proposals }: DraftTree, personId: number): DraftProposal[] => proposals.filter(({ personIds }) => personIds.includes(personId))
/** Ce que le dessin ne montre pas de lui-même : un événement, un nom, une note, un lien, ou une personne qui n'a pas pu s'y placer. */
export const waitingOn = (draft: DraftTree, personId: number): DraftProposal[] => proposalsAbout(draft, personId).filter(({ adds }) => adds === undefined)
