import type { CopyCounts } from '../merge/copy-people.ts'
import { formatDate } from '../dates/date-format.ts'
import { pedigreeOf } from '../gedcom/family-links.ts'
import { readAct, type ActFields } from './acts.ts'
import { childOf, type GedcomStructure } from '../gedcom/model.ts'
import { FAMILY_EVENTS, INDIVIDUAL_EVENTS, readName } from '../gedcom/project.ts'
import { adoptersLabel, confidenceLabel, lifeLabel, nameTypeLabel, pedigreeLabel, roleLabel, sexLabel } from '../text/labels.ts'
import { readLife } from '../tree/life-signs.ts'
import { displayName } from '../text/names.ts'
import { printOf } from '../merge/merge-record.ts'
import { labelOf, noteText } from '../tree/person-details.ts'
import { readAdoption } from './adoption.ts'
import { PORTRAIT_TAG } from './photos.ts'
import { cleanPlace } from '../text/text.ts'

/** Ce qu'un changement a modifié, ligne par ligne. */
export interface ChangeLine {
  label: string
  /** Absent si l'information a été ajoutée. */
  before?: string
  /** Absent si elle a été retirée. */
  after?: string
}

export interface ChangedRecord {
  recordId: number
  personIds: number[]
  lines: ChangeLine[]
  /** Titre de l'acte, quand la fiche touchée est un acte et non une personne. */
  act?: string
  /** Fiche d'une personne ou d'un acte ajoutée ou supprimée par ce changement, ou réunie avec une autre. */
  fate?: 'added' | 'removed' | 'merged'
  /** Fiche qui l'a remplacée, quand elles ont été réunies. */
  into?: number
  /** Noms de ces personnes au moment du changement, pour celles qui ne sont plus dans l'arbre. */
  names: Record<number, string>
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
  records: ChangedRecord[]
  /** Copie depuis un autre arbre, ou son retrait. Ses fiches sont trop nombreuses pour être détaillées : `records` est vide. */
  copy?: { counts: CopyCounts; /** Nom de l'autre arbre, pour le propriétaire seulement. */ from?: string; isRemoved?: true }
  /** Annulation d'un autre changement. */
  isUndo: boolean
  /** Proposition de Claude, que cet auteur a validée. */
  isFromClaude?: true
  /** Proposition d'un proche, que cet auteur a validée. L'adresse est pour le propriétaire seulement. */
  proposedBy?: { isMine?: true; email?: string }
  /** « undone » : annulé depuis. « replaced » : un fichier a été importé depuis, il ne s'annule plus. « locked » : seul le propriétaire peut l'annuler. */
  state: 'undoable' | 'covered' | 'undone' | 'replaced' | 'locked'
}
export interface TreeHistory {
  changes: TreeChange[]
  hasMore: boolean
}

const EVENTS = new Set([...INDIVIDUAL_EVENTS, ...FAMILY_EVENTS])
/** Nom de la personne, titre de l'acte ou texte de la note partagée que vise un lien. undefined si elle n'est plus connue. */
type NameOf = (pointer: string) => string | undefined
/** Liens de famille. Côté personne, seule la nature de la filiation se lit : la famille cite déjà ses membres. */
const MEMBERS: Record<string, string> = { HUSB: 'Conjoint', WIFE: 'Conjoint', CHIL: 'Enfant' }
const textOf = (parent: GedcomStructure, tag: string) => childOf(parent, tag)?.payload?.trim() ?? ''

function dateText(structure: GedcomStructure): string {
  const date = childOf(structure, 'DATE')
  return date?.payload ? formatDate(date.payload) : date ? textOf(date, 'PHRASE') : ''
}

/** Une ligne d'une fiche, en français. */
export function summaryOf(structure: GedcomStructure, nameFor: NameOf): string {
  const { tag, payload = '', pointer } = structure
  if (tag in MEMBERS) return (pointer && nameFor(pointer)) ?? 'personne absente de l’arbre'
  if (tag === 'FAMC') return pedigreeLabel(pedigreeOf(structure)) ?? 'de naissance'
  if (tag === 'NAME') {
    const [nickname, type] = [textOf(structure, 'NICK'), childOf(structure, 'TYPE')]
    return [displayName(readName(structure)), nickname && `dit « ${nickname} »`, type?.payload && nameTypeLabel(type.payload.trim(), textOf(type, 'PHRASE')).toLowerCase()].filter(Boolean).join(', ')
  }
  if (tag === 'NOTE') return noteText(structure)
  if (tag === 'SNOTE') return (pointer && nameFor(pointer)) ?? 'note partagée'
  if (tag === 'SEX') return sexLabel(payload)
  if (tag === 'OBJE') return textOf(structure, 'TITL') ? `« ${textOf(structure, 'TITL')} »` : 'sans légende'
  if (tag === PORTRAIT_TAG) return 'image choisie'
  if (tag === 'SOUR') return [(pointer && nameFor(pointer)) ?? 'sans titre', textOf(structure, 'PAGE'), confidenceLabel(textOf(structure, 'QUAY'))?.toLowerCase()].filter(Boolean).join(', ')
  if (tag === 'ASSO') {
    const [role, life] = [childOf(structure, 'ROLE'), readLife(structure)]
    const name = (pointer && nameFor(pointer)) ?? (textOf(structure, 'PHRASE') || 'personne absente de l’arbre')
    return [name, roleLabel(role?.payload ?? 'OTHER', role && textOf(role, 'PHRASE')).toLowerCase(), life && lifeLabel(life)].filter(Boolean).join(', ')
  }
  if (!EVENTS.has(tag)) return payload.trim()
  const parts = [payload === 'Y' ? '' : payload.trim(), dateText(structure), cleanPlace(textOf(structure, 'PLAC')), textOf(structure, 'CAUS'), tag === 'ADOP' && adoptersLabel(readAdoption(structure).by)]
  return parts.filter(Boolean).join(', ') || 'sans date ni lieu'
}

/** « Naissance », « Nom », « Source »… */
export function nameOf(structure: GedcomStructure): string {
  if (structure.tag === 'NAME') return 'Nom'
  if (structure.tag === 'SEX') return 'Sexe'
  if (structure.tag === 'NOTE' || structure.tag === 'SNOTE') return 'Note'
  if (structure.tag === 'OBJE') return 'Photo'
  if (structure.tag === PORTRAIT_TAG) return 'Portrait'
  if (structure.tag === 'FAMC') return 'Filiation'
  if (structure.tag === 'SOUR') return 'Source'
  if (structure.tag === 'ASSO') return 'Personne citée'
  if (structure.tag in MEMBERS) return MEMBERS[structure.tag]!
  return EVENTS.has(structure.tag) || structure.tag === 'NO' ? labelOf(structure) : 'Autre information'
}

const ACT_FIELDS: Record<keyof ActFields, string> = {
  title: 'Titre', repository: 'Dépôt', callNumber: 'Cote', register: 'Registre', view: 'Vue', link: 'Lien', transcription: 'Transcription',
}
const EXCERPT = 120

/** Compare deux versions d'un acte. */
export function describeActChange(before: GedcomStructure | null, after: GedcomStructure | null, nameFor: NameOf = () => undefined): ChangeLine[] {
  const [old, next] = [before, after].map((one) => (one ? readAct(one, nameFor) : undefined))
  const images = (one: GedcomStructure | null) => {
    const count = one?.children.filter(({ tag }) => tag === 'OBJE').length ?? 0
    return count === 0 ? '' : count === 1 ? '1 image' : `${count} images`
  }
  const line = (label: string, from: string, to: string): ChangeLine[] => {
    if (from === to) return []
    const [was, is] = [from, to].map((text) => (text.length > EXCERPT ? `${text.slice(0, EXCERPT).trimEnd()}…` : text))
    // Deux longs textes peuvent ne différer qu'après l'extrait.
    if (was === is) return [{ label, before: 'ancien texte', after: 'nouveau texte' }]
    return [{ label, ...(was && { before: was }), ...(is && { after: is }) }]
  }
  return [
    ...(Object.keys(ACT_FIELDS) as (keyof ActFields)[]).flatMap((field) => line(ACT_FIELDS[field], old?.[field] ?? '', next?.[field] ?? '')),
    ...line('Images', images(before), images(after)),
  ]
}

/** Le nom principal est le premier de la fiche. S'il a seulement changé de place, aucune ligne ne le dirait. */
function mainNameChange(before: readonly GedcomStructure[], after: readonly GedcomStructure[]): ChangeLine[] {
  const [old, next] = [before, after].map((list) => list.filter(({ tag }) => tag === 'NAME').map((name) => displayName(readName(name)))) as [string[], string[]]
  const [was, is] = [old[0], next[0]]
  return was !== undefined && is !== undefined && was !== is && next.includes(was) ? [{ label: 'Nom principal', before: was, after: is }] : []
}

/** Compare deux versions d'une fiche. Une ligne identique des deux côtés n'est pas citée. */
export function describeChange(before: GedcomStructure | null, after: GedcomStructure | null, nameFor: NameOf = () => undefined): ChangeLine[] {
  const [old, next] = [before?.children ?? [], after?.children ?? []].map((list) => list.filter(({ tag }) => tag !== 'FAMS')) as [GedcomStructure[], GedcomStructure[]]
  // Un lien de filiation ajouté ou retiré se lit dans la famille. Seul un changement de nature se lit ici.
  const isKept = (list: readonly GedcomStructure[]) => (one: GedcomStructure) => one.tag !== 'FAMC' || list.some(({ tag, pointer }) => tag === 'FAMC' && pointer === one.pointer)
  return [...mainNameChange(old, next), ...compare(old.filter(isKept(next)), next.filter(isKept(old)), nameFor)]
}

/** Compare deux versions d'une même ligne. null si l'une des deux l'a retirée. */
export function describeLine(before: GedcomStructure | null, after: GedcomStructure | null, nameFor: NameOf = () => undefined): ChangeLine[] {
  return compare(before ? [before] : [], after ? [after] : [], nameFor)
}

/** Ce qui se lit à part de l'événement : ses notes, ses sources et les personnes qu'il cite. */
const partsOf = ({ tag, children }: GedcomStructure) => (EVENTS.has(tag) || tag === 'NAME' ? children.filter((child) => ['NOTE', 'SNOTE', 'SOUR', 'ASSO'].includes(child.tag)) : [])

function compare(before: readonly GedcomStructure[], after: readonly GedcomStructure[], nameFor: NameOf, prefix = ''): ChangeLine[] {
  const same = new Map<string, number>()
  for (const one of before) {
    const key = printOf(one)
    same.set(key, (same.get(key) ?? 0) + 1)
  }
  const added = after.filter((one) => {
    const key = printOf(one)
    const count = same.get(key) ?? 0
    if (count > 0) same.set(key, count - 1)
    return count === 0
  })
  // Ce qui reste dans le compte n'a pas été retrouvé.
  const removed = before.toReversed().filter((one) => {
    const key = printOf(one)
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
      lines.push({ label: label(old), before: summaryOf(old, nameFor) })
      continue
    }
    if (old.tag === PORTRAIT_TAG) {
      lines.push({ label: label(next), before: 'ancienne image', after: 'nouvelle image' })
      continue
    }
    const [from, to] = [summaryOf(old, nameFor), summaryOf(next, nameFor)]
    const isRenamed = nameOf(old) !== nameOf(next)
    if (from !== to || isRenamed) lines.push({ label: label(next), before: isRenamed ? `${nameOf(old)} : ${from}` : from, after: to })
    lines.push(...compare(partsOf(old), partsOf(next), nameFor, label(next)))
  }
  return [...lines, ...added.map((one) => ({ label: label(one), after: summaryOf(one, nameFor) }))]
}
