import type { TreeIndex } from './compact.ts'
import { archivesOf } from './french-areas.ts'
import { areaNear, countryLabel, locate, placeKey, type Gazetteer } from './gazetteer.ts'
import { missingActs, placeOfAct, type MissingAct } from './missing-acts.ts'
import { PERIOD_FIELDS } from './periods.ts'
import type { ActSource } from './research.ts'
import { communeOf } from './statistics.ts'

/**
 * Feuille de route : les actes à chercher de plusieurs arbres, rangés par dépôt d'archives puis par commune.
 * Quels actes manquent : core/missing-acts.ts. Ce fichier dit seulement où aller. Chaque ligne garde son arbre.
 */

/** « unplaced » : commune connue, département inconnu. « nowhere » : aucune commune. */
export type RepositoryKind = 'archives' | 'townhall' | 'unplaced' | 'nowhere'
export interface Repository {
  /** « FR-76 », « BE », « mairies »… Sert aussi dans l'adresse de la page. */
  key: string
  kind: RepositoryKind
  title: string
}
export interface Stop {
  repository: Repository
  /** Vide si le lieu n'en nomme pas. */
  commune: string
}

const TOWN_HALLS: Repository = { key: 'mairies', kind: 'townhall', title: 'Mairies' }
const UNPLACED: Repository = { key: 'a-preciser', kind: 'unplaced', title: 'Dépôt à préciser' }
const NOWHERE: Repository = { key: 'sans-lieu', kind: 'nowhere', title: 'Lieu inconnu' }

export const REPOSITORY_HELP: Record<RepositoryKind, string> = {
  archives: '',
  townhall: 'Des naissances et des mariages de moins de 75 ans : l’acte se demande à la mairie de la commune.',
  unplaced: 'L’appli ne sait pas de quel département dépendent ces communes. Place-les sur la carte de leur arbre, ou écris leur département dans la fiche.',
  nowhere: 'Rien ne dit encore dans quelle commune chercher ces actes.',
}

/** Au-delà, une position posée sur la carte ne désigne plus une commune. */
const NEAR_KM = 15

/** Range chaque lieu d'un arbre. Entre deux départements possibles, l'appli ne choisit pas. */
export function repositoryFinder({ places, positions }: Pick<TreeIndex, 'places' | 'positions'>, gazetteer: Gazetteer) {
  const ranks = new Map(places.map((place, rank) => [place, rank]))
  const france = gazetteer.countries.get('FR')
  const names = new Map(france?.areas.map(([code, name]) => [code, name]))
  const known = new Map<string, Stop>()

  function read(place: string): Stop {
    const located = locate(place, gazetteer)
    const mark = positions[ranks.get(place) ?? -1]
    const isFrench = !located?.country || located.country === 'FR'
    const isTown = located?.level === 'town'
    const commune = isTown && (located.area || !isFrench) ? located.name.split(', ')[0]!
      // « Eure, France » ne nomme pas de commune.
      : located && !isTown && placeKey(located.name) === placeKey(communeOf(place)) ? '' : communeOf(place)
    if (!isFrench) return { commune, repository: { key: located!.country!, kind: 'archives', title: `Archives : ${countryLabel(located!.country!)}` } }
    const code = located?.area ?? (mark && !mark.isApproximate && france ? areaNear(france, mark.at, NEAR_KM) : undefined)
    const name = code && names.get(code)
    if (name) return { commune, repository: { key: `FR-${code}`, kind: 'archives', title: archivesOf(code, name) } }
    return { commune, repository: commune ? UNPLACED : NOWHERE }
  }

  /** `isRecent` : l'acte n'est pas encore public en France. */
  return (place: string | undefined, isRecent = false): Stop => {
    if (!place) return { commune: '', repository: NOWHERE }
    let stop = known.get(place)
    if (!stop) known.set(place, (stop = read(place)))
    const { repository: { key, kind }, commune } = stop
    const isTownHall = isRecent && commune !== '' && (kind === 'unplaced' || key.startsWith('FR-'))
    return isTownHall ? { commune, repository: TOWN_HALLS } : stop
  }
}
export type RepositoryFinder = ReturnType<typeof repositoryFinder>

export interface RoadmapRow extends MissingAct, Stop {
  treeId: number
}

/** Actes à chercher d'un arbre, chacun avec son dépôt. Ceux que le journal a fermés n'y sont plus. */
export const roadmapRows = (treeId: number, source: ActSource, ids: Iterable<number>, find: RepositoryFinder): RoadmapRow[] =>
  missingActs(source, ids).filter(({ isSearched }) => !isSearched).map((row) => ({ ...row, treeId, ...find(placeOfAct(row.act), row.act.isRecent) }))

export interface RoadmapCommune {
  key: string
  /** Vide si aucune commune n'est connue. */
  title: string
  rows: RoadmapRow[]
}
export interface RoadmapStop {
  repository: Repository
  count: number
  communes: RoadmapCommune[]
}

/** Endroits où se rendre : un dépôt encore à préciser n'en est pas un. */
export const countRepositories = (stops: readonly RoadmapStop[]): number => stops.filter(({ repository: { kind } }) => kind === 'archives' || kind === 'townhall').length

const KINDS: readonly RepositoryKind[] = ['archives', 'townhall', 'unplaced', 'nowhere']
const yearOf = ({ act: { years } }: RoadmapRow) => years?.from ?? years?.to ?? Infinity
const byRegister = (a: RoadmapRow, b: RoadmapRow) => {
  const [one, other] = [yearOf(a), yearOf(b)]
  return PERIOD_FIELDS.indexOf(a.act.field) - PERIOD_FIELDS.indexOf(b.act.field) || (one === other ? 0 : one - other)
}

/** Le dépôt où il y a le plus à chercher d'abord, et de même pour ses communes. Dans une commune, l'ordre des registres. */
export function buildRoadmap(rows: readonly RoadmapRow[]): RoadmapStop[] {
  const stops = new Map<string, { repository: Repository; communes: Map<string, RoadmapCommune> }>()
  for (const row of rows) {
    let stop = stops.get(row.repository.key)
    if (!stop) stops.set(row.repository.key, (stop = { repository: row.repository, communes: new Map() }))
    const key = placeKey(row.commune)
    const commune = stop.communes.get(key)
    if (commune) commune.rows.push(row)
    else stop.communes.set(key, { key, title: row.commune, rows: [row] })
  }
  return [...stops.values()].map(({ repository, communes }): RoadmapStop => {
    const list = [...communes.values()].sort((a, b) => Number(a.title === '') - Number(b.title === '') || b.rows.length - a.rows.length || a.title.localeCompare(b.title, 'fr'))
    for (const { rows: own } of list) own.sort(byRegister)
    return { repository, communes: list, count: list.reduce((sum, { rows: own }) => sum + own.length, 0) }
  }).sort((a, b) => KINDS.indexOf(a.repository.kind) - KINDS.indexOf(b.repository.kind) || b.count - a.count || a.repository.title.localeCompare(b.repository.title, 'fr'))
}
