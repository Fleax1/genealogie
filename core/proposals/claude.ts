import { ancestorsOf, directAncestors, generationOf, keepsNumber, type Ancestors, type Side } from '../tree/ancestors.ts'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, jobsOf, relativesOf, shownParents, type CompactEvent, type CompactPerson, type CompactTree, type TreeIndex } from '../tree/compact.ts'
import { formatAge, formatDate } from '../dates/date-format.ts'
import { parseDate } from '../dates/dates.ts'
import { childrenStatistics, couplesOf } from '../statistics/family-statistics.ts'
import { eventLabel } from '../text/labels.ts'
import { assess, FIELD_LABELS, isSought, MISSING_FIELDS, STATE_LABELS, type MissingField, type Statuses } from '../research/missing.ts'
import { countStates, listMissing, placeTest, statusDetail } from '../research/missing-list.ts'
import { displayName } from '../text/names.ts'
import { groupFirstNames, groupSurnames } from '../statistics/name-statistics.ts'
import { clueText, PERIOD_FIELDS, searchPeriods, type PeriodField, type Periods } from '../tree/periods.ts'
import type { Associate, Attachments, Citation, EventDetails, PersonDetails } from '../tree/person-details.ts'
import { birthplaces } from '../statistics/place-statistics.ts'
import { formatCanonical, formatCivil, relationshipBetween, relationshipSentence } from '../tree/relationship.ts'
import { buildSearchIndex, listByName, searchPeople, type SearchIndex } from '../tree/search.ts'
import { SITES_CHECKED_ON } from '../research/archive-sites.ts'
import { emptyActFilter, filterActs } from '../research/missing-acts.ts'
import { frontTest, researchFront, type NextAct } from '../research/research.ts'
import { buildRoadmap, repositoryHelp, yearsOnline, roadmapRows, type RepositoryFinder, type RepositoryKind } from '../research/roadmap.ts'
import type { JournalCheck } from '../research/journal.ts'
import { AGE_MEASURES, ageStatistics, groupJobs, readFacts, selectPeople, summarize, summarizeValues, type AgeMeasure, type JobGroup } from '../statistics/statistics.ts'

/**
 * Ce que Claude lit d'un arbre : des réponses courtes, avec les identifiants qui permettent d'aller plus loin.
 * Tout est calculé sur l'arbre déjà privé de ce que la connexion n'a pas le droit de voir.
 */

/** Personnes rendues en une fois. */
export const MAX_ROWS = 50
const DEFAULT_ROWS = 20
/** Au-delà, une note ou une transcription est coupée, sauf demande contraire. */
export const TEXT_MAX = 1500
const DEFAULT_GENERATIONS = 5
/** Un implexe donne plusieurs numéros à une même personne. */
const MAX_NUMBERS = 4
/** Lignes de chaque classement des statistiques. */
const TOP = 20

export interface ClaudeSource {
  tree: TreeIndex
  index: SearchIndex
  rootId: number | null
  /** Ascendance de la racine. */
  ancestors: Ancestors | undefined
  /** Personnes gardées par « Ancêtres directs ». */
  direct: ReadonlySet<number>
  statusesOf: (id: number) => Statuses
  periodsOf: (id: number, statuses: Statuses) => Periods
  /** Jour julien. */
  today: number
  /** Ce que le journal de recherche a déjà fermé. */
  checkJournal?: JournalCheck | undefined
}

/** `today` est un jour julien. */
export function openForClaude(compact: CompactTree, rootId: number | null, today: number): ClaudeSource {
  const tree = indexTree(compact)
  const ancestors = rootId === null ? undefined : ancestorsOf(tree, rootId)
  return {
    tree, index: buildSearchIndex(compact.people), rootId, ancestors,
    direct: ancestors ? directAncestors(ancestors) : new Set(),
    statusesOf: assess(tree, today), periodsOf: searchPeriods(tree, today), today,
  }
}

export function cutText(text: string, isFull = false): string {
  if (isFull || text.length <= TEXT_MAX) return text
  return `${text.slice(0, TEXT_MAX).toWellFormed()}… [texte coupé : ${text.length} caractères en tout, demande les textes entiers pour lire la suite]`
}

// Personnes

export interface PersonRef {
  id: number
  name: string
  isHidden?: true
}
export interface PersonRow extends PersonRef {
  /** Numéros dans l'ascendance de la racine. */
  sosa?: string[]
  birth?: string
  death?: string
  job?: string
}

const refOf = ({ id, isHidden, ...name }: CompactPerson): PersonRef => ({ id, name: displayName(name), ...(isHidden && { isHidden }) })
export const refsIn = ({ tree }: ClaudeSource, ids: readonly number[]) => ids.flatMap((id) => {
  const person = tree.personOf.get(id)
  return person ? [refOf(person)] : []
})

function eventText({ places }: TreeIndex, event: CompactEvent | undefined): string | undefined {
  if (!event) return undefined
  const text = [event.date ? formatDate(event.date) : event.phrase, event.place === undefined ? undefined : places[event.place]].filter(Boolean).join(', ')
  return text ? (event.tag ? `${eventLabel(event.tag)} : ${text}` : text) : undefined
}
const numbersIn = (ancestors: Ancestors | undefined, id: number, isKept: (sosa: bigint) => boolean = () => true) =>
  (ancestors?.numbers.get(id) ?? []).filter(isKept).slice(0, MAX_NUMBERS).map(String)

export function rowOf({ tree, ancestors }: Pick<ClaudeSource, 'tree' | 'ancestors'>, id: number): PersonRow {
  const person = tree.personOf.get(id)!
  const [birth, death, sosa] = [eventText(tree, person.birth), eventText(tree, person.death), numbersIn(ancestors, id)]
  const job = jobsOf(person).map(({ text }) => text).join(', ')
  return { ...refOf(person), ...(sosa.length > 0 && { sosa }), ...(birth && { birth }), ...(death && { death }), ...(job && { job }) }
}

// Pages

export interface PageQuery {
  offset?: number | undefined
  limit?: number | undefined
}
interface Page {
  total: number
  offset: number
  /** Présent s'il reste des personnes. */
  nextOffset?: number
}
export function pageOf<T, R>(list: readonly T[], { offset = 0, limit = DEFAULT_ROWS }: PageQuery, read: (one: T) => R): Page & { people: R[] } {
  const end = offset + Math.min(limit, MAX_ROWS)
  return { total: list.length, offset, ...(end < list.length && { nextOffset: end }), people: list.slice(offset, end).map(read) }
}

// Recherche

export interface PeopleQuery extends PageQuery {
  name?: string | undefined
  /** Lieu d'un événement connu. */
  place?: string | undefined
  bornFrom?: number | undefined
  bornTo?: number | undefined
  directAncestors?: boolean | undefined
}

/** Une date ouverte, comme « après 1805 », ne compte que par sa borne connue. */
function bornBetween({ personOf }: TreeIndex, from = -Infinity, to = Infinity): (id: number) => boolean {
  const [first, last] = [Number.isFinite(from) ? gregorianToJdn(from, 1, 1) : from, Number.isFinite(to) ? gregorianToJdn(to, 12, 31) : to]
  return (id) => {
    const date = personOf.get(id)?.birth?.date
    const parsed = date ? parseDate(date) : null
    const [min, max] = [parsed?.min ?? parsed?.max, parsed?.max ?? parsed?.min]
    return min != null && max != null && max >= first && min <= last
  }
}

export function findPeople(source: ClaudeSource, query: PeopleQuery): Page & { people: PersonRow[] } {
  const { tree, index, direct } = source
  const isKept = query.directAncestors ? (id: number) => direct.has(id) : undefined
  const named = query.name?.trim() ? searchPeople(index, query.name, Infinity, isKept).results.map(({ person }) => person) : listByName(index, isKept)
  const tests = [
    placeTest(tree, query.place ?? '', 'any'),
    query.bornFrom === undefined && query.bornTo === undefined ? undefined : bornBetween(tree, query.bornFrom, query.bornTo),
  ].filter((test) => test !== undefined)
  return pageOf(named.filter(({ id }) => tests.every((test) => test(id))), query, ({ id }) => rowOf(source, id))
}

// Informations manquantes

export interface Gap {
  field: MissingField
  label: string
  state: string
  /** Ce qui est déjà connu. */
  known?: string
  detail?: string
  /** Années où chercher, avec les indices du fichier qui les donnent. */
  searchPeriod?: { text: string; from?: string; to?: string }
}

const isDated = (field: MissingField): field is PeriodField => (PERIOD_FIELDS as readonly string[]).includes(field)

function gapsIn({ tree, statusesOf, periodsOf }: ClaudeSource, id: number, fields: readonly MissingField[] = MISSING_FIELDS): Gap[] {
  const statuses = statusesOf(id)
  const periods = periodsOf(id, statuses)
  return fields.filter((field) => isSought(statuses[field].state)).map((field) => {
    const [status, period] = [statuses[field], isDated(field) ? periods[field] : undefined]
    const detail = statusDetail(status)
    return {
      field, label: FIELD_LABELS[field], state: STATE_LABELS[status.state], ...(status.text && { known: status.text }), ...(detail && { detail }),
      ...(period && { searchPeriod: { text: period.text, ...(period.from && { from: clueText(tree, period.from) }), ...(period.to && { to: clueText(tree, period.to) }) } }),
    }
  })
}

export interface GapQuery extends PageQuery {
  /** Une personne est gardée si l'une d'elles manque. Toutes par défaut. */
  fields?: readonly MissingField[] | undefined
  state?: 'missing' | 'vague' | undefined
  place?: string | undefined
  directAncestors?: boolean | undefined
}

export function gapList(source: ClaudeSource, { fields = MISSING_FIELDS, state, place = '', directAncestors: isDirect, ...page }: GapQuery) {
  const { tree, index, statusesOf, direct } = source
  const isKept = isDirect ? (id: number) => direct.has(id) : undefined
  const ids = listMissing({ tree, index, statusesOf, isKept }, { name: '', place, event: 'any', states: {} })
  const counts = countStates(ids, statusesOf)
  const isAsked = (id: number) => {
    const statuses = statusesOf(id)
    return fields.some((field) => (state ? statuses[field].state === state : isSought(statuses[field].state)))
  }
  return {
    counts: MISSING_FIELDS.map((field) => ({ field, label: FIELD_LABELS[field], missing: counts[field].missing, vague: counts[field].vague, ignored: counts[field].ignored })),
    ...pageOf(ids.filter(isAsked), page, (id) => ({ ...rowOf(source, id), gaps: gapsIn(source, id, fields) })),
  }
}

// Prochains actes à trouver

const PARENT_WORDS = { father: 'père', mother: 'mère' }
const STUCK_NOTES = {
  read: 'Ses actes connus ont déjà une source. Reste à chercher du côté des frères et sœurs, des témoins ou d’un contrat de mariage.',
  searched: 'Le propriétaire a déjà cherché ses actes là où ils devraient être, sans succès. Reste à essayer les communes voisines, les frères et sœurs ou les tables décennales.',
  ignored: 'Le propriétaire a choisi d’ignorer les actes qui restent : ne les cherche pas.',
}

/** Un acte à chercher. Du journal, seulement les lieux déjà vus et les années qui restent. */
const describeAct = (source: ClaudeSource, { label, partnerId, when, where, hint, period, isRecent, triedPlaces, remaining }: NextAct) => ({
  act: label,
  ...(partnerId !== undefined && { with: refsIn(source, [partnerId]) }), ...(when && { when }), ...(where && { place: where }),
  ...(hint && { startWith: { place: hint.place, because: [hint.label, refsIn(source, hint.personIds).map(({ name }) => name).join(' et ')].filter(Boolean).join(' ') } }),
  ...(period?.from && { notBefore: clueText(source.tree, period.from) }), ...(period?.to && { notAfter: clueText(source.tree, period.to) }),
  ...(triedPlaces && { alreadySearched: triedPlaces }), ...(remaining && { yearsLeftToRead: remaining }),
  ...(isRecent && { note: 'Moins de 75 ans : en France, cet acte se demande à la mairie. Il n’est pas en ligne.' }),
})

export interface NextActsQuery extends PageQuery {
  /** Nom de l'ancêtre, ou lieu du premier acte. */
  search?: string | undefined
  side?: Side | undefined
}

/** La liste « Prochains actes à trouver » de l'application. undefined si l'arbre n'a pas de racine. */
export function nextActs(source: ClaudeSource, { search = '', side, ...page }: NextActsQuery = {}) {
  const { tree, ancestors, statusesOf, periodsOf, today, checkJournal } = source
  if (!ancestors) return undefined
  const { rows, dropped } = researchFront({ tree, ancestors, statusesOf, periodsOf: (id) => periodsOf(id, statusesOf(id)), today, checkJournal }, { side })
  return {
    ignoredAncestors: dropped.length,
    ...pageOf(rows.filter(frontTest(tree, search)), page, ({ id, wanted, acts, stuck }) => ({
      ...rowOf(source, id), missingParents: wanted.map((field) => PARENT_WORDS[field]), acts: acts.map((act) => describeAct(source, act)), ...(stuck && { note: STUCK_NOTES[stuck] }),
    })),
  }
}

// Actes à chercher, site par site

const SITE_STATES: Record<RepositoryKind, string> = {
  online: 'en ligne', closed: 'site coupé', townhall: 'trop récent pour être en ligne', offline: 'aucun site connu', unplaced: 'département à préciser', nowhere: 'lieu inconnu',
}
/** Communes citées pour chaque site. La liste entière vient en demandant ce site. */
const SHOWN_COMMUNES = 10

export interface SiteActsQuery extends PageQuery {
  /** Clé d'un site, pour lire ses actes. */
  site?: string | undefined
  search?: string | undefined
  field?: PeriodField | undefined
  directAncestors?: boolean | undefined
}

/** La liste « Chercher en ligne » de l'application, pour un arbre. undefined si le site demandé n'a rien à y chercher. */
export function actsBySite(source: ClaudeSource, find: RepositoryFinder, { site, search = '', field, directAncestors: isDirect, offset = 0, limit = DEFAULT_ROWS }: SiteActsQuery = {}) {
  const { tree, statusesOf, periodsOf, today, checkJournal, direct } = source
  const ids = [...tree.personOf.values()].flatMap(({ id, isHidden }) => (isHidden || (isDirect && !direct.has(id)) ? [] : [id]))
  const rows = roadmapRows(0, { tree, statusesOf, periodsOf: (id) => periodsOf(id, statusesOf(id)), today, checkJournal }, ids, find)
  const stops = buildRoadmap(filterActs(rows, tree, { ...emptyActFilter(), text: search, field: field ?? 'all' }))
  const describe = ({ repository, count, communes }: (typeof stops)[number]) => ({
    site: repository.key, name: repository.title, state: SITE_STATES[repository.kind], ...(repository.site && { url: repository.site.registers ?? repository.site.url }), ...(yearsOnline(repository) && { years: yearsOnline(repository) }), ...(repositoryHelp(repository) && { note: repositoryHelp(repository) }), acts: count,
    communes: communes.slice(0, SHOWN_COMMUNES).map(({ title, link, rows: own }) => ({ commune: title || 'inconnue', acts: own.length, ...(link?.url && { url: link.url }) })), ...(communes.length > SHOWN_COMMUNES && { otherCommunes: communes.length - SHOWN_COMMUNES }),
  })
  if (site === undefined) return { addressesCheckedOn: SITES_CHECKED_ON, sites: stops.map(describe) }
  const stop = stops.find(({ repository: { key } }) => key === site)
  if (!stop) return undefined
  const all = stop.communes.flatMap(({ title, rows: own }) => own.map((row) => ({ commune: title, row })))
  const end = offset + Math.min(limit, MAX_ROWS)
  return {
    ...describe(stop), addressesCheckedOn: SITES_CHECKED_ON, total: all.length, offset, ...(end < all.length && { nextOffset: end }),
    list: all.slice(offset, end).map(({ commune, row }) => ({ ...(commune && { commune }), people: row.personIds.map((id) => rowOf(source, id)), ...describeAct(source, row.act) })),
  }
}

// Fiche

/** Retire les champs vides : une réponse plus courte se lit mieux. */
const compactOf = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined && one !== '' && !(Array.isArray(one) && one.length === 0))) as { [K in keyof T]?: Exclude<T[K], undefined> }

/** Numéro d'un événement, d'après sa fiche et son rang. Claude le redonne pour proposer de le corriger. */
type EventIdOf = (recordId: number, at: number) => string

/** Numéro d'une note. `noteAt` : son rang dans l'événement, quand c'est un événement qui la porte. */
type NoteIdOf = (recordId: number, at: number, noteAt?: number) => string | undefined
export interface SheetIds {
  idOf: EventIdOf
  noteIdOf: NoteIdOf
}

function sheetReader(source: ClaudeSource, isFull: boolean, ids?: SheetIds) {
  const text = (value: string | undefined) => (value === undefined ? undefined : cutText(value, isFull))
  const cite = ({ actId, title, page, author, publication, repository, register, view, link, quality, text: copy, notes, media }: Citation) => ({
    title, ...compactOf({ actId, page, author, publication, repository, register, view, link, quality, text: text(copy), notes: notes.map((one) => cutText(one, isFull)), images: media.length || undefined }),
  })
  const attach = ({ notes, citations, media }: Attachments, noteId?: (at: number) => string | undefined) => compactOf({
    notes: notes.map((note) => ({ text: cutText(note.text, isFull), ...compactOf({ noteId: note.at === undefined ? undefined : noteId?.(note.at), sources: note.citations.map(cite) }) })),
    sources: citations.map(cite),
    images: media.length || undefined,
  })
  const associate = ({ personId, name, role, life }: Associate) => {
    const known = personId === undefined ? undefined : refsIn(source, [personId])[0]
    return { ...(known ?? { name: name ?? 'Inconnu' }), role, ...(life && { life: life === 'dead' ? 'décédé' : 'en vie' }) }
  }
  const event = (personId: number, { label, familyId, value, date, datePhrase, place, address, age, cause, adopterIds, associates, isOther, at, ...rest }: EventDetails) => {
    const partners = familyId === undefined ? undefined : source.tree.unions.get(personId)?.find(({ id }) => id === familyId)?.partners.filter((id) => id !== personId)
    return {
      event: label,
      ...compactOf({
        eventId: at === undefined ? undefined : ids?.idOf(familyId ?? personId, at), value, date: date ? formatDate(date) : undefined, dateInWords: datePhrase, place, address, age: age ? formatAge(age) : undefined, cause,
        with: partners && refsIn(source, partners), adoptedBy: adopterIds && refsIn(source, adopterIds), people: associates.map(associate), isAlternative: isOther,
      }),
      ...attach(rest, (noteAt) => (at === undefined ? undefined : ids?.noteIdOf(familyId ?? personId, at, noteAt))),
    }
  }
  return { attach, associate, event }
}

function familyOf({ tree }: ClaudeSource, id: number) {
  const { parents, unions, siblings, halfSiblings } = relativesOf(tree, id)
  return compactOf({
    parents: shownParents(parents).flatMap(({ people, pedigree }) => {
      // Le conjoint d'un parent adoptif peut ne pas adopter : il est cité à part, avec sa propre filiation.
      const groups = [people.filter((one) => one.pedigree === pedigree), people.filter((one) => one.pedigree !== pedigree)]
      return groups.flatMap((list, rank) => (list.length > 0 || (rank === 0 && people.length === 0) ? [{ people: list.map(({ person }) => refOf(person)), ...compactOf({ filiation: rank === 0 ? pedigree : undefined }) }] : []))
    }),
    unions: unions.map(({ partners, children, married, adoptions }) => compactOf({
      partners: partners.map(refOf), married,
      children: children.map((child) => ({ ...refOf(child), ...compactOf({ adoptedBy: adoptions?.[child.id]?.map(refOf) }) })),
    })),
    siblings: siblings.map(refOf),
    halfSiblings: halfSiblings.map(refOf),
  })
}

/** Fiche complète. D'une personne masquée, il ne reste que sa place dans l'arbre. */
export function personSheet(source: ClaudeSource, details: PersonDetails, isFull = false, ids?: SheetIds): PersonRef & { sosa?: string[] } & Partial<ReturnType<typeof factsOf>> {
  const person = source.tree.personOf.get(details.id)
  const sosa = numbersIn(source.ancestors, details.id)
  return {
    ...(person ? refOf(person) : { id: details.id, name: displayName(undefined) }),
    ...(sosa.length > 0 && { sosa }),
    ...(person && !person.isHidden ? factsOf(source, details, person, isFull, ids) : { family: familyOf(source, details.id) }),
  }
}

function factsOf(source: ClaudeSource, details: PersonDetails, { id, sex }: CompactPerson, isFull: boolean, ids: SheetIds | undefined) {
  const { attach, associate, event } = sheetReader(source, isFull, ids)
  return {
    ...compactOf({ sex }),
    names: details.names.map(({ text, label, nickname, ...rest }) => ({ name: text, ...compactOf({ kind: label, nickname }), ...attach(rest) })),
    events: details.events.map((one) => event(id, one)),
    family: familyOf(source, id),
    ...attach(details.about, (at) => ids?.noteIdOf(id, at)),
    ...compactOf({
      aboutUnions: details.unions.map(({ familyId, ...rest }) => ({ with: refsIn(source, source.tree.unions.get(id)?.find((one) => one.id === familyId)?.partners.filter((one) => one !== id) ?? []), ...attach(rest, (at) => ids?.noteIdOf(familyId, at)) })),
      relatedPeople: details.associates.map(associate),
      citedIn: details.appearances.map(({ personIds, role, event: label, date }) => ({ people: refsIn(source, personIds), role, ...compactOf({ event: label, date: date ? formatDate(date) : undefined }) })),
      gaps: gapsIn(source, id),
      /** Des informations sont retirées, parce qu'elles parlent de personnes vivantes. */
      isPartial: details.isPartial,
    }),
  }
}

// Ascendance et parenté

export interface AncestorQuery extends PageQuery {
  /** La racine de l'arbre par défaut. */
  personId?: number | undefined
  generations?: number | undefined
  side?: Side | undefined
}

/** undefined si la personne est absente, ou si l'arbre n'a pas de racine. */
export function ancestorList(source: ClaudeSource, { personId = source.rootId ?? undefined, generations = DEFAULT_GENERATIONS, side, ...page }: AncestorQuery) {
  const from = personId === undefined ? undefined : source.tree.personOf.get(personId)
  if (!from) return undefined
  const ancestors = from.id === source.rootId && source.ancestors ? source.ancestors : ancestorsOf(source.tree, from.id)
  const isKept = (sosa: bigint) => keepsNumber(sosa, { side, to: generations })
  const list = [...ancestors.numbers]
    .flatMap(([id, numbers]) => {
      const first = numbers.find(isKept)
      return first === undefined ? [] : [{ id, first }]
    })
    .sort((a, b) => (a.first < b.first ? -1 : 1))
  return {
    from: refOf(from),
    ...pageOf(list, { limit: MAX_ROWS, ...page }, ({ id, first }) => ({
      // Les numéros sont ceux de cette ascendance, pas ceux de la racine de l'arbre.
      ...rowOf({ tree: source.tree, ancestors: undefined }, id),
      generation: generationOf(first), numbers: numbersIn(ancestors, id, isKept), ...(ancestors.uncertain.has(id) && { hasUncertainParents: true }),
    })),
  }
}

/** undefined si l'une des deux personnes est absente. */
export function relationshipReport({ tree }: ClaudeSource, first: number, second: number) {
  if (!tree.personOf.has(first) || !tree.personOf.has(second)) return undefined
  const found = relationshipBetween(tree, first, second)
  const sentence = relationshipSentence(tree, first, second, found)
  if (found.type !== 'blood') return { sentence }
  const [nearest, ...others] = found.links
  return { sentence, civilDegree: formatCivil(nearest), canonicalDegree: formatCanonical(nearest), ...(others.length > 0 && { otherLinks: others.length }) }
}

// Statistiques

export interface StatisticsQuery {
  directAncestors?: boolean | undefined
  place?: string | undefined
}
const MEASURE_LABELS: Record<AgeMeasure, string> = {
  death: 'Âge au décès', marriage: 'Âge au premier mariage', 'first-birth': 'Âge à la première naissance', gap: 'Écart d’âge entre conjoints',
}
const round = (value: number) => Math.round(value * 10) / 10
const top = (groups: readonly JobGroup[]) => groups.slice(0, TOP).map(({ label, ids }) => ({ label, people: ids.length }))

export function statisticsReport(source: ClaudeSource, { directAncestors: isDirect, place = '' }: StatisticsQuery) {
  const { tree, direct, statusesOf } = source
  const selection = selectPeople(readFacts(tree), { place }, isDirect ? (id) => direct.has(id) : undefined)
  const { people } = selection
  const centuries = new Map<number, number>()
  for (const { century } of people) if (century !== undefined) centuries.set(century, (centuries.get(century) ?? 0) + 1)
  const sexCount = (sex: string) => people.filter((person) => person.sex === sex).length
  const sizes = summarizeValues(childrenStatistics(couplesOf(selection)).parents.map(({ children }) => children.length))
  const states = countStates(people.map(({ id }) => id), statusesOf)
  return {
    people: people.length,
    sexes: { men: sexCount('M'), women: sexCount('F'), unknown: sexCount('U') },
    birthCenturies: [...centuries].sort(([a], [b]) => a - b).map(([century, count]) => ({ century, people: count })),
    surnames: top(groupSurnames(selection)),
    firstNames: top(groupFirstNames(selection)),
    jobs: top(groupJobs(selection)),
    birthplaces: top(birthplaces(selection)),
    /** Seulement les dates au jour près, comme dans l'appli. */
    ages: AGE_MEASURES.flatMap((measure) => {
      const summary = summarize(ageStatistics(selection, measure).samples)
      return summary ? [{ label: MEASURE_LABELS[measure], count: summary.count, mean: round(summary.mean), median: round(summary.median) }] : []
    }),
    ...(sizes && { childrenPerCouple: { couples: sizes.count, mean: round(sizes.mean), median: round(sizes.median) } }),
    completeness: MISSING_FIELDS.map((field) => ({ label: FIELD_LABELS[field], complete: states[field].complete, vague: states[field].vague, missing: states[field].missing })),
  }
}
