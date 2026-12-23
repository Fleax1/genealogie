import { relativesOf, type TreeIndex } from '../tree/compact.ts'
import { VOID_POINTER, childOf, type GedcomStructure } from '../gedcom/model.ts'
import { FAMILY_EVENTS, INDIVIDUAL_EVENTS } from '../gedcom/project.ts'
import { roleLabel } from '../text/labels.ts'
import { displayName, UNNAMED } from '../text/names.ts'
import { actsFor, type ActSource, type NextAct } from './research.ts'
import { searchKey } from '../text/text.ts'

/**
 * Contourner un blocage : qui revient dans les actes d'une famille, et quels proches ont encore un acte à trouver. Un témoin
 * présent à plusieurs actes est souvent un parent. C'est une piste, jamais un fait.
 */

/** Une personne citée par un acte. */
export interface CitedPerson {
  /** Personne ou famille dont c'est l'acte. */
  hostId: number
  /** Rang de l'événement dans sa fiche. null : lien noté sur la fiche, hors d'un acte. */
  at: number | null
  tag: string
  /** Texte GEDCOM. */
  date?: string
  place?: string
  /** « Marraine » */
  role: string
  /** Absent si elle n'a pas de fiche : seul son nom est écrit. */
  personId?: number
  name?: string
}

/** Un prêtre ou un officier signe tous les actes de sa commune, et un parent cité est déjà connu : ils n'apprennent rien. */
const TELLING_ROLES = new Set(['WITN', 'GODP', 'FRIEND', 'NGHBR', 'OTHER', 'MULTIPLE'])

export function citationsIn(record: GedcomStructure, hostId: number, idOf: (xref: string) => number | undefined): CitedPerson[] {
  const events = record.tag === 'FAM' ? FAMILY_EVENTS : INDIVIDUAL_EVENTS
  const read = (parent: GedcomStructure, about: Pick<CitedPerson, 'at' | 'tag' | 'date' | 'place'>): CitedPerson[] => parent.children.flatMap((child) => {
    if (child.tag !== 'ASSO') return []
    const role = childOf(child, 'ROLE')
    if (!TELLING_ROLES.has(role?.payload ?? 'OTHER')) return []
    const personId = child.pointer === undefined || child.pointer === VOID_POINTER ? undefined : idOf(child.pointer)
    const name = childOf(child, 'PHRASE')?.payload?.trim()
    if (personId === hostId || (personId === undefined && !name)) return []
    return [{ hostId, ...about, role: roleLabel(role?.payload ?? 'OTHER', role && childOf(role, 'PHRASE')?.payload), ...(personId === undefined ? { name: name! } : { personId }) }]
  })
  return [
    ...read(record, { at: null, tag: '' }),
    ...record.children.flatMap((event, at) => {
      if (!events.has(event.tag)) return []
      const [date, place] = [childOf(event, 'DATE')?.payload, childOf(event, 'PLAC')?.payload]
      return read(event, { at, tag: event.tag, ...(date && { date }), ...(place && { place }) })
    }),
  ]
}

export interface Recurring {
  personId?: number
  name?: string
  /** Actes de la personne de l'énigme et de ses proches. */
  near: CitedPerson[]
  /** Nombre d'autres actes de l'arbre. */
  elsewhere: number
  /** Même nom de famille qu'une personne de l'énigme. */
  isNamesake: boolean
  /** Parent, conjoint, enfant, frère ou sœur déjà connu. */
  isKin: boolean
}

/** Un acte d'ici, et au moins un autre, ici ou ailleurs dans l'arbre. */
const MIN_ACTS = 2

/** Sans `about`, dans tout l'arbre : chaque acte compte comme proche. */
export function recurringPeople(tree: TreeIndex, citations: readonly CitedPerson[], about?: readonly number[]): Recurring[] {
  const kin = new Set<number>()
  const hosts = new Set(about)
  for (const id of about ?? []) {
    const { parents, unions, siblings, halfSiblings } = relativesOf(tree, id)
    for (const one of [...parents.flatMap(({ people }) => people), ...unions.flatMap(({ partners, children }) => [...partners, ...children]), ...siblings, ...halfSiblings]) kin.add(one.id)
    for (const { familyId } of [...parents, ...unions]) hosts.add(familyId)
  }
  for (const id of kin) hosts.add(id)
  const surnames = new Set(about?.map((id) => searchKey(tree.personOf.get(id)?.surname ?? '')).filter(Boolean))

  // Un nom écrit en toutes lettres rejoint la fiche du même nom, si une seule la porte.
  const written = new Set(citations.flatMap(({ name }) => (name === undefined ? [] : [searchKey(name)])))
  const bearers = new Map<string, number[]>()
  if (written.size > 0) {
    for (const person of tree.people) {
      const key = searchKey(displayName(person))
      if (written.has(key)) bearers.set(key, [...(bearers.get(key) ?? []), person.id])
    }
  }
  const personFor = ({ personId, name }: CitedPerson) => {
    if (personId !== undefined) return personId
    const found = bearers.get(searchKey(name!))
    return found?.length === 1 ? found[0] : undefined
  }

  const groups = new Map<string, { found: Recurring; acts: Set<string>; others: Set<string> }>()
  for (const one of citations) {
    const personId = personFor(one)
    if (personId !== undefined && (about?.includes(personId) || personId === one.hostId || !tree.personOf.has(personId) || tree.personOf.get(personId)!.isHidden)) continue
    const key = personId === undefined ? searchKey(one.name!) : String(personId)
    let group = groups.get(key)
    if (!group) {
      const surname = personId === undefined ? undefined : searchKey(tree.personOf.get(personId)!.surname)
      const isNamesake = surname === undefined ? [...surnames].some((known) => key.endsWith(` ${known}`)) : surnames.has(surname)
      group = {
        found: { ...(personId === undefined ? { name: one.name! } : { personId }), near: [], elsewhere: 0, isNamesake, isKin: personId !== undefined && kin.has(personId) },
        acts: new Set(), others: new Set(),
      }
      groups.set(key, group)
    }
    const act = `${one.hostId}.${one.at}`
    if (about && !hosts.has(one.hostId)) group.others.add(act)
    else if (!group.acts.has(act)) {
      group.acts.add(act)
      group.found.near.push(one)
    }
  }
  return [...groups.values()].filter(({ acts, others }) => acts.size > 0 && acts.size + others.size >= MIN_ACTS)
    .map(({ found, others }) => ({ ...found, elsewhere: others.size }))
    .sort((a, b) => b.near.length - a.near.length || Number(b.isNamesake) - Number(a.isNamesake) || b.elsewhere - a.elsewhere)
}

export type CollateralRelation = 'sibling' | 'half' | 'child' | 'partner'
export interface Collateral {
  id: number
  relation: CollateralRelation
  /** Actes à trouver, le plus facile d'abord. */
  acts: NextAct[]
}

/** Proches dont un acte manque encore. Les frères et sœurs d'abord : leurs actes nomment les mêmes parents. */
export function collaterals(source: ActSource, about: readonly number[]): Collateral[] {
  const { tree, statusesOf } = source
  const found = new Map<number, CollateralRelation>()
  const all = about.map((id) => relativesOf(tree, id))
  const add = (relation: CollateralRelation, ids: readonly { id: number }[]) => {
    for (const { id } of ids) if (!about.includes(id) && !found.has(id)) found.set(id, relation)
  }
  for (const { siblings } of all) add('sibling', siblings)
  for (const { halfSiblings } of all) add('half', halfSiblings)
  for (const { unions } of all) add('child', unions.flatMap(({ children }) => children))
  for (const { unions } of all) add('partner', unions.flatMap(({ partners }) => partners))
  return [...found].flatMap(([id, relation]) => {
    const person = tree.personOf.get(id)!
    if (person.isHidden || displayName(person) === UNNAMED) return []
    const statuses = statusesOf(id)
    const acts = statuses.isYoung ? [] : actsFor(source, id, statuses).acts
    return acts.length > 0 ? [{ id, relation, acts }] : []
  })
}
