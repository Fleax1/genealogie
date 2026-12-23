import { ALGERIA, EURE, HAUT_RHIN, MADAGASCAR, REUNION } from './archive-communes.ts'
import { anomSearch } from './archive-sites.ts'
import { placeKey } from '../places/gazetteer.ts'

/**
 * Adresses qui ouvrent directement les registres d'une commune. Formes d'adresse essayées le 23 décembre 2026 : docs/avancement.md, lot 44.
 * Un site absent d'ici n'en a pas de connue : l'appli ouvre alors sa page de recherche.
 */
export interface CommuneLink {
  url?: string
  /** Le site a une liste de communes, et celle-ci n'y est pas sous ce nom. */
  isUnlisted?: true
}

interface DirectSearch {
  /** Noms écrits par le site. Sans eux, il accepte le nom tel quel. */
  names?: string
  /** Le site réunit les résultats de plusieurs noms. */
  url: (names: readonly string[]) => string
}

/** Eure et Haut-Rhin ont le même logiciel. */
const byForm = (host: string, form: string, suffix = '') => (names: readonly string[]) =>
  [`https://${host}/search/results?formUuid=${form}&sort=date_asc&mode=list`, ...names.map((name) => `0-controlledAccessGeographicName%5B%5D=${encodeURIComponent(name + suffix)}`)].join('&')

const SEARCHES: Record<string, DirectSearch> = {
  'FR-27': { names: EURE, url: byForm('archives.eure.fr', 'a3b9883f-0939-449a-bcbf-9de4c2d49b89', ' (Eure, France)') },
  'FR-68': { names: HAUT_RHIN, url: byForm('archives68.alsace.eu', 'f4ed0a71-fe36-42d4-81bd-780da14c2125') },
  'FR-76': { url: ([name]) => `https://www.archivesdepartementales76.net/archive/resultats/etatcivil/n:113?RECH_commune=${encodeURIComponent(articleLast(name!))}&arcfacfull=RECH_S&type=etatcivil` },
  'FR-974': { names: REUNION, url: (names) => anomSearch('REUNION', names) },
  DZ: { names: ALGERIA, url: (names) => anomSearch('ALGERIE', names) },
  MG: { names: MADAGASCAR, url: (names) => anomSearch('MADAGASCAR', names) },
}

/** La Seine-Maritime met l'article à la fin : « Havre (Le) ». */
const articleLast = (name: string) => name.replace(/^(Le|La|Les) (.+)$/, '$2 ($1)')

/** Ce que le site ajoute au nom : ancienne commune, hôpital, commune mixte (CM) ou de plein exercice (CPE). */
const ADDED = / \((?:ancienne|HOPITA)[^)]*\)$| +C(?:M|PE)$/
/** « Bergholtzzell » et « Bergholtz-Zell » se valent. */
const exactKey = (name: string) => placeKey(name.replace(ADDED, '')).replaceAll(' ', '')
const looseKey = (name: string) => placeKey(name.replace(ADDED, '')).replace(/^(?:les?|la|l) /, '').replaceAll(' ', '')

interface Names {
  exact: Map<string, string[]>
  loose: Map<string, string[]>
}
const known = new Map<string, Names>()

function namesOf(key: string, list: string): Names {
  let names = known.get(key)
  if (!names) {
    const all = list.split(/;\s*/).filter(Boolean)
    names = { exact: Map.groupBy(all, exactKey), loose: Map.groupBy(all, looseKey) }
    known.set(key, names)
  }
  return names
}

/** undefined si le site n'a pas de lien direct connu, ou si la commune est vide. */
export function communeLink(siteKey: string, commune: string): CommuneLink | undefined {
  const search = SEARCHES[siteKey]
  if (!search || !commune) return undefined
  if (search.names === undefined) return { url: search.url([commune.replaceAll('’', "'")]) }
  const { exact, loose } = namesOf(siteKey, search.names)
  const near = loose.get(looseKey(commune)) ?? []
  // Sans l'article, deux communes différentes peuvent se confondre : l'appli ne choisit pas.
  const names = exact.get(exactKey(commune)) ?? (new Set(near.map(exactKey)).size === 1 ? near : [])
  return names.length > 0 ? { url: search.url(names) } : { isUnlisted: true }
}
