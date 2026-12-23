import type { ActTag } from './acts.ts'
import { keepsNumber, type AncestorFilter, type Ancestors } from './ancestors.ts'
import { gregorianToJdn } from './calendars.ts'
import type { CompactEvent, CompactFamily, TreeIndex } from './compact.ts'
import { formatDate } from './date-format.ts'
import { parseDate, shiftYears } from './dates.ts'
import { eventLabel } from './labels.ts'
import { ADOPTIVE_ONLY, isSought, marriagesOf, weakestUnion, YEAR, type Statuses } from './missing.ts'
import { displayName, UNNAMED } from './names.ts'
import type { Period, PeriodField, Periods } from './periods.ts'
import { searchKey } from './text.ts'

/**
 * Front de recherche : les ancêtres directs dont un parent manque, et l'acte à chercher pour remonter.
 * Seule règle de l'appli. L'état de chaque information vient de core/missing.ts, les périodes de core/periods.ts.
 */

export type ParentField = 'father' | 'mother'

/** Lieu d'un autre événement : un endroit où commencer, pas un fait. */
export interface PlaceHint {
  place: string
  /** « naissance de son enfant » */
  label: string
  personIds: readonly number[]
}

export interface NextAct {
  field: PeriodField
  /** « Acte de baptême » */
  label: string
  /** Sorte d'acte à choisir dans la saisie. */
  tag: ActTag
  /** Conjoint, pour un mariage. */
  partnerId?: number
  /** Date du fichier, ou période probable. */
  when?: string
  /** Lieu écrit dans le fichier. */
  where?: string
  /** Seulement si le fichier ne donne pas de lieu. */
  hint?: PlaceHint
  period?: Period
  /** En France, une naissance ou un mariage de moins de 75 ans n'est pas encore public. */
  isRecent?: true
}

export interface FrontRow {
  id: number
  sosa: readonly bigint[]
  wanted: ParentField[]
  /** Le premier est celui à chercher d'abord. */
  acts: NextAct[]
  /** Pourquoi aucun acte n'est proposé : ils sont tous cités, ou l'utilisateur les ignore. */
  stuck?: 'read' | 'ignored'
}
export interface ResearchFront {
  rows: FrontRow[]
  /** Ancêtres dont tous les parents manquants sont ignorés. */
  dropped: { id: number; sosa: readonly bigint[]; fields: ParentField[] }[]
}

export interface ResearchSource {
  tree: TreeIndex
  ancestors: Ancestors
  statusesOf: (id: number) => Statuses
  periodsOf: (id: number) => Periods
  /** Jour julien. */
  today: number
}

/** Ancêtres montrés sur l'accueil d'un arbre. */
export const FRONT_PREVIEW = 5

/** Les registres d'état civil remplacent ceux des paroisses en France : loi du 20 septembre 1792, appliquée en quelques mois. */
const CIVIL_START = gregorianToJdn(1792, 9, 20)
const CIVIL_SURE = gregorianToJdn(1793, 1, 1)
const PUBLIC_AFTER_YEARS = 75
/** Au-delà, il faudrait lire trop de registres pour partir de cette date. */
const SHORT_SPAN = 11 * YEAR

const PARISH_ACTS = { birth: { word: 'baptême', tag: 'CHR' }, death: { word: 'sépulture', tag: 'BURI' } } as const
const CIVIL_ACTS = { birth: { word: 'naissance', tag: 'BIRT' }, death: { word: 'décès', tag: 'DEAT' } } as const

interface Span { min?: number | undefined; max?: number | undefined }

function actKind(field: PeriodField, { min, max }: Span, event: string | undefined): Pick<NextAct, 'label' | 'tag'> {
  if (field === 'marriage') return { label: 'Acte de mariage', tag: 'MARR' }
  const [parish, civil] = [PARISH_ACTS[field], CIVIL_ACTS[field]]
  const only = ({ word, tag }: { word: string; tag: ActTag }) => ({ label: `Acte de ${word}`, tag })
  if (event === 'CHR' || event === 'BAPM' || event === 'BURI') return only(parish)
  if (max !== undefined && max < CIVIL_START) return only(parish)
  if (min !== undefined && min >= CIVIL_SURE) return only(civil)
  const [first, second] = min === undefined && max === undefined ? [civil, parish] : [parish, civil]
  return { label: `Acte de ${first.word} ou de ${second.word}`, tag: civil.tag }
}

/** Une source sur une date approchée vient d'un autre acte : celui de l'événement reste à trouver. */
function isRead(event: CompactEvent | undefined): boolean {
  if (!event?.hasProof || !event.date) return false
  const parsed = parseDate(event.date)
  return parsed?.kind === 'exact' && parsed.min === parsed.max
}

/** Du plus facile à trouver au plus vague. */
function effort({ min, max }: Span, hasPlace: boolean): number {
  const span = min === undefined || max === undefined ? Infinity : max - min
  if (hasPlace) return span === 0 ? 0 : span <= SHORT_SPAN ? 1 : 2
  return span <= SHORT_SPAN ? 2 : span < Infinity ? 3 : 4
}

export function researchFront(source: ResearchSource, filter: AncestorFilter = {}): ResearchFront {
  const { tree, ancestors, statusesOf } = source
  const isNamed = (id: number) => displayName(tree.personOf.get(id)) !== UNNAMED
  const front: ResearchFront = { rows: [], dropped: [] }
  for (const [id, numbers] of ancestors.numbers) {
    const sosa = numbers.filter((one) => keepsNumber(one, filter))
    // Un ancêtre sans nom se cherche dans les actes de son enfant, déjà dans la liste.
    if (sosa.length === 0 || !isNamed(id) || tree.personOf.get(id)?.isHidden) continue
    const statuses = statusesOf(id)
    const lacking = (['father', 'mother'] as const).filter((field) => {
      const { state, text, note } = statuses[field]
      return (isSought(state) || state === 'ignored') && (text === undefined || text === UNNAMED || note === ADOPTIVE_ONLY)
    })
    const wanted = lacking.filter((field) => isSought(statuses[field].state))
    if (wanted.length > 0) front.rows.push({ id, sosa, wanted, ...actsFor(source, id, statuses) })
    else if (lacking.length > 0) front.dropped.push({ id, sosa, fields: lacking })
  }
  const bySosa = (a: { sosa: readonly bigint[] }, b: { sosa: readonly bigint[] }) => (a.sosa[0]! < b.sosa[0]! ? -1 : 1)
  front.rows.sort(bySosa)
  front.dropped.sort(bySosa)
  return front
}

/** Vrai si chaque mot commence un mot du nom, ou du lieu où chercher d'abord. */
export function frontTest({ personOf }: Pick<TreeIndex, 'personOf'>, text: string): (row: FrontRow) => boolean {
  const words = searchKey(text).split(' ').filter(Boolean)
  return ({ id, acts: [first] }) => {
    const texts = [displayName(personOf.get(id)), first?.where ?? first?.hint?.place ?? ''].map((one) => ` ${searchKey(one)}`)
    return texts.some((one) => words.every((word) => one.includes(` ${word}`)))
  }
}

/** Actes qui peuvent nommer les parents d'une personne, le plus facile à trouver d'abord. */
function actsFor(source: ResearchSource, id: number, statuses: Statuses): Pick<FrontRow, 'acts' | 'stuck'> {
  const { tree, periodsOf, today } = source
  if (statuses.record.state === 'ignored') return { acts: [], stuck: 'ignored' }
  const person = tree.personOf.get(id)!
  const periods = periodsOf(id)
  const isOpen = (field: PeriodField) => statuses[field].state !== 'ignored' && statuses[field].state !== 'none'
  const weakest = weakestUnion(tree, id)

  // L'ordre départage deux actes aussi faciles à trouver : la naissance nomme toujours les parents, le décès pas toujours.
  const candidates: { field: PeriodField; event: CompactEvent | undefined; family?: CompactFamily; period?: Period | undefined }[] = [
    ...(isOpen('birth') ? [{ field: 'birth' as const, event: person.birth, period: periods.birth }] : []),
    ...(isOpen('marriage') ? marriagesOf(tree, id).map((family) => ({ field: 'marriage' as const, event: family.marriage, family, period: family === weakest ? periods.marriage : undefined })) : []),
    ...(isOpen('death') ? [{ field: 'death' as const, event: person.death, period: periods.death }] : []),
  ]
  const isAnyIgnored = (['birth', 'marriage', 'death'] as const).some((field) => statuses[field].state === 'ignored')

  const acts = candidates.filter(({ event }) => !isRead(event)).map(({ field, event, family, period }) => {
    const parsed = event?.date ? parseDate(event.date) : null
    const span: Span = { min: period?.from?.day ?? parsed?.min ?? undefined, max: period?.to?.day ?? parsed?.max ?? undefined }
    const where = event?.place === undefined ? undefined : tree.places[event.place]
    const when = period?.text ?? (event?.date ? formatDate(event.date) : event?.phrase)
    const hint = where ? undefined : hintFor(tree, id, field, family)
    const partnerId = family?.partners.find((one) => one !== id)
    const act: NextAct = {
      field, ...actKind(field, span, event?.tag),
      ...(partnerId !== undefined && { partnerId }), ...(when && { when }), ...(where && { where }), ...(hint && { hint }), ...(period && { period }),
      ...(field !== 'death' && span.min !== undefined && (span.max ?? span.min) > shiftYears(today, -PUBLIC_AFTER_YEARS) && { isRecent: true as const }),
    }
    return { act, effort: effort(span, where !== undefined) }
  })
  // Le tri est stable.
  acts.sort((a, b) => a.effort - b.effort)
  return { acts: acts.map(({ act }) => act), ...(acts.length === 0 && { stuck: isAnyIgnored ? 'ignored' as const : 'read' as const }) }
}

/** Où commencer quand le fichier ne donne pas de lieu : l'événement le plus proche dans la vie de la personne. */
function hintFor(tree: TreeIndex, id: number, field: PeriodField, family: CompactFamily | undefined): PlaceHint | undefined {
  const { personOf, places } = tree
  const person = personOf.get(id)!
  const unions = tree.unions.get(id) ?? []
  const at = (place: number | undefined, label: string, personIds: readonly number[] = []): PlaceHint | undefined =>
    place === undefined ? undefined : { place: places[place]!, label, personIds }
  const dayOf = (date: string | undefined) => {
    const parsed = date ? parseDate(date) : null
    return parsed?.min ?? parsed?.max ?? undefined
  }

  /** Sans date, un enfant garde la place que lui donne le fichier. */
  const births = (of: readonly CompactFamily[]) => of.flatMap(({ children }) => children).filter((child) => child !== id)
    .map((child) => ({ child, birth: personOf.get(child)?.birth })).filter(({ birth }) => birth?.place !== undefined)
    .sort((a, b) => (dayOf(a.birth?.date) ?? 0) - (dayOf(b.birth?.date) ?? 0))
  const childAt = (rank: number, of = unions) => {
    const found = births(of).at(rank)
    return found && at(found.birth!.place, 'naissance de son enfant', [found.child])
  }
  const wed = () => {
    const known = unions.find(({ marriage }) => marriage?.place !== undefined)
    return known && at(known.marriage!.place, 'son mariage')
  }
  const born = () => at(person.birth?.place, 'sa naissance')
  const died = () => at(person.death?.place, 'son décès')
  const lived = () => {
    const last = (person.signs ?? []).filter(({ place, role }) => place !== undefined && !role).sort((a, b) => (dayOf(a.date) ?? 0) - (dayOf(b.date) ?? 0)).at(-1)
    return last && at(last.place, eventLabel(last.tag).toLowerCase())
  }
  const partnerBorn = () => {
    const partner = family?.partners.find((one) => one !== id)
    return partner === undefined ? undefined : at(personOf.get(partner)?.birth?.place, 'naissance de', [partner])
  }

  if (field === 'birth') return wed() ?? childAt(0) ?? lived() ?? died()
  if (field === 'marriage') return (family && childAt(0, [family])) ?? partnerBorn() ?? born() ?? lived() ?? died()
  return lived() ?? childAt(-1) ?? wed() ?? born()
}
