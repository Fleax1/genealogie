import { siteOf, SITES_CHECKED_ON, type ArchiveSite } from './archive-sites.ts'
import { communeLink, type CommuneLink } from './commune-links.ts'
import { jdnToGregorian } from '../dates/calendars.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { archivesOf } from '../places/french-areas.ts'
import { areaNear, countryLabel, locate, placeKey, type Gazetteer } from '../places/gazetteer.ts'
import { missingActs, placeOfAct, type MissingAct } from './missing-acts.ts'
import { PERIOD_FIELDS } from '../tree/periods.ts'
import { PUBLIC_AFTER_YEARS, type ActSource } from './research.ts'
import { communeOf } from '../statistics/statistics.ts'

/**
 * Où chercher : les actes à trouver, rangés par site d'archives en ligne puis par commune.
 * Quels actes manquent : core/research/missing-acts.ts. Les adresses : core/research/archive-sites.ts. Chaque ligne garde son arbre.
 */

/**
 * « online » : ses registres se lisent en ligne. « closed » : son site est coupé en ce moment. « offline » : aucun site connu.
 * « townhall » : acte trop récent pour être en ligne. « unplaced » : commune connue, département inconnu. « nowhere » : aucune commune.
 */
export const REPOSITORY_KINDS = ['online', 'closed', 'townhall', 'offline', 'unplaced', 'nowhere'] as const
export type RepositoryKind = (typeof REPOSITORY_KINDS)[number]
export interface Repository {
  /** « FR-76 », « BE », « mairies »… */
  key: string
  kind: RepositoryKind
  title: string
  site?: ArchiveSite
}
export interface Stop {
  repository: Repository
  /** Vide si le lieu n'en nomme pas. */
  commune: string
}

const TOWN_HALLS: Repository = { key: 'mairies', kind: 'townhall', title: 'Mairies, pas en ligne' }
const UNPLACED: Repository = { key: 'a-preciser', kind: 'unplaced', title: 'Département à préciser' }
const NOWHERE: Repository = { key: 'sans-lieu', kind: 'nowhere', title: 'Lieu inconnu' }

const HELP: Record<RepositoryKind, string> = {
  online: '',
  closed: '',
  townhall: `Des actes de moins de ${PUBLIC_AFTER_YEARS} ans, en général absents des sites d’archives. Ils se demandent à la mairie de la commune, souvent depuis son site.`,
  offline: 'L’appli ne connaît pas de site officiel où lire ces registres en ligne.',
  unplaced: 'L’appli ne sait pas de quel département dépendent ces communes. Place-les sur la carte de leur arbre, ou écris leur département dans la fiche.',
  nowhere: 'Rien ne dit encore dans quelle commune chercher ces actes.',
}
/** Ce qu'il faut savoir avant de chercher à cet endroit. Vide s'il n'y a rien à en dire. */
export const repositoryHelp = ({ kind, site }: Repository): string =>
  site?.isClosed ? `${site.note} Constaté le ${SITES_CHECKED_ON}.` : site?.note ?? HELP[kind]

/** Années que le site annonce en ligne. Vide si rien ne s'y lit aujourd'hui. */
export const yearsOnline = ({ kind, site }: Repository): string =>
  kind !== 'online' ? '' : site?.years ?? 'L’appli ne connaît pas les années en ligne sur ce site.'

function repositoryAt(key: string, title: string): Repository {
  const site = siteOf(key)
  return { key, title, kind: !site ? 'offline' : site.isClosed ? 'closed' : 'online', ...(site && { site }) }
}

/** Au-delà, une position posée sur la carte ne désigne plus une commune. */
const NEAR_KM = 15

/** Trouve le site de chaque lieu d'un arbre. Entre deux départements possibles, l'appli ne choisit pas. */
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
    if (!isFrench) return { commune, repository: repositoryAt(located!.country!, `Archives : ${countryLabel(located!.country!)}`) }
    const code = located?.area ?? (mark && !mark.isApproximate && france ? areaNear(france, mark.at, NEAR_KM) : undefined)
    const name = code && names.get(code)
    if (name) return { commune, repository: repositoryAt(`FR-${code}`, archivesOf(code, name)) }
    return { commune, repository: commune ? UNPLACED : NOWHERE }
  }

  /** `isRecent` : l'acte est trop récent pour être en ligne en France. */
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

/** Un décès devient public plus tôt, mais les sites ne le montrent pas pour autant. Il n'est récent que si toute sa période l'est. */
const isRecentAct = ({ act: { isRecent, field, years } }: MissingAct, today: number) =>
  isRecent === true || (field === 'death' && years?.from !== undefined && years.from > jdnToGregorian(today).year - PUBLIC_AFTER_YEARS)

/** Actes à chercher d'un arbre, chacun avec son site. Ceux que le journal a fermés n'y sont plus. */
export const roadmapRows = (treeId: number, source: ActSource, ids: Iterable<number>, find: RepositoryFinder): RoadmapRow[] =>
  missingActs(source, ids).filter(({ isSearched }) => !isSearched).map((row) => ({ ...row, treeId, ...find(placeOfAct(row.act), isRecentAct(row, source.today)) }))

export interface RoadmapCommune {
  key: string
  /** Vide si aucune commune n'est connue. */
  title: string
  /** Ses registres sur le site d'archives, si une adresse directe existe. */
  link?: CommuneLink
  rows: RoadmapRow[]
}
export interface RoadmapStop {
  repository: Repository
  count: number
  communes: RoadmapCommune[]
}

/** Sites où une recherche est possible aujourd'hui. */
export const countSites = (stops: readonly RoadmapStop[]): number => stops.filter(({ repository: { kind } }) => kind === 'online').length

const yearOf = ({ act: { years } }: RoadmapRow) => years?.from ?? years?.to ?? Infinity
const byRegister = (a: RoadmapRow, b: RoadmapRow) => {
  const [one, other] = [yearOf(a), yearOf(b)]
  return PERIOD_FIELDS.indexOf(a.act.field) - PERIOD_FIELDS.indexOf(b.act.field) || (one === other ? 0 : one - other)
}

/** Les sites ouverts d'abord, celui où il y a le plus à chercher en tête, et de même pour ses communes. Dans une commune, l'ordre des registres. */
export function buildRoadmap(rows: readonly RoadmapRow[]): RoadmapStop[] {
  const stops = new Map<string, { repository: Repository; communes: Map<string, RoadmapCommune> }>()
  for (const row of rows) {
    let stop = stops.get(row.repository.key)
    if (!stop) stops.set(row.repository.key, (stop = { repository: row.repository, communes: new Map() }))
    const key = placeKey(row.commune)
    const commune = stop.communes.get(key)
    if (commune) commune.rows.push(row)
    else {
      const link = row.repository.kind === 'online' ? communeLink(row.repository.key, row.commune) : undefined
      stop.communes.set(key, { key, title: row.commune, ...(link && { link }), rows: [row] })
    }
  }
  return [...stops.values()].map(({ repository, communes }): RoadmapStop => {
    const list = [...communes.values()].sort((a, b) => Number(a.title === '') - Number(b.title === '') || b.rows.length - a.rows.length || a.title.localeCompare(b.title, 'fr'))
    for (const { rows: own } of list) own.sort(byRegister)
    return { repository, communes: list, count: list.reduce((sum, { rows: own }) => sum + own.length, 0) }
  }).sort((a, b) => REPOSITORY_KINDS.indexOf(a.repository.kind) - REPOSITORY_KINDS.indexOf(b.repository.kind) || b.count - a.count || a.repository.title.localeCompare(b.repository.title, 'fr'))
}
