import { ageView } from '../statistics/age-view.ts'
import { ancestorsOf, directAncestors } from '../tree/ancestors.ts'
import { lowerFirst } from '../tree/kinship.ts'
import { assess } from '../research/missing.ts'
import { displayName } from '../text/names.ts'
import { formatNumber, plural } from '../text/numbers.ts'
import type { PlaceOf } from '../statistics/place-statistics.ts'
import { describeAncestors, describePeople, describeScope, describeStatistics } from './print-selection.ts'
import type { WholeTreeSetup } from './print-missing.ts'
import type { PrintInput } from './print-sheet.ts'
import { breakable, type PrintedCard, type PrintedChart, type PrintedDocument, type PrintedFigure, type PrintedTable, type PrintedTheme, type StatisticsSubject } from './print.ts'
import {
  EXCLUSION_LABELS, LONGEVITY, MEASURES, peopleOrCouples, secondSource, siblingSelection, SMALL_COUNT, THEME_LABELS, years, type Source, type Theme,
} from '../statistics/stat-source.ts'
import { comparisonRows, jobFigures, THEME_VIEWS, VIEWS, WIDE_VIEWS, type Body, type Cell, type Figure, type ViewId } from '../statistics/stat-views.ts'
import { AGE_MEASURES, jobLineage, readFacts, selectPeople, type AgeMeasure } from '../statistics/statistics.ts'

/** Un classement imprimé s'arrête là : la suite compte peu, et reste à l'écran. */
const MOST_RANKS = 20
/** Un classement tient dans une demi-page. */
const NARROW_WORD = 12

const printFigure = ({ label, value, count, detail }: Figure): PrintedFigure => ({ label, value: breakable(value), detail, ...(count < SMALL_COUNT && { isSmall: true }) })
const excludedText = (parts: readonly string[]) => (parts.length > 0 ? { excluded: `Non comptés : ${parts.join(', ')}.` } : {})
const countsOf = (cells: readonly Cell[]) => cells.map(({ count }) => count)

function printBody(body: Body): PrintedChart | undefined {
  if (body.kind === 'bars') {
    return body.bars.length === 0 ? undefined : {
      kind: 'columns', levels: [], bars: body.bars.map(({ label, short, cell }) => ({ name: short ?? label, total: cell.count, parts: [cell.count] })),
    }
  }
  if (body.rows.length === 0) return undefined
  switch (body.kind) {
    case 'rank': {
      const rest = body.rows.length - MOST_RANKS
      return { kind: 'ranks', rows: body.rows.slice(0, MOST_RANKS).map(({ label, cell }) => ({ label: breakable(label, NARROW_WORD), count: cell.count })), ...(rest > 0 && { more: `Et ${formatNumber(rest)} ${body.more} de plus, à lire dans l’appli.` }) }
    }
    case 'grid': return {
      kind: 'grid', columns: body.columns.map(({ label }) => breakable(label, NARROW_WORD)),
      rows: body.rows.map(({ label, cells }) => ({ label: breakable(label, NARROW_WORD), cells: cells.map((cell) => (cell ? { text: cell.text, heat: cell.heat } : null)) })),
    }
    case 'stack': return {
      kind: 'stack', levels: [...body.levels],
      rows: body.rows.map(({ label, total, cells }) => ({ label, total: plural(total, cells[0]!.noun), isSmall: total < SMALL_COUNT, parts: countsOf(cells) })),
    }
    case 'shares': return { kind: 'shares', rows: body.rows.map(({ label, same, known }) => ({ label, count: same.count, known: known.count })) }
  }
}

/** Seulement le titre si le cadre est vide. */
function printView(id: ViewId, source: Source): PrintedCard | string {
  const { title, help, figures, warning, body, periods, excluded } = VIEWS[id](source)
  const chart = printBody(body)
  if (!chart) return title
  return {
    title, help, isWide: WIDE_VIEWS.includes(id) || body.kind === 'grid', figures: figures.map(printFigure), ...(warning && { warning }), chart,
    tables: periods && periods.rows.length > 0 ? [{ title: periods.title, rows: periods.rows.map(({ label, value, cell }) => [label, `${value} (${formatNumber(cell.count)})`]) }] : [],
    ...excludedText(excluded.filter(({ count }) => count > 0).map(({ title: reason, count }) => `${formatNumber(count)} ${lowerFirst(reason)}`)),
  }
}

function printAge(measure: AgeMeasure, source: Source): PrintedCard | string {
  const { title, help } = MEASURES[measure]
  const isAncestors = measure === 'death' && source.isAncestorsOnly
  const { summary, longevity, labels, groups, bins, columns, centuries, exclusions } = ageView(measure, source.selection, source.includesVague, isAncestors ? siblingSelection(source) : undefined)
  if (!summary) return title
  const isSmall = summary.count < SMALL_COUNT && { isSmall: true }
  const age = (one: typeof summary | undefined) => (one ? `${years(one.median)} (${formatNumber(one.count)})` : '–')
  const tables: PrintedTable[] = [
    ...(longevity.length > 0 ? [{ title: 'Longévité comparée, en médiane', rows: longevity.map((row) => [row.label, age(row.summary)]) }] : []),
    {
      title: `Médiane par siècle ${measure === 'gap' ? 'de mariage' : 'de naissance'}`, rows: centuries.map(({ label, cells }) => [label, ...cells.map((cell) => age(cell.summary))]),
      ...(columns.length > 1 && { head: ['Siècle', ...columns.map((group) => (group ? labels[group] : 'Ensemble'))] }),
    },
  ]
  return {
    title, help, isWide: true, tables, ...(isAncestors && { warning: LONGEVITY }),
    figures: [
      { label: 'Médiane', value: years(summary.median), detail: '', ...isSmall }, { label: 'Moyenne', value: years(summary.mean, 1), detail: '', ...isSmall },
      { label: 'Effectif', value: peopleOrCouples(measure, summary.count), detail: '', ...isSmall },
    ],
    chart: { kind: 'columns', levels: groups.length > 1 ? groups.map((group) => labels[group]) : [], bars: bins.map(({ from, to, total, counts }) => ({ name: `${from}–${to}`, total, parts: groups.map((group) => counts[group]) })) },
    ...excludedText(exclusions.map(({ kind, count }) => `${formatNumber(count)} pour ${EXCLUSION_LABELS[kind]}`)),
  }
}

/** Métiers de père en père et de mère en mère, depuis l'individu racine. */
function printLineage({ tree, ancestors }: Source): PrintedCard | undefined {
  if (!ancestors) return undefined
  const tableOf = (line: 'father' | 'mother', title: string): PrintedTable => ({
    title, rows: jobLineage(tree, ancestors.rootId, line).map(({ id, texts, isInherited }) => [
      breakable([displayName(tree.personOf.get(id)), tree.personOf.get(id)?.life].filter(Boolean).join(', ')),
      breakable(texts.join(', ') || 'Métier inconnu') + (isInherited ? (line === 'father' ? ', comme son père' : ', comme sa mère') : ''),
    ]),
  })
  return {
    title: 'Au fil d’une lignée', help: 'Les métiers en remontant depuis l’individu racine, tels qu’écrits dans le fichier. Les filtres ne changent pas cette liste.', isWide: true, figures: [],
    tables: [tableOf('father', 'De père en père'), tableOf('mother', 'De mère en mère')],
  }
}

function printTheme(theme: Theme, source: Source): PrintedTheme {
  const made = theme === 'ages' ? AGE_MEASURES.map((measure) => printAge(measure, source)) : THEME_VIEWS[theme].map((id) => printView(id, source))
  const cards = made.filter((one) => typeof one !== 'string')
  const empty = made.filter((one) => typeof one === 'string')
  if (theme === 'jobs') {
    // Les chiffres clés de l'écran sont au-dessus des cadres : ici, avec le premier.
    if (cards[0]) cards[0] = { ...cards[0], figures: jobFigures(source).filter(({ label }) => label !== 'Métier d’un parent repris').map(printFigure) }
    const line = printLineage(source)
    if (line) cards.push(line)
  }
  return { title: THEME_LABELS[theme], cards, ...(empty.length > 0 && { empty: `Rien à calculer pour : ${empty.join(', ')}.` }) }
}

/** Statistiques imprimées : les mêmes cadres et les mêmes nombres que l'écran, sans les listes de personnes. */
export function prepareStatistics(
  { tree, rootId }: Pick<PrintInput, 'tree' | 'rootId'>, { themes, filter, kept, axis, isVague, comparison }: StatisticsSubject, { today, name, placeOf }: WholeTreeSetup & { placeOf?: PlaceOf | undefined },
): PrintedDocument {
  const ancestors = rootId === null ? undefined : ancestorsOf(tree, rootId)
  const shown = kept && ancestors ? directAncestors(ancestors, kept) : undefined
  const first: Source = {
    tree, selection: selectPeople(readFacts(tree), filter, shown && ((id) => shown.has(id))), filter, ancestors, side: shown && kept?.side, isAncestorsOnly: shown !== undefined,
    statusesOf: assess(tree, today), today, axis, includesVague: isVague === true, placeOf,
  }
  const second = comparison && secondSource(first, comparison)
  const count = ({ selection: { people } }: Source) => plural(people.length, 'personne')
  const own = [...describeAncestors(shown && kept), ...describeStatistics(filter)]
  const others = comparison ? [...(comparison.scope === 'same' ? describeAncestors(shown && kept) : describeScope(second!.ancestors ? comparison.scope : 'all')), ...describeStatistics(comparison)] : []
  const details = [
    ...(second ? [`A : ${describePeople(count(first), own)}`, `B : ${describePeople(count(second), others)}`] : [describePeople(count(first), own)]),
    ...(isVague && themes.includes('ages') ? ['Les dates imprécises sont comptées dans les âges.'] : []),
    ...(tree.people.some(({ isHidden }) => isHidden) ? ['Les personnes vivantes masquées ne sont pas comptées.'] : []),
  ].map((text) => breakable(text))
  return {
    kind: 'statistics', title: 'Statistiques', subtitle: breakable(name), sources: [], images: [], details,
    themes: themes.map((theme): PrintedTheme => (second
      ? { title: THEME_LABELS[theme], cards: [], comparison: comparisonRows(theme, first, second).map(({ title, values }) => ({ label: title, values: values.map((figure) => (figure ? printFigure(figure) : null)) })) }
      : printTheme(theme, first))),
  }
}
