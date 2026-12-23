import { SEASON_EVENTS, seasonOf, type SeasonEvent } from './calendar-statistics.ts'
import { COMPLETENESS_FIELDS, completenessByGeneration, provenFacts } from '../research/completeness.ts'
import { birthIntervals, childrenStatistics, couplesOf, FATES, fateOf, unionStatistics, type Couple, type Fate } from './family-statistics.ts'
import { FIELD_LABELS, STATE_LABELS } from '../research/missing.ts'
import { crossFirstNames, groupFirstNames, groupSurnames, NAMESAKES, namesakes, type Namesake } from './name-statistics.ts'
import { birthplaces, coupleDistances, coupleTrips, DISTANCES, KM_CLASSES, parentDistances, parentTrips, type Distance, type Move, type Trips } from './place-statistics.ts'
import { AGE_MEASURES, ageStatistics, crossJobs, groupJobs, HANDOVERS, jobHandovers, OTHERS, summarize, summarizeValues, type Handover, type JobGrid, type JobGroup } from './statistics.ts'
import { centuryLabel, columnLabel, GRID_COLUMNS, GRID_ROWS, HANDOVER_LABELS, MEASURES, readAgeList, SEX_LABELS, years, type PeopleList, type Source, type Theme } from './stat-source.ts'
import { formatKm, formatNumber, plural } from '../text/numbers.ts'

/**
 * Contenu de chaque cadre de statistiques. Un nombre affiché est une `Cell` : le même objet donne le nombre et la liste des
 * personnes. Les deux ne peuvent donc pas se contredire. StatView.vue et le PDF dessinent, sans rien savoir du sujet.
 */
export interface Cell {
  key: string
  title: string
  count: number
  noun: PeopleList['noun']
  /** Lu seulement à l'ouverture de la liste. */
  entries: () => PeopleList['entries']
}

export interface Figure {
  label: string
  value: string
  /** Effectif derrière la valeur. Un petit effectif est signalé. */
  count: number
  detail: string
  cell?: Cell | undefined
}

export type Body =
  | { kind: 'bars'; unit: string; bars: { label: string; short?: string; cell: Cell }[] }
  | { kind: 'rank'; head: string; more: string; rows: { label: string; texts: string; cell: Cell }[] }
  | { kind: 'grid'; label: string; columns: { key: string; label: string }[]; rows: { key: string; label: string; cells: (GridCell | undefined)[] }[] }
  | { kind: 'stack'; levels: readonly string[]; rows: { key: string; label: string; total: number; cells: Cell[] }[] }
  | { kind: 'shares'; rows: { key: string; label: string; same: Cell; known: Cell }[] }
export interface GridCell {
  cell: Cell
  text: string
  /** Teinte, de 0 à 1. */
  heat: number
  hint: string
}

export interface View {
  title: string
  help: string
  figures: Figure[]
  warning?: string | undefined
  body: Body
  /** Valeur par siècle, sous le graphique. */
  periods?: { title: string; rows: { label: string; value: string; cell: Cell }[] }
  excluded: Cell[]
  /** Choix entre deux tableaux, dans le coin du cadre. */
  choices?: { value: string; label: string }[]
  cells: ReadonlyMap<string, Cell>
}

const one = (ids: Iterable<number>, note?: (id: number) => string) => () => [...ids].map((id) => ({ ids: [id], ...(note && { note: note(id) }) }))
const all = (list: readonly (readonly number[])[]) => () => list.map((ids) => ({ ids }))

/** Prépare les cases d'un cadre, et les garde pour retrouver une liste d'après l'adresse. */
function sheet() {
  const cells = new Map<string, Cell>()
  return {
    cells,
    cell(key: string, title: string, count: number, entries: Cell['entries'], noun: Cell['noun'] = 'personne'): Cell {
      const cell = { key, title, count, entries, noun }
      cells.set(key, cell)
      return cell
    },
  }
}
const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((100 * part) / whole)} %` : '–')
const decimal = (value: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value)
const share = (label: string, part: number, whole: number, noun: string, cell?: Cell): Figure =>
  ({ label, value: percent(part, whole), count: whole, detail: `${formatNumber(part)} sur ${plural(whole, noun)}`, cell })

const periodLabel = (century: number | undefined) => (century === undefined ? 'Non daté' : `${centuryLabel(century)} siècle`)
function byPeriod<T>(list: readonly T[], read: (item: T) => number | undefined): [number | undefined, T[]][] {
  const groups = new Map<number | undefined, T[]>()
  for (const item of list) {
    const group = groups.get(read(item))
    if (group) group.push(item)
    else groups.set(read(item), [item])
  }
  return [...groups].sort(([a = Infinity], [b = Infinity]) => a - b)
}

// Métiers et noms : classements et tableaux croisés

const jobTexts = ({ selection }: Source, job?: string) => (id: number) =>
  [...new Set(selection.facts.of.get(id)!.jobs.filter(({ key }) => job === undefined || job === OTHERS || key === job).map(({ text }) => text))].join(' · ')

function ranking(groups: readonly JobGroup[], head: string, more: string, note?: (key: string) => (id: number) => string) {
  const { cells, cell } = sheet()
  const rows = groups.map((group) => {
    const { key, label, ids, texts } = group
    return { label, texts: texts.map(({ text, count }) => (texts.length > 1 ? `${text} (${formatNumber(count)})` : text)).join(', '), cell: cell(key, label, ids.length, one(ids, note?.(key))) }
  })
  return { cells, figures: [], excluded: [], body: { kind: 'rank', head, more, rows } } satisfies Partial<View>
}

function crossed(grid: JobGrid, label: string, rowLabel: (key: string) => string, columnName: (key: string) => string, note?: (row: string) => (id: number) => string) {
  const { cells, cell } = sheet()
  const highest = grid.rows.reduce((max, row) => Math.max(max, ...[...row.cells.values()].map((ids) => ids.length)), 1)
  const rows = grid.rows.map((row) => ({
    key: row.key, label: rowLabel(row.key),
    cells: grid.columns.map(({ key }): GridCell | undefined => {
      const ids = row.cells.get(key)
      return ids && {
        cell: cell(`${row.key}|${key}`, `${rowLabel(row.key)} · ${columnName(key)}${/^\d+$/.test(key) ? ' siècle' : ''}`, ids.length, one(ids, note?.(row.key))), text: formatNumber(ids.length),
        // La racine carrée laisse voir les petites valeurs à côté d'une très grande.
        heat: Math.sqrt(ids.length / highest), hint: plural(ids.length, 'personne'),
      }
    }),
  }))
  return { cells, figures: [], excluded: [], body: { kind: 'grid', label, columns: grid.columns.map(({ key }) => ({ key, label: columnName(key) })), rows } } satisfies Partial<View>
}

function jobGrid(source: Source): View {
  const { selection, axis } = source
  const groups = groupJobs(selection)
  const labels = new Map(groups.map(({ key, label }) => [key, label]))
  return {
    title: axis === 'century' ? 'Métiers par siècle' : 'Métiers par commune',
    help: axis === 'century' ? 'Date du métier, sinon les 30 ans de la personne, sinon son mariage ou son décès.' : 'Lieu du métier, sinon du décès, sinon de la naissance.',
    choices: [{ value: 'century', label: 'Siècle' }, { value: 'commune', label: 'Commune' }],
    ...crossed(
      crossJobs(selection, groups, axis, GRID_ROWS, GRID_COLUMNS), axis === 'century' ? 'Tableau des métiers par siècle' : 'Tableau des métiers par commune',
      (key) => (key === OTHERS ? 'Autres métiers' : labels.get(key)!), (key) => columnLabel(axis, key, selection.facts), (row) => jobTexts(source, row),
    ),
  }
}

function handovers(source: Source): View {
  const { cells, cell } = sheet()
  const counts = jobHandovers(source.selection)
  const note = jobTexts(source)
  const pair = (key: Handover | 'any', label: string) => {
    const { same, known } = counts[key]
    return { key, label, same: cell(`${key}|same`, label, same.length, one(same, note)), known: cell(`${key}|known`, 'Métier de l’enfant et d’un parent connus', known.length, one(known, note)) }
  }
  const any = pair('any', 'Métier d’un parent repris')
  return {
    title: 'De parent à enfant', help: 'Enfants qui ont exercé un métier de leur père ou de leur mère, quand les deux sont connus.', cells, excluded: [],
    figures: any.known.count > 0 ? [share('Métier d’un parent repris', any.same.count, any.known.count, 'enfant', any.same)] : [],
    body: { kind: 'shares', rows: any.known.count > 0 ? HANDOVERS.map((key) => pair(key, HANDOVER_LABELS[key])) : [] },
  }
}

const NAMESAKE_LABELS: Record<Namesake, string> = {
  father: 'Garçons nommés comme leur père', mother: 'Filles nommées comme leur mère', grandfather: 'Garçons nommés comme un grand-père', grandmother: 'Filles nommées comme une grand-mère',
}
function firstNameHandovers({ selection, tree }: Source): View {
  const { cells, cell } = sheet()
  const counts = namesakes(selection)
  const note = (id: number) => tree.personOf.get(id)!.given
  const rows = NAMESAKES.map((key) => ({
    key, label: NAMESAKE_LABELS[key], same: cell(`${key}|same`, NAMESAKE_LABELS[key], counts[key].same.length, one(counts[key].same, note)),
    known: cell(`${key}|known`, 'Prénoms connus des deux côtés', counts[key].known.length, one(counts[key].known, note)),
  }))
  const any = (part: 'same' | 'known', ...keys: Namesake[]) => new Set(keys.flatMap((key) => counts[key][part]))
  const figure = (key: string, label: string, ...keys: Namesake[]) => {
    const [same, known] = [any('same', ...keys), any('known', ...keys)]
    return share(label, same.size, known.size, 'enfant', cell(key, label, same.size, one(same, note)))
  }
  return {
    title: 'Prénoms transmis', help: 'Premier prénom de l’enfant et premier prénom de son aîné du même sexe. Jean et Jeanne sont deux prénoms.', cells, excluded: [],
    figures: rows.some(({ known }) => known.count > 0) ? [figure('parent', 'Comme un parent', 'father', 'mother'), figure('elder', 'Comme un grand-parent', 'grandfather', 'grandmother')] : [],
    body: { kind: 'shares', rows: rows.filter(({ known }) => known.count > 0) },
  }
}

// Familles

const MOST_CHILDREN = 12
const noted = (couples: readonly Couple[]) => () => couples.toSorted((a, b) => b.children.length - a.children.length).map(({ ids, children }) => ({ ids, note: plural(children.length, 'enfant') }))

function childrenView({ selection }: Source): View {
  const { cells, cell } = sheet()
  const { parents, childless } = childrenStatistics(couplesOf(selection))
  const summary = summarizeValues(parents.map(({ children }) => children.length))
  const most = Math.min(parents.reduce((max, { children }) => Math.max(max, children.length), 0), MOST_CHILDREN)
  const everyone = cell('all', 'Couples avec enfants', parents.length, noted(parents), 'couple')
  const detail = plural(parents.length, 'couple')
  return {
    title: 'Enfants par couple', help: 'Couples et parents seuls dont au moins un enfant est dans l’arbre. Un enfant absent du fichier manque au compte.', cells,
    figures: summary ? [
      { label: 'Moyenne', value: decimal(summary.mean), count: summary.count, detail, cell: everyone }, { label: 'Médiane', value: decimal(summary.median), count: summary.count, detail, cell: everyone },
    ] : [],
    body: { kind: 'bars', unit: 'couple', bars: Array.from({ length: most }, (_, rank) => {
      const size = rank + 1
      const [list, isLast] = [parents.filter(({ children }) => (size === MOST_CHILDREN ? children.length >= size : children.length === size)), size === MOST_CHILDREN]
      const title = isLast ? `${size} enfants ou plus` : plural(size, 'enfant')
      return { label: title, short: isLast ? `${size}+` : String(size), cell: cell(`size-${size}`, title, list.length, noted(list), 'couple') }
    }) },
    periods: { title: 'Moyenne par siècle de mariage', rows: byPeriod(parents, ({ century }) => century).map(([century, list]) => ({
      label: periodLabel(century), value: decimal(summarizeValues(list.map(({ children }) => children.length))!.mean), cell: cell(`century-${century ?? 'none'}`, `Enfants par couple · ${periodLabel(century)}`, list.length, noted(list), 'couple'),
    })) },
    excluded: [cell('childless', 'Sans enfant connu', childless.length, all(childless.map(({ ids }) => ids)), 'couple')],
  }
}

const STEP = 6
const LONGEST = 60
function intervalsView({ selection }: Source): View {
  const { cells, cell } = sheet()
  const { samples, vague, odd } = birthIntervals(selection.facts, couplesOf(selection))
  const summary = summarizeValues(samples.map(({ months }) => months))
  /** Un couple une fois, avec tous ses intervalles. */
  const listed = (list: typeof samples) => {
    const couples = new Map<readonly number[], number[]>()
    for (const { ids, months } of list) couples.set(ids, [...(couples.get(ids) ?? []), months])
    return () => [...couples].map(([ids, months]) => ({ ids, note: `${months.join(', ')} mois` }))
  }
  const everyone = cell('all', 'Intervalle entre naissances', samples.length, listed(samples), 'couple')
  const detail = plural(samples.length, 'intervalle')
  const starts = Array.from({ length: LONGEST / STEP }, (_, rank) => (rank + 1) * STEP)
  return {
    title: 'Intervalle entre naissances', help: 'Entre deux enfants qui se suivent dans un même couple, nés à des dates connues au jour près. Des jumeaux comptent pour une naissance.', cells,
    figures: summary ? [
      { label: 'Médiane', value: `${decimal(summary.median)} mois`, count: summary.count, detail, cell: everyone }, { label: 'Moyenne', value: `${decimal(summary.mean)} mois`, count: summary.count, detail, cell: everyone },
    ] : [],
    body: { kind: 'bars', unit: 'intervalle', bars: summary ? starts.map((from) => {
      const isLast = from === LONGEST
      const list = samples.filter(({ months }) => months >= from && (isLast || months < from + STEP))
      const title = isLast ? `${from} mois ou plus` : `${from} à ${from + STEP - 1} mois`
      return { label: title, short: isLast ? `${from}+` : `${from}–${from + STEP - 1}`, cell: cell(`from-${from}`, title, list.length, listed(list), 'couple') }
    }) : [] },
    excluded: [
      cell('vague', 'Avec une date manquante ou imprécise', vague.length, all(vague), 'couple'), cell('odd', 'Avec deux naissances trop proches', odd.length, all(odd), 'couple'),
    ],
  }
}

const FATE_LABELS: Record<Fate, string> = { infant: 'Avant 1 an', child: 'De 1 à 4 ans', youth: 'De 5 à 14 ans', adult: '15 ans ou plus' }
const SURVIVORS = 'Les ancêtres directs ont tous vécu assez longtemps pour avoir des enfants. Coupe « Ancêtres directs » pour mesurer la mortalité.'
function mortalityView({ selection, tree, today, isAncestorsOnly }: Source): View {
  const { cells, cell } = sheet()
  const known: { id: number; fate: Fate; century: number | undefined }[] = []
  const unknown: number[] = []
  for (const { id, century } of selection.people) {
    const fate = fateOf(selection.facts, id, today)
    if (fate) known.push({ id, fate, century })
    else unknown.push(id)
  }
  const life = (id: number) => tree.personOf.get(id)!.life ?? ''
  const until = (fates: readonly Fate[], key: string, label: string) => {
    const list = known.filter(({ fate }) => fates.includes(fate)).map(({ id }) => id)
    return share(label, list.length, known.length, 'personne', cell(key, `Mortalité · ${label.toLowerCase()}`, list.length, one(list, life)))
  }
  return {
    title: 'Mortalité des enfants', help: 'Âge au décès, quand il est sûr. Un mariage, un enfant ou une personne présumée vivante de plus de 15 ans compte dans «\u00a015 ans ou plus\u00a0».', cells,
    figures: known.length > 0 ? [until(['infant'], 'infant', 'Décès avant 1 an'), until(['infant', 'child', 'youth'], 'young', 'Décès avant 15 ans')] : [],
    warning: isAncestorsOnly ? SURVIVORS : undefined,
    body: { kind: 'stack', levels: FATES.map((fate) => FATE_LABELS[fate]), rows: byPeriod(known, ({ century }) => century).map(([century, list]) => ({
      key: String(century ?? 'none'), label: periodLabel(century), total: list.length,
      cells: FATES.map((fate) => {
        const ids = list.filter((item) => item.fate === fate).map(({ id }) => id)
        return cell(`${century ?? 'none'}|${fate}`, `${FATE_LABELS[fate]} · ${periodLabel(century)}`, ids.length, one(ids, life))
      }),
    })) },
    excluded: [cell('unknown', 'Sans âge au décès sûr', unknown.length, one(unknown, life))],
  }
}

function unionsView({ selection }: Source): View {
  const { cells, cell } = sheet()
  const { widowed, several } = unionStatistics(selection)
  const sure = widowed.filter(({ remarried }) => remarried !== 'unsure')
  const delays = widowed.flatMap(({ delay }) => delay ?? [])
  const delay = summarizeValues(delays)
  const notes = new Map(widowed.map(({ id, remarried, delay: own }) => [id, remarried === 'yes' ? `Remariage${own === undefined ? '' : ` après ${years(own)}`}` : remarried === 'no' ? 'Pas de remariage connu' : 'Autre union, sans date sûre']))
  const partners = new Map(several.map(({ id, count }) => [id, plural(count, 'conjoint')]))
  const list = (key: string, title: string, people: typeof widowed) => cell(key, title, people.length, one(people.map(({ id }) => id), (id) => notes.get(id)!))
  const again = sure.filter(({ remarried }) => remarried === 'yes')
  return {
    title: 'Veuvages et remariages', help: 'Personnes qui ont survécu à un conjoint, d’après les dates de décès et de mariage. Une séparation n’est pas prise en compte.', cells,
    figures: widowed.length + several.length > 0 ? [
      share('Remariage après veuvage', again.length, sure.length, 'personne', list('again', 'Remariage après veuvage', again)),
      ...(delay ? [{ label: 'Délai médian', value: years(delay.median), count: delay.count, detail: plural(delay.count, 'remariage daté', 'remariages datés') }] : []),
      { label: 'Plusieurs conjoints', value: formatNumber(several.length), count: selection.people.length, detail: `sur ${plural(selection.people.length, 'personne')}`, cell: cell('several', 'Plusieurs conjoints', several.length, one(several.map(({ id }) => id), (id) => partners.get(id)!)) },
    ] : [],
    body: { kind: 'shares', rows: (['M', 'F', 'U'] as const).flatMap((sex) => {
      const people = sure.filter((person) => person.sex === sex)
      const label = { M: 'Veufs remariés', F: 'Veuves remariées', U: SEX_LABELS.U }[sex]
      return people.length > 0 ? [{ key: sex, label, same: list(`${sex}|same`, label, people.filter(({ remarried }) => remarried === 'yes')), known: list(`${sex}|known`, { M: 'Veufs', F: 'Veuves', U: 'Conjoints survivants' }[sex], people) }] : []
    }) },
    excluded: [list('unsure', 'Avec une autre union sans date sûre', widowed.filter(({ remarried }) => remarried === 'unsure'))],
  }
}

// Lieux

const DISTANCE_LABELS: Record<Distance, string> = { commune: 'Même commune', region: 'Même département ou région', far: 'Plus loin', abroad: 'Autre pays' }
function movesView(moves: readonly Move[], noun: Cell['noun'], nameOf: (period: number | undefined) => string, view: Pick<View, 'title' | 'help'>): View {
  const { cells, cell } = sheet()
  const same = moves.filter(({ distance }) => distance === 'commune')
  const ids = (list: readonly Move[]) => all(list.map((move) => move.ids))
  return {
    ...view, cells, excluded: [],
    figures: moves.length > 0 ? [share('Même commune', same.length, moves.length, noun, cell('commune', `${view.title} · même commune`, same.length, ids(same), noun))] : [],
    body: { kind: 'stack', levels: DISTANCES.map((distance) => DISTANCE_LABELS[distance]), rows: byPeriod(moves, ({ period }) => period).map(([period, list]) => ({
      key: String(period ?? 'none'), label: nameOf(period), total: list.length,
      cells: DISTANCES.map((distance) => {
        const some = list.filter((move) => move.distance === distance)
        return cell(`${period ?? 'none'}|${distance}`, `${DISTANCE_LABELS[distance]} · ${nameOf(period)}`, some.length, ids(some), noun)
      }),
    })) },
  }
}
const generationLabel = (generation: number | undefined) => (generation === undefined ? 'Hors ancêtres directs' : `Génération ${generation}`)

const KM_LABELS = ['Même commune', 'Moins de 10 km', '10 à 50 km', '50 à 200 km', '200 km ou plus']
const KM_SHORTS = ['Même', '< 10', '10–50', '50–200', '200+']
/** Distances à vol d'oiseau. `trips` est absent tant que la liste des communes n'est pas lue. */
function kilometersView(trips: Trips | undefined, noun: Cell['noun'], view: Pick<View, 'title' | 'help'>): View {
  const { cells, cell } = sheet()
  if (!trips) return { ...view, help: 'Lecture de la liste des communes…', cells, figures: [], excluded: [], body: { kind: 'bars', unit: noun, bars: [] } }
  const list = trips.trips.toSorted((a, b) => b.km - a.km)
  const summary = summarizeValues(list.map(({ km }) => km))
  const listed = (some: Trips['trips']) => () => some.map(({ ids, km }) => ({ ids, note: formatKm(km) }))
  const longest = list[0]
  return {
    ...view, cells,
    figures: summary && longest ? [
      { label: 'Médiane', value: formatKm(summary.median), count: summary.count, detail: plural(summary.count, noun), cell: cell('all', view.title, list.length, listed(list), noun) },
      { label: 'Plus grande distance', value: formatKm(longest.km), count: summary.count, detail: '', cell: cell('longest', `${view.title} · la plus grande`, 1, listed([longest]), noun) },
    ] : [],
    body: { kind: 'bars', unit: noun, bars: summary ? KM_CLASSES.map((limit, rank) => {
      const some = list.filter(({ km }) => km < limit && km >= (KM_CLASSES[rank - 1] ?? 0))
      return { label: KM_LABELS[rank]!, short: KM_SHORTS[rank]!, cell: cell(`km-${rank}`, `${view.title} · ${KM_LABELS[rank]!.toLowerCase()}`, some.length, listed(some), noun) }
    }) : [] },
    excluded: [
      cell('rough', 'Avec un lieu approximatif', trips.rough.length, all(trips.rough), noun),
      cell('unknown', 'Avec un lieu absent ou non reconnu', trips.unknown.length, all(trips.unknown), noun),
    ],
  }
}

// Calendrier

const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const SEASON_TITLES: Record<SeasonEvent, string> = { birth: 'Naissances par mois', marriage: 'Mariages par mois', death: 'Décès par mois' }
const seasonView = (kind: SeasonEvent) => ({ selection }: Source): View => {
  const { cells, cell } = sheet()
  const { months, vague } = seasonOf(selection, kind)
  const noun = kind === 'marriage' ? 'couple' : 'personne'
  const bars = MONTHS.map((label, rank) => ({ label, short: label.charAt(0), cell: cell(`month-${rank + 1}`, `${SEASON_TITLES[kind].split(' ')[0]} · ${label.toLowerCase()}`, months[rank]!.length, all(months[rank]!), noun) }))
  const total = months.reduce((sum, { length }) => sum + length, 0)
  const highest = Math.max(...bars.map((bar) => bar.cell.count))
  const tops = bars.filter((bar) => bar.cell.count === highest)
  return {
    title: SEASON_TITLES[kind], help: { birth: 'Le baptême tient la place d’une naissance inconnue.', marriage: 'Chaque couple une fois.', death: 'L’inhumation tient la place d’un décès inconnu.' }[kind], cells,
    figures: total > 0 ? [
      { label: tops.length > 1 ? 'Mois les plus fréquents' : 'Mois le plus fréquent', value: tops.length > 2 ? `${tops.length} à égalité` : tops.map(({ label }, rank) => (rank > 0 ? label.toLowerCase() : label)).join(' et '), count: total, detail: `${percent(highest * tops.length, total)} de ${plural(total, 'date')}`, cell: tops.length === 1 ? tops[0]!.cell : undefined },
    ] : [],
    body: { kind: 'bars', unit: noun, bars: total > 0 ? bars : [] },
    excluded: [cell('vague', 'Sans mois connu', vague.length, all(vague), noun)],
  }
}

// Recherche

function completenessView({ selection, ancestors, statusesOf, side }: Source): View {
  const { cells, cell } = sheet()
  const rows = completenessByGeneration(selection, ancestors, statusesOf, side)
  const hasPlaces = rows.some(({ places }) => places)
  const totals = { complete: 0, all: 0 }
  const body = rows.map(({ generation, ids, places, fields }) => {
    const label = ancestors ? generationLabel(generation) : 'Toutes'
    return {
      key: String(generation ?? 'none'), label,
      cells: [
        ...(hasPlaces ? [places && {
          cell: cell(`${generation}|found`, `${label} · trouvés`, ids.length, one(ids)), text: percent(places.found, places.expected), heat: places.found / places.expected, hint: `${formatNumber(places.found)} sur ${formatNumber(places.expected)}`,
        }] : []),
        ...COMPLETENESS_FIELDS.map((field): GridCell | undefined => {
          const { missing, vague, complete } = fields[field]
          const count = missing.length + vague.length + complete.length
          if (count === 0) return undefined
          totals.complete += complete.length
          totals.all += count
          // Ce qui reste à chercher d'abord.
          const entries = () => (['missing', 'vague', 'complete'] as const).flatMap((state) => fields[field][state].map((id) => ({ ids: [id], note: STATE_LABELS[state] })))
          return { cell: cell(`${generation ?? 'none'}|${field}`, `${FIELD_LABELS[field]} · ${label}`, count, entries), text: percent(complete.length, count), heat: complete.length / count, hint: `${formatNumber(complete.length)} sur ${formatNumber(count)}` }
        }),
      ],
    }
  })
  return {
    title: 'Complétude par génération', help: `Part des informations complètes, au jour près pour une date, avec les règles de l’onglet Lacunes. Ce qui est sans objet ou ignoré ne compte pas.${hasPlaces ? ' « Trouvés » compare aux 2 parents, 4 grands-parents, 8 arrière-grands-parents possibles.' : ''}`, cells, excluded: [],
    figures: totals.all > 0 ? [share('Informations complètes', totals.complete, totals.all, 'information')] : [],
    body: { kind: 'grid', label: 'Tableau de la complétude par génération', columns: [...(hasPlaces ? [{ key: 'found', label: 'Trouvés' }] : []), ...COMPLETENESS_FIELDS.map((field) => ({ key: field, label: FIELD_LABELS[field] }))], rows: body },
  }
}

function sourcesView({ selection }: Source): View {
  const { cells, cell } = sheet()
  const facts = provenFacts(selection)
  const labels: Record<SeasonEvent, string> = { birth: 'Naissances', marriage: 'Mariages', death: 'Décès' }
  const rows = SEASON_EVENTS.map((kind) => {
    const [noun, { known, same }] = [kind === 'marriage' ? 'couple' as const : 'personne' as const, facts[kind]]
    const missing = new Set(known)
    for (const ids of same) missing.delete(ids)
    const entries = () => [...[...missing].map((ids) => ({ ids, note: 'Sans source' })), ...same.map((ids) => ({ ids, note: 'Avec une source' }))]
    return { key: kind, label: labels[kind], same: cell(`${kind}|same`, `${labels[kind]} avec une source`, same.length, all(same), noun), known: cell(`${kind}|known`, `${labels[kind]} connus`.replace('Naissances connus', 'Naissances connues'), known.length, entries, noun) }
  })
  const [same, known] = [rows.reduce((sum, row) => sum + row.same.count, 0), rows.reduce((sum, row) => sum + row.known.count, 0)]
  return {
    title: 'Faits avec une source', help: 'Naissances, mariages et décès connus auxquels le fichier attache une source ou une image. Leur contenu n’est pas vérifié.', cells, excluded: [],
    figures: known > 0 ? [share('Avec une source', same, known, 'fait')] : [], body: { kind: 'shares', rows: rows.filter((row) => row.known.count > 0) },
  }
}

export const VIEWS = {
  jobs: (source: Source): View => ({
    title: 'Métiers les plus fréquents', help: '« Journalier » et « journalière » comptent ensemble. Une personne qui a eu deux métiers compte dans chacun.',
    ...ranking(groupJobs(source.selection), 'Métier', 'métiers', (key) => jobTexts(source, key)),
  }),
  'job-grid': jobGrid,
  handovers,
  children: childrenView,
  intervals: intervalsView,
  mortality: mortalityView,
  unions: unionsView,
  birthplaces: ({ selection, tree }: Source): View => ({
    title: 'Communes de naissance', help: 'La première partie du lieu de naissance. Deux communes de même nom comptent ensemble.',
    ...ranking(birthplaces(selection), 'Commune', 'communes', () => (id) => tree.places[tree.personOf.get(id)!.birth!.place!]!),
  }),
  'couple-distance': ({ selection }: Source) => movesView(coupleDistances(selection), 'couple', periodLabel, {
    title: 'Naissances des deux conjoints', help: 'Lieux de naissance des conjoints, par siècle de mariage, d’après les noms des lieux.',
  }),
  moves: ({ selection, ancestors }: Source) => movesView(parentDistances(selection, ancestors), 'personne', (generation) => (ancestors ? generationLabel(generation) : 'Tout l’arbre'), {
    title: 'Mobilité par génération', help: 'Lieu de naissance d’une personne, comparé à celui de son père ou de sa mère, le plus proche des deux.',
  }),
  'couple-km': ({ selection, placeOf }: Source) => kilometersView(placeOf && coupleTrips(selection, placeOf), 'couple', {
    title: 'Distance entre les conjoints', help: 'À vol d’oiseau, entre leurs communes de naissance.',
  }),
  'moves-km': ({ selection, placeOf }: Source) => kilometersView(placeOf && parentTrips(selection, placeOf), 'personne', {
    title: 'Distance avec les parents', help: 'À vol d’oiseau, entre la naissance d’une personne et celle de son père ou de sa mère, le plus proche des deux.',
  }),
  surnames: ({ selection }: Source): View => ({
    title: 'Noms de famille', help: 'Seuls les accents et les majuscules sont ignorés : deux orthographes sont deux noms.', ...ranking(groupSurnames(selection), 'Nom', 'noms'),
  }),
  'first-names': ({ selection, tree }: Source): View => ({
    title: 'Prénoms', help: 'Premier prénom de chaque personne.', ...ranking(groupFirstNames(selection), 'Prénom', 'prénoms', () => (id) => tree.personOf.get(id)!.given),
  }),
  'first-name-grid': ({ selection }: Source): View => {
    const groups = groupFirstNames(selection)
    const labels = new Map(groups.map(({ key, label }) => [key, label]))
    return {
      title: 'Prénoms par siècle', help: 'Siècle de naissance, pour les prénoms les plus donnés.',
      ...crossed(crossFirstNames(selection, groups, GRID_ROWS), 'Tableau des prénoms par siècle', (key) => (key === OTHERS ? 'Autres prénoms' : labels.get(key)!), (key) => columnLabel('century', key, selection.facts)),
    }
  },
  namesakes: firstNameHandovers,
  'birth-months': seasonView('birth'),
  'marriage-months': seasonView('marriage'),
  'death-months': seasonView('death'),
  completeness: completenessView,
  sources: sourcesView,
} satisfies Record<string, (source: Source) => View>
export type ViewId = keyof typeof VIEWS

/** Cadres de chaque thème. Les âges ont le leur, avec hommes et femmes empilés. */
export const THEME_VIEWS: Record<Theme, readonly ViewId[]> = {
  jobs: ['jobs', 'job-grid', 'handovers'],
  ages: [],
  families: ['children', 'intervals', 'mortality', 'unions'],
  places: ['birthplaces', 'couple-distance', 'moves', 'couple-km', 'moves-km'],
  names: ['surnames', 'first-names', 'first-name-grid', 'namesakes'],
  calendar: ['birth-months', 'marriage-months', 'death-months'],
  research: ['completeness', 'sources'],
}
/** Cadres trop larges pour une demi-page. */
export const WIDE_VIEWS: readonly ViewId[] = ['completeness', 'birthplaces']

// Chiffres clés

export function jobFigures(source: Source): Figure[] {
  const { selection } = source
  const { cell } = sheet()
  const workers = selection.people.flatMap(({ id, jobs }) => (jobs.length > 0 ? [id] : []))
  const jobless = selection.people.flatMap(({ id, isJobless }) => (isJobless ? [id] : []))
  const total = selection.people.length
  return [
    { label: 'Personnes au métier connu', value: formatNumber(workers.length), count: total, detail: `${percent(workers.length, total)} de la sélection`, cell: cell('known', 'Avec un métier connu', workers.length, one(workers, jobTexts(source))) },
    { label: 'Métiers différents', value: formatNumber(groupJobs(selection).length), count: workers.length, detail: '' },
    ...handovers(source).figures,
    { label: 'Personnes sans profession', value: formatNumber(jobless.length), count: total, detail: 'd’après le fichier', cell: cell('jobless', 'Sans profession, d’après le fichier', jobless.length, one(jobless)) },
  ]
}

/** Chiffres d'un thème, dans le même ordre pour deux sélections. Une valeur impossible à calculer est absente. */
export function themeFigures(theme: Theme, source: Source): { title: string; figures: Figure[] }[] {
  if (theme === 'jobs') return [{ title: 'Métiers', figures: jobFigures(source) }]
  if (theme === 'ages') {
    return AGE_MEASURES.map((measure) => {
      const summary = summarize(ageStatistics(source.selection, measure, source.includesVague).samples)
      return { title: MEASURES[measure].title, figures: summary ? [{ label: 'Médiane', value: years(summary.median), count: summary.count, detail: plural(summary.count, measure === 'gap' ? 'couple' : 'personne') }] : [] }
    })
  }
  return THEME_VIEWS[theme].map((id) => {
    const { title, figures, body } = VIEWS[id](source)
    const [first] = body.kind === 'rank' ? body.rows : []
    // Un classement se résume à son premier.
    return { title, figures: first ? [{ label: 'En tête', value: first.label, count: first.cell.count, detail: plural(first.cell.count, 'personne') }] : figures }
  })
}

/** Les mêmes chiffres pour deux sélections, l'un à côté de l'autre. */
export function comparisonRows(theme: Theme, first: Source, second: Source): { key: string; title: string; values: (Figure | undefined)[] }[] {
  const others = themeFigures(theme, second)
  return themeFigures(theme, first).flatMap(({ title, figures }, rank) => {
    const sides = [figures, others[rank]!.figures]
    const labels = [...new Set(sides.flat().map(({ label }) => label))]
    return labels.map((label) => ({
      key: `${title}.${label}`, title: labels.length > 1 || label !== 'Médiane' ? `${title} : ${label.charAt(0).toLowerCase()}${label.slice(1)}` : `${title}, médiane`,
      values: sides.map((list) => list.find((figure) => figure.label === label)),
    }))
  })
}

/** Personnes derrière un nombre, d'après l'adresse. undefined si elle ne désigne rien. */
export function readList(key: string, source: Source): PeopleList | undefined {
  const [kind = '', ...rest] = key.split('|')
  if (kind === 'age') return readAgeList(rest, source)
  const cell = kind === 'figure' ? jobFigures(source).find((figure) => figure.cell?.key === rest.join('|'))?.cell : Object.hasOwn(VIEWS, kind) ? VIEWS[kind as ViewId](source).cells.get(rest.join('|')) : undefined
  return cell && { title: cell.title, noun: cell.noun, entries: cell.entries() }
}
