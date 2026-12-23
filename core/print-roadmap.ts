import { ancestorsOf, parentageOf } from './ancestors.ts'
import type { TreeIndex } from './compact.ts'
import type { Gazetteer } from './gazetteer.ts'
import { checkJournal, READING_RESULT_LABELS, readingTitle, type Reading } from './journal.ts'
import { lowerFirst } from './kinship.ts'
import { assess } from './missing.ts'
import { emptyActFilter, filterActs, type ActFilter } from './missing-acts.ts'
import { displayName, UNNAMED } from './names.ts'
import { formatNumber, plural } from './numbers.ts'
import { PERIOD_FIELDS, searchPeriods, type PeriodField } from './periods.ts'
import { MAX_ROWS } from './print-missing.ts'
import { breakable, HOME_PAPERS, PrintError, TEXT_SIZES, THEMES, type PrintedDocument, type PrintedErrand, type PrintRequest } from './print.ts'
import { buildRoadmap, countRepositories, REPOSITORY_HELP, repositoryFinder, roadmapRows, type RoadmapRow } from './roadmap.ts'

/** Feuille de route à emporter. Elle réunit plusieurs arbres de la même personne : chaque ligne dit le sien. */

export interface RoadmapFilter extends Pick<ActFilter, 'text' | 'field'> {
  /** Seulement les ancêtres directs de la racine de chaque arbre. */
  isDirect?: true
}
export interface RoadmapSubject extends RoadmapFilter {
  treeIds: number[]
  /** Un seul dépôt. Absent : tous. */
  repository?: string
}
export interface RoadmapRequest extends Pick<PrintRequest, 'theme' | 'paper' | 'textSize'> {
  subject: RoadmapSubject
}
export const MAX_TREES = 50

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isOneOf = <T>(list: readonly T[], value: unknown): value is T => list.includes(value as T)

/** undefined si la demande n'a pas la bonne forme. */
export function readRoadmapRequest(value: unknown): RoadmapRequest | undefined {
  if (!isObject(value) || !isObject(value.subject)) return undefined
  const { subject: { treeIds, text, field, isDirect, repository }, paper, theme, textSize } = value
  if (!Array.isArray(treeIds) || treeIds.length === 0 || treeIds.length > MAX_TREES || !treeIds.every((id) => Number.isSafeInteger(id))) return undefined
  if (typeof text !== 'string' || text.length > 200 || !isOneOf([...PERIOD_FIELDS, 'all'] as const, field)) return undefined
  if (repository !== undefined && (typeof repository !== 'string' || repository.length > 20)) return undefined
  if (!isOneOf(HOME_PAPERS, paper) || !isOneOf(THEMES, theme) || typeof textSize !== 'string' || !Object.hasOwn(TEXT_SIZES, textSize)) return undefined
  return {
    paper, theme, textSize: textSize as RoadmapRequest['textSize'],
    subject: { treeIds: [...new Set(treeIds as number[])], text, field, ...(isDirect === true && { isDirect }), ...(repository !== undefined && { repository }) },
  }
}

export interface RoadmapTree {
  treeId: number
  name: string
  rootId: number | null
  tree: TreeIndex
  readings: readonly Reading[]
}

const FIELDS: Record<PeriodField, string> = { birth: 'naissances et baptêmes', marriage: 'mariages', death: 'décès et sépultures' }
const SHOWN_READINGS = 3

function errandOf({ act, personIds, commune }: RoadmapRow, { tree, name }: RoadmapTree): PrintedErrand {
  const nameOf = (id: number) => displayName(tree.personOf.get(id))
  const parentage = act.field === 'birth' ? parentageOf(tree, personIds[0]!) : undefined
  const parents = [parentage?.father, parentage?.mother].flatMap((id) => (id === undefined || nameOf(id) === UNNAMED || parentage?.isAdoptive ? [] : [nameOf(id)]))
  const lines = [
    ...(parents.length > 0 ? [`Enfant de ${parents.join(' et ')}`] : []),
    ...(!act.where && act.hint ? [`Lieu inconnu, à essayer ici : ${[act.hint.label, ...act.hint.personIds.map(nameOf)].join(' ')}`] : []),
    // Un hameau, une paroisse ou une rue : la commune seule ne le dirait pas.
    ...(act.where && !act.where.startsWith(commune) ? [act.where] : []),
    ...(act.readings ?? []).slice(0, SHOWN_READINGS).map((reading) =>
      `${READING_RESULT_LABELS[reading.result]} : ${[lowerFirst(readingTitle(reading)), reading.callNumber, reading.views && `vues ${reading.views}`].filter(Boolean).join(', ')}`),
    ...(act.remaining ? [`Reste à lire : ${act.remaining}`] : []),
  ]
  return {
    act: act.label, ...(act.when && { when: act.when }), lines: lines.map((line) => breakable(line)), tree: breakable(name, 14),
    people: personIds.map((id) => ({ name: breakable(nameOf(id)), ...(tree.personOf.get(id)?.life && { life: tree.personOf.get(id)!.life! }) })),
  }
}

export function prepareRoadmap(trees: readonly RoadmapTree[], { text, field, isDirect, repository }: RoadmapSubject, { today, gazetteer }: { today: number; gazetteer: Gazetteer }, max = MAX_ROWS): PrintedDocument {
  const rows = trees.flatMap(({ treeId, tree, rootId, readings }) => {
    const statusesOf = assess(tree, today)
    const search = searchPeriods(tree, today)
    const direct = isDirect && (rootId === null ? [] : ancestorsOf(tree, rootId).numbers.keys())
    const own = roadmapRows(treeId, { tree, statusesOf, periodsOf: (id) => search(id, statusesOf(id)), today, checkJournal: checkJournal(readings) }, direct || tree.personOf.keys(), repositoryFinder(tree, gazetteer))
    return filterActs(own, tree, { ...emptyActFilter(), text, field })
  })
  const stops = buildRoadmap(rows.filter((row) => repository === undefined || row.repository.key === repository))
  const count = stops.reduce((sum, stop) => sum + stop.count, 0)
  if (count === 0) throw new PrintError('Aucun acte ne correspond à ces choix.')
  if (count > max) throw new PrintError(`Cette feuille compterait ${plural(count, 'acte')}. Choisis un seul dépôt ou un filtre : ${formatNumber(max)} actes au plus.`)
  const treeOf = new Map(trees.map((one) => [one.treeId, one]))
  const choices = [isDirect ? 'ancêtres directs' : '', field === 'all' ? '' : FIELDS[field], text.trim() && `« ${text.trim()} »`].filter(Boolean)
  return {
    kind: 'roadmap', title: repository === undefined ? 'Feuille de route' : stops[0]!.repository.title, subtitle: repository === undefined ? 'Recherche en archives' : 'Feuille de route', sources: [], images: [], hasTrees: trees.length > 1,
    details: [
      `${plural(count, 'acte')}, ${plural(countRepositories(stops), 'dépôt')}${choices.length > 0 ? ` : ${choices.join(', ')}` : ''}.`,
      `${trees.length > 1 ? 'Arbres' : 'Arbre'} : ${trees.map(({ name }) => name).join(', ')}.`,
    ].map((line) => breakable(line)),
    stops: stops.map((stop) => ({
      title: stop.repository.title, count: plural(stop.count, 'acte'), ...(REPOSITORY_HELP[stop.repository.kind] && { help: REPOSITORY_HELP[stop.repository.kind] }),
      communes: stop.communes.map(({ title, rows: own }) => ({ title: breakable(title || 'Commune inconnue'), count: plural(own.length, 'acte'), rows: own.map((row) => errandOf(row, treeOf.get(row.treeId)!)) })),
    })),
  }
}
