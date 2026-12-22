import { formatDate } from './date-format.ts'
import { childOf, type GedcomStructure } from './gedcom/model.ts'
import { FAMILY_EVENTS, INDIVIDUAL_EVENTS, readName } from './gedcom/project.ts'
import { nameTypeLabel, sexLabel } from './labels.ts'
import { displayName } from './names.ts'
import { labelOf } from './person-details.ts'
import { cleanPlace } from './text.ts'

/** Ce qu'un changement a modifié, ligne par ligne. */
export interface ChangeLine {
  label: string
  /** Absent si l'information a été ajoutée. */
  before?: string
  /** Absent si elle a été retirée. */
  after?: string
}

/** Un changement de l'historique d'un arbre. */
export interface TreeChange {
  id: number
  at: number
  /** « me » : l'utilisateur qui lit. */
  author: 'me' | 'owner' | 'guest'
  /** Adresse de l'invité, pour le propriétaire seulement. */
  email?: string
  /** Fiches touchées, avec les personnes concernées : elle-même, ou les conjoints d'une union. */
  records: { recordId: number; personIds: number[]; lines: ChangeLine[] }[]
  /** Annulation d'un autre changement. */
  isUndo: boolean
  /** « undone » : annulé depuis. « replaced » : l'arbre a été réimporté depuis. */
  state: 'undoable' | 'covered' | 'undone' | 'replaced'
}
export interface TreeHistory {
  changes: TreeChange[]
  hasMore: boolean
}

const EVENTS = new Set([...INDIVIDUAL_EVENTS, ...FAMILY_EVENTS])
const textOf = (parent: GedcomStructure, tag: string) => childOf(parent, tag)?.payload?.trim() ?? ''

function dateText(structure: GedcomStructure): string {
  const date = childOf(structure, 'DATE')
  return date?.payload ? formatDate(date.payload) : date ? textOf(date, 'PHRASE') : ''
}

function summaryOf(structure: GedcomStructure): string {
  const { tag, payload = '' } = structure
  if (tag === 'NAME') {
    const [nickname, type] = [textOf(structure, 'NICK'), textOf(structure, 'TYPE')]
    return [displayName(readName(structure)), nickname && `dit « ${nickname} »`, type && nameTypeLabel(type).toLowerCase()].filter(Boolean).join(', ')
  }
  if (tag === 'SEX') return sexLabel(payload)
  if (!EVENTS.has(tag)) return payload.trim()
  const parts = [payload === 'Y' ? '' : payload.trim(), dateText(structure), cleanPlace(textOf(structure, 'PLAC')), textOf(structure, 'CAUS')]
  return parts.filter(Boolean).join(', ') || 'sans date ni lieu'
}

function nameOf(structure: GedcomStructure): string {
  if (structure.tag === 'NAME') return 'Nom'
  if (structure.tag === 'SEX') return 'Sexe'
  if (structure.tag === 'NOTE') return 'Note'
  return EVENTS.has(structure.tag) || structure.tag === 'NO' ? labelOf(structure) : 'Autre information'
}

/** Compare deux versions d'une fiche. Une ligne identique des deux côtés n'est pas citée. */
export const describeChange = (before: GedcomStructure | null, after: GedcomStructure | null): ChangeLine[] =>
  compare(before?.children ?? [], after?.children ?? [])

function compare(before: readonly GedcomStructure[], after: readonly GedcomStructure[], prefix = ''): ChangeLine[] {
  const same = new Map<string, number>()
  for (const one of before) {
    const key = JSON.stringify(one)
    same.set(key, (same.get(key) ?? 0) + 1)
  }
  const added = after.filter((one) => {
    const key = JSON.stringify(one)
    const count = same.get(key) ?? 0
    if (count > 0) same.set(key, count - 1)
    return count === 0
  })
  // Ce qui reste dans le compte n'a pas été retrouvé.
  const removed = before.toReversed().filter((one) => {
    const key = JSON.stringify(one)
    const count = same.get(key) ?? 0
    if (count > 0) same.set(key, count - 1)
    return count > 0
  }).reverse()

  const label = (one: GedcomStructure) => (prefix ? `${prefix}, ${nameOf(one).toLowerCase()}` : nameOf(one))
  const lines: ChangeLine[] = []
  for (const old of removed) {
    const index = added.findIndex(({ tag }) => tag === old.tag)
    const next = index < 0 ? undefined : added.splice(index, 1)[0]
    if (!next) {
      lines.push({ label: label(old), before: summaryOf(old) })
      continue
    }
    const [from, to] = [summaryOf(old), summaryOf(next)]
    const isRenamed = nameOf(old) !== nameOf(next)
    if (from !== to || isRenamed) lines.push({ label: label(next), before: isRenamed ? `${nameOf(old)} : ${from}` : from, after: to })
    const notes = (one: GedcomStructure) => one.children.filter(({ tag }) => tag === 'NOTE')
    lines.push(...(old.tag === 'NOTE' ? [] : compare(notes(old), notes(next), label(next))))
  }
  return [...lines, ...added.map((one) => ({ label: label(one), after: summaryOf(one) }))]
}
