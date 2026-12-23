import { isWebAddress } from '../edit/acts.ts'
import { MONTHS } from '../dates/date-format.ts'
import { isFields, isRank, readLine, readText } from '../edit/edit.ts'
import { PERIOD_FIELDS, type PeriodField } from '../tree/periods.ts'
import { readPlace } from '../statistics/place-statistics.ts'
import { searchKey } from '../text/text.ts'

/**
 * Journal de recherche : les registres déjà lus, même quand rien n'y a été trouvé. Il est privé, réservé au propriétaire.
 * Seule règle qui dit si un acte est encore à chercher dans une commune : core/research/research.ts s'en sert.
 */

export const READING_KINDS = [...PERIOD_FIELDS, 'other'] as const
export type ReadingKind = (typeof READING_KINDS)[number]
export const READING_KIND_LABELS: Record<ReadingKind, string> = { birth: 'Naissances, baptêmes', marriage: 'Mariages', death: 'Décès, sépultures', other: 'Autre' }

export const READING_RESULTS = ['nothing', 'found', 'partial', 'unavailable'] as const
export type ReadingResult = (typeof READING_RESULTS)[number]
export const READING_RESULT_LABELS: Record<ReadingResult, string> = { nothing: 'Rien trouvé', found: 'Trouvé', partial: 'À finir', unavailable: 'Absent ou illisible' }

export interface ReadingInput {
  kinds: ReadingKind[]
  place: string
  /** Années du registre, bornes comprises. Les deux ou aucune. */
  from: number | null
  to: number | null
  repository: string
  callNumber: string
  register: string
  /** Vues parcourues. */
  views: string
  link: string
  result: ReadingResult
  note: string
  /** Personnes cherchées. Vide : tout l'arbre. Une personne supprimée y reste, pour que sa remise en place retrouve tout. */
  personIds: number[]
  /** Jour de la lecture, « 2026-12-23 ». */
  readOn: string
}
export interface Reading extends ReadingInput {
  id: number
}
export interface Journal {
  /** La lecture la plus récente d'abord. */
  readings: Reading[]
  /** Moment où chaque acte a été saisi dans l'appli. Ceux d'un fichier importé n'ont pas de date de découverte. */
  foundAt: number[]
}

export const NOTE_MAX = 10_000
export const MAX_PEOPLE = 50
const [FIRST_YEAR, LAST_YEAR] = [1000, 2100]
const isYear = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= FIRST_YEAR && Number(value) <= LAST_YEAR

export const blankReading = (readOn: string): ReadingInput => ({
  kinds: [], place: '', from: null, to: null, repository: '', callNumber: '', register: '', views: '', link: '', result: 'nothing', note: '', personIds: [], readOn,
})

/** undefined si la demande n'a pas la bonne forme. `readingProblem` dit ensuite si elle est complète. */
export function readReading(value: unknown): ReadingInput | undefined {
  if (!isFields(value)) return undefined
  const reading = blankReading('')
  for (const key of ['place', 'repository', 'callNumber', 'register', 'views', 'link'] as const) {
    const text = readLine(value[key])
    if (text === undefined) return undefined
    reading[key] = text
  }
  const { kinds, from, to, result, personIds, readOn } = value
  const note = readText(value.note, NOTE_MAX)?.trim()
  if (note === undefined || !READING_RESULTS.includes(result as ReadingResult)) return undefined
  if (!Array.isArray(kinds) || !kinds.every((kind) => READING_KINDS.includes(kind as ReadingKind))) return undefined
  if (!Array.isArray(personIds) || personIds.length > MAX_PEOPLE || !personIds.every(isRank)) return undefined
  if (![from, to].every((year) => year === null || isYear(year))) return undefined
  if (typeof readOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(readOn) || new Date(`${readOn}T00:00:00Z`).toJSON()?.slice(0, 10) !== readOn) return undefined
  // Une seule année donnée : le registre ne couvre qu'elle.
  const years = { from: (from ?? to) as number | null, to: (to ?? from) as number | null }
  return { ...reading, ...years, note, readOn, result: result as ReadingResult, kinds: READING_KINDS.filter((kind) => kinds.includes(kind)), personIds: [...new Set(personIds)] }
}

/** Ce qui manque pour enregistrer, prêt à afficher. */
export function readingProblem({ kinds, place, repository, callNumber, register, link, from, to }: ReadingInput): string | undefined {
  if (kinds.length === 0) return 'Choisis ce que contient ce registre.'
  if ([place, repository, callNumber, register].every((text) => text.trim() === '')) return 'Dis quel registre tu as lu : sa commune, son dépôt, sa cote ou son titre.'
  if ([from, to].some((year) => year !== null && !isYear(year))) return 'Écris les années avec quatre chiffres.'
  if (from !== null && to !== null && from > to) return 'La première année du registre vient après la dernière.'
  if (link.trim() !== '' && !isWebAddress(link.trim())) return 'Le lien doit commencer par https:// ou http://.'
  return undefined
}

// Années

/** Bornes comprises. Une borne absente : sans limite connue de ce côté. */
export interface Years { from?: number | undefined; to?: number | undefined }

const overlaps = (a: Years, b: Years) => (a.from ?? -Infinity) <= (b.to ?? Infinity) && (b.from ?? -Infinity) <= (a.to ?? Infinity)

/** Ce qui reste d'une période une fois ces années lues. */
function without(years: Years, read: readonly Years[]): Years[] {
  return read.reduce<Years[]>((rest, { from = -Infinity, to = Infinity }) => rest.flatMap((one) => {
    if (!overlaps(one, { from, to })) return [one]
    return [
      ...(from > (one.from ?? -Infinity) ? [{ from: one.from, to: from - 1 }] : []),
      ...(to < (one.to ?? Infinity) ? [{ from: to + 1, to: one.to }] : []),
    ]
  }), [years])
}

export function yearsText({ from, to }: Years): string {
  if (from === undefined) return to === undefined ? '' : `avant ${to + 1}`
  if (to === undefined) return `après ${from - 1}`
  return from === to ? String(from) : `${from} à ${to}`
}

// Un acte est-il encore à chercher ici ?

export interface Quest {
  personIds: readonly number[]
  field: PeriodField
  place: string
  years: Years
}
export interface Verdict {
  /** Tout est lu ici : inutile d'y revenir. */
  isDone: boolean
  /** Lectures faites pour ces personnes. */
  own: readonly Reading[]
  /** Le même registre, lu en cherchant quelqu'un d'autre. */
  others: readonly Reading[]
  /** Années qui restent, quand une partie est lue. */
  remaining?: string
}
export type JournalCheck = (quest: Quest) => Verdict

const NOTHING: Verdict = { isDone: false, own: [], others: [] }

/** Deux communes de même nom ne sont pas confondues quand leur département ou leur pays diffère. */
function isSamePlace(one: ReturnType<typeof readPlace>, other: ReturnType<typeof readPlace>): boolean {
  if (one.country && other.country && one.country !== other.country) return false
  return one.regions.length === 0 || other.regions.length === 0 || one.regions.some((region) => other.regions.includes(region))
}

export function checkJournal(readings: readonly Reading[]): JournalCheck {
  const byCommune = new Map<string, { reading: Reading; place: ReturnType<typeof readPlace> }[]>()
  for (const reading of readings) {
    const place = readPlace(reading.place)
    if (place.commune) byCommune.set(place.commune, [...(byCommune.get(place.commune) ?? []), { reading, place }])
  }
  if (byCommune.size === 0) return () => NOTHING
  // Un grand arbre demande des milliers de fois les mêmes lieux.
  const places = new Map<string, ReturnType<typeof readPlace>>()
  return ({ personIds, field, place, years }) => {
    const wanted = places.get(place) ?? readPlace(place)
    places.set(place, wanted)
    const near = (byCommune.get(wanted.commune) ?? [])
      .filter((one) => one.reading.kinds.includes(field) && isSamePlace(one.place, wanted) && overlaps(years, { from: one.reading.from ?? undefined, to: one.reading.to ?? undefined }))
      .map(({ reading }) => reading)
    if (near.length === 0) return NOTHING
    const isOwn = ({ personIds: sought, result }: Reading) => {
      // Un registre absent l'est pour tout le monde. « Trouvé », sans dire qui, ne concerne personne en particulier.
      if (result === 'unavailable') return true
      return sought.length === 0 ? result !== 'found' : sought.some((id) => personIds.includes(id))
    }
    const own = near.filter(isOwn)
    // Sans années, on ne sait pas ce qui a été lu.
    const closing = own.filter(({ result, from }) => (result === 'nothing' || result === 'unavailable') && from !== null)
    const rest = without(years, closing.map(({ from, to }) => ({ from: from!, to: to! })))
    return {
      isDone: rest.length === 0, own, others: near.filter((reading) => !own.includes(reading)),
      ...(closing.length > 0 && rest.length > 0 && { remaining: rest.map(yearsText).join(', ') }),
    }
  }
}

// Affichage

/** « Mariages, 1810 à 1812 » */
export const readingTitle = ({ kinds, from, to }: Pick<ReadingInput, 'kinds' | 'from' | 'to'>): string =>
  [kinds.map((kind, rank) => (rank === 0 ? READING_KIND_LABELS[kind] : READING_KIND_LABELS[kind].toLowerCase())).join(', '), yearsText({ from: from ?? undefined, to: to ?? undefined })].filter(Boolean).join(', ')

/** Vrai si chaque mot commence un mot de la lecture ou du nom d'une personne cherchée. */
export function readingTest(text: string, nameOf: (id: number) => string): (reading: Reading) => boolean {
  const words = searchKey(text).split(' ').filter(Boolean)
  return ({ place, repository, callNumber, register, note, personIds }) => {
    const own = ` ${searchKey([place, repository, callNumber, register, note, ...personIds.map(nameOf)].join(' '))}`
    return words.every((word) => own.includes(` ${word}`))
  }
}

export interface MonthCount {
  /** « décembre 2026 » */
  label: string
  /** « déc. » */
  short: string
  count: number
}
export const SHOWN_MONTHS = 12
/** Actes saisis dans l'appli, pour chacun des derniers mois, celui en cours compris. */
export function actsByMonth(foundAt: readonly number[], now: Date): MonthCount[] {
  const rankOf = (date: Date) => date.getFullYear() * 12 + date.getMonth()
  const last = rankOf(now)
  const counts = new Map<number, number>()
  for (const at of foundAt) counts.set(rankOf(new Date(at)), (counts.get(rankOf(new Date(at))) ?? 0) + 1)
  return Array.from({ length: SHOWN_MONTHS }, (_, at) => {
    const rank = last - SHOWN_MONTHS + 1 + at
    const name = MONTHS.GREGORIAN[rank % 12]!
    return { label: `${name} ${Math.floor(rank / 12)}`, short: SHORT_MONTHS[rank % 12]!, count: counts.get(rank) ?? 0 }
  })
}
const SHORT_MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
