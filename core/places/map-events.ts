import type { CompactEvent, TreeIndex } from '../tree/compact.ts'
import { jobsOf } from '../tree/compact.ts'
import { jdnToGregorian } from '../dates/calendars.ts'
import { parseDate } from '../dates/dates.ts'
import type { Located, Position } from './gazetteer.ts'
import { isApproximate } from './gazetteer.ts'

/** Événements situés d'un arbre, pour la carte. Une personne masquée n'a pas d'événement : le serveur ne les envoie pas, et ce calcul les écarte. */

export const MAP_KINDS = ['birth', 'marriage', 'death', 'job', 'other'] as const
export type MapKind = (typeof MAP_KINDS)[number]

export interface MapEvent {
  kind: MapKind
  /** Événement du fichier : un baptême tient parfois lieu de naissance. */
  tag: string
  /** Rang du lieu. */
  place: number
  /** La personne, ou les conjoints d'un mariage. */
  ids: readonly number[]
  /** Métier exercé. */
  text?: string
  date?: string
  phrase?: string
  /** Jours possibles. Absents si la date manque ou n'a qu'une borne : « après 1820 » ne dit pas quand. */
  span?: Span | undefined
}
export type Span = readonly [first: number, last: number]

const TAGS = { birth: 'BIRT', marriage: 'MARR', death: 'DEAT' } as const

/** Jours possibles d'une date. « Depuis 1820 » : c'était vrai en 1820. */
function spanOf(date: string | undefined): Span | undefined {
  const parsed = date ? parseDate(date) : null
  if (!parsed) return undefined
  const { kind, min, max } = parsed
  if (min !== null && max !== null) return [min, max]
  if (kind === 'from' && min !== null) return [min, min]
  if (kind === 'to' && max !== null) return [max, max]
  return undefined
}

/** Tous les événements qui ont un lieu, dans l'ordre du fichier. `isKept` est le filtre « Ancêtres directs ». */
export function mapEvents(tree: TreeIndex, isKept: (id: number) => boolean = () => true): MapEvent[] {
  const spans = new Map<string, Span | undefined>()
  const read = (date: string | undefined) => {
    if (!date) return undefined
    if (!spans.has(date)) spans.set(date, spanOf(date))
    return spans.get(date)
  }
  const isShown = (id: number) => isKept(id) && tree.personOf.get(id)?.isHidden !== true && tree.personOf.has(id)
  const events: MapEvent[] = []
  const add = (kind: 'birth' | 'marriage' | 'death', ids: readonly number[], event: CompactEvent | undefined) => {
    if (event?.place === undefined || ids.length === 0) return
    const { tag = TAGS[kind], place, date, phrase } = event
    events.push({ kind, tag, place, ids, ...(date && { date }), ...(phrase && { phrase }), span: read(date) })
  }
  const seen = new Set<number>()
  for (const person of tree.people) {
    const { id, birth, death, signs = [] } = person
    if (!isShown(id)) continue
    add('birth', [id], birth)
    for (const { id: familyId, partners, marriage } of tree.unions.get(id) ?? []) {
      if (seen.has(familyId)) continue
      seen.add(familyId)
      add('marriage', [...new Set(partners)].filter(isShown), marriage)
    }
    for (const { text, date, place } of jobsOf(person)) {
      if (place !== undefined) events.push({ kind: 'job', tag: 'OCCU', place, ids: [id], text, ...(date && { date }), span: read(date) })
    }
    for (const { tag, date, place, of } of signs) {
      if (place !== undefined && of === undefined) events.push({ kind: 'other', tag, place, ids: [id], date, span: read(date) })
    }
    add('death', [id], death)
  }
  return events
}

const yearOf = (day: number) => jdnToGregorian(Math.floor(day)).year

/** Première et dernière année citées. undefined si rien n'est daté. */
export function yearsOf(events: readonly MapEvent[]): [first: number, last: number] | undefined {
  let [first, last] = [Infinity, -Infinity]
  for (const { span } of events) {
    if (!span) continue
    first = Math.min(first, span[0])
    last = Math.max(last, span[1])
  }
  return first > last ? undefined : [yearOf(first), yearOf(last)]
}

export interface MapFilter {
  kinds: readonly MapKind[]
  /** Années, bornes comprises. Absent : toute la durée, événements sans date compris. */
  years?: readonly [first: number, last: number] | undefined
}

/** Événements montrés. Avec une période, ceux qui n'ont pas de date utilisable sont comptés à part. */
export function filterEvents(events: readonly MapEvent[], { kinds, years }: MapFilter): { shown: MapEvent[]; undated: number } {
  const ofKind = events.filter(({ kind }) => kinds.includes(kind))
  if (!years) return { shown: ofKind, undated: 0 }
  const [first, last] = years
  return {
    shown: ofKind.filter(({ span }) => span && yearOf(span[0]) <= last && yearOf(span[1]) >= first),
    undated: ofKind.filter(({ span }) => !span).length,
  }
}

/** Point de la carte : un ou plusieurs textes du fichier au même endroit. */
export interface Spot {
  key: string
  at: Position
  name: string
  places: readonly number[]
  events: readonly MapEvent[]
  isApproximate: boolean
}
export const spotKey = ({ at: [latitude, longitude] }: Pick<Located, 'at'>) => `${latitude.toFixed(4)}_${longitude.toFixed(4)}`

/** Réunit les événements par endroit, du plus au moins cité. Ceux dont le lieu n'est pas placé restent à part. */
export function spotsOf(events: readonly MapEvent[], placeOf: (place: number) => Located | undefined): { spots: Spot[]; unplaced: MapEvent[] } {
  const spots = new Map<string, { located: Located; places: Set<number>; events: MapEvent[] }>()
  const unplaced: MapEvent[] = []
  for (const event of events) {
    const located = placeOf(event.place)
    if (!located) {
      unplaced.push(event)
      continue
    }
    // Un centre de région et une commune au même endroit restent deux points.
    const key = `${spotKey(located)}${isApproximate(located) ? '~' : ''}`
    let spot = spots.get(key)
    if (!spot) spots.set(key, (spot = { located, places: new Set(), events: [] }))
    spot.places.add(event.place)
    spot.events.push(event)
  }
  return {
    spots: [...spots].map(([key, { located, places, events }]) => ({ key, at: located.at, name: located.name, places: [...places], events, isApproximate: isApproximate(located) }))
      .sort((a, b) => b.events.length - a.events.length || a.name.localeCompare(b.name, 'fr')),
    unplaced,
  }
}

/** Du plus ancien au plus récent. Un événement sans date utilisable vient à la fin. */
export const byDate = (a: MapEvent, b: MapEvent): number => {
  const [one, other] = [a.span, b.span].map((span) => (span ? span[0] + span[1] : Infinity))
  return one === other ? 0 : one! - other!
}

export interface PathStep extends MapEvent {
  /** Naissance d'un enfant : la personne y était, ou tout près. */
  childId?: number
}

/** Vie d'une personne, étape par étape : ses événements et la naissance de ses enfants. */
export function lifePath(tree: TreeIndex, id: number): PathStep[] {
  const unions = tree.unions.get(id) ?? []
  const children = new Set(unions.flatMap((family) => family.children))
  const near = new Set([id, ...children, ...unions.flatMap(({ partners }) => partners)])
  const steps = mapEvents(tree, (one) => near.has(one)).flatMap((event): PathStep[] => {
    if (event.ids.includes(id)) return [event]
    const [childId] = event.ids
    return event.kind === 'birth' && childId !== undefined && children.has(childId) ? [{ ...event, childId }] : []
  })
  const isOwn = (step: PathStep, kind: MapKind) => step.kind === kind && step.childId === undefined
  // Une naissance ouvre toujours le parcours et un décès le ferme, même sans date.
  const rank = (step: PathStep) => (isOwn(step, 'birth') ? 0 : isOwn(step, 'death') ? 3 : step.span ? 1 : 2)
  return steps.sort((a, b) => rank(a) - rank(b) || byDate(a, b))
}
