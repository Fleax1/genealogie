import { countryCode, formerCountryCode, frenchLandCode } from './countries.ts'
import { FORMER_DEPARTMENTS, FRENCH_REGIONS } from './french-areas.ts'
import { searchKey } from '../text/text.ts'

/**
 * Position d'un lieu, d'après des listes servies par l'application (web/public/carte, faites par scripts/build-map-data.ts).
 * Le texte du fichier n'est jamais modifié, et un lieu incertain est toujours annoncé comme tel.
 */

/** Latitude, longitude. */
export type Position = readonly [latitude: number, longitude: number]

/** Lieux d'un pays, du plus au moins peuplé. L'outre-mer est rangé avec la France. */
export interface CountryFile {
  /** Départements ou régions : code, nom, centre. */
  areas: [code: string, name: string, latitude: number, longitude: number][]
  /** Une ligne par lieu : nom, rang de sa région, latitude, longitude. */
  places: string
}
export interface WorldFile {
  /** Centre de chaque pays. */
  countries: Record<string, Position>
  /** Grandes villes, reconnues sans leur pays. */
  cities: [name: string, country: string, latitude: number, longitude: number][]
}

/** Finesse d'une position, de la plus à la moins précise. */
export const PLACE_LEVELS = ['town', 'area', 'region', 'country', 'zone'] as const
export type PlaceLevel = (typeof PLACE_LEVELS)[number]

export interface Located {
  at: Position
  level: PlaceLevel
  /** Ce que l'appli a reconnu : « Rouen, Seine-Maritime ». */
  name: string
  /** Pays, si la position en désigne un. */
  country?: string | undefined
  /** Code du département ou de la région, si un seul est possible. */
  area?: string
  /** Plusieurs lieux portent ce nom, ou le fichier dit « près de… ». */
  isUnsure?: true
  /** Position donnée par le fichier, ou choisie à la main. */
  source?: 'file' | 'manual'
}
/** Approximatif : le point montre un centre, pas l'endroit. */
export const isApproximate = ({ level, isUnsure }: Located): boolean => level !== 'town' || isUnsure === true

/** Forme comparée d'un nom de commune : « St-Jean » vaut « Saint-Jean », « Paris 11e » vaut « Paris ». */
export function placeKey(text: string): string {
  return searchKey(text)
    .replace(/\bste\b/g, 'sainte')
    .replace(/\bst\b/g, 'saint')
    .replace(/\bs\b(?= )/g, 'sur')
    .replace(/ \d+ ?(?:er|e|eme|de|nd|nde)?(?: arr(?:ondissement)?)?$/, '')
}

interface Town {
  name: string
  area: number
  at: Position
}
export interface CountryIndex {
  code: string
  areas: CountryFile['areas']
  /** Du plus au moins peuplé. */
  towns: readonly Town[]
  byName: ReadonlyMap<string, readonly Town[]>
}
export interface Gazetteer {
  world: WorldFile
  /** Pays déjà chargés. */
  countries: ReadonlyMap<string, CountryIndex>
}

/** « Les Andelys », « Le Havre » : le fichier oublie parfois l'article. */
const withoutArticle = (key: string) => key.replace(/^(?:les?|la|l) (?=.)/, '')

export function indexCountry(code: string, { areas, places }: CountryFile): CountryIndex {
  const towns = places.split('\n').filter(Boolean).map((line): Town => {
    const [name = '', area, latitude, longitude] = line.split('\t')
    return { name, area: Number(area), at: [Number(latitude), Number(longitude)] }
  })
  const byName = new Map<string, Town[]>()
  const add = (key: string, town: Town) => {
    const list = byName.get(key)
    if (list) list.push(town)
    else byName.set(key, [town])
  }
  for (const town of towns) add(placeKey(town.name), town)
  // Un nom complet l'emporte toujours sur un nom privé de son article.
  const short = new Map<string, Town[]>()
  for (const [key, list] of byName) {
    const bare = withoutArticle(key)
    if (bare !== key && !byName.has(bare)) short.set(bare, [...(short.get(bare) ?? []), ...list])
  }
  for (const [key, list] of short) byName.set(key, list)
  return { code, areas, towns, byName }
}

/** Grandes villes sous leur nom français, que les listes donnent dans la langue du pays. */
const FRENCH_NAMES: Record<string, string> = {
  Alexandrie: 'EG Alexandria', Alger: 'DZ Algiers', Anvers: 'BE Antwerpen', Athènes: 'GR Athens', Barcelone: 'ES Barcelona', Bâle: 'CH Basel', Berne: 'CH Bern', Bruges: 'BE Brugge', Bruxelles: 'BE Brussels',
  Bucarest: 'RO Bucharest', 'Buenos Aires': 'AR Buenos Aires', 'Le Caire': 'EG Cairo', Cologne: 'DE Köln', Constantinople: 'TR Istanbul', Copenhague: 'DK Copenhagen', Cracovie: 'PL Kraków', Damas: 'SY Damascus',
  Dresde: 'DE Dresden', Édimbourg: 'GB Edinburgh', Florence: 'IT Florence', Francfort: 'DE Frankfurt am Main', Gand: 'BE Gent', Gênes: 'IT Genoa', Genève: 'CH Genève', Hambourg: 'DE Hamburg', 'La Haye': 'NL The Hague',
  'La Havane': 'CU Havana', Jérusalem: 'IL Jerusalem', Lausanne: 'CH Lausanne', Leipzig: 'DE Leipzig', Liège: 'BE Liège', Lisbonne: 'PT Lisbon', Londres: 'GB London', Louvain: 'BE Leuven', Malines: 'BE Mechelen',
  Marrakech: 'MA Marrakesh', Mayence: 'DE Mainz', Mexico: 'MX Mexico City', Milan: 'IT Milan', Moscou: 'RU Moscow', Munich: 'DE Munich', Naples: 'IT Naples', 'La Nouvelle-Orléans': 'US New Orleans', Nuremberg: 'DE Nürnberg',
  Ostende: 'BE Ostend', Padoue: 'IT Padova', Pékin: 'CN Beijing', Porto: 'PT Porto', Prague: 'CZ Prague', Québec: 'CA Québec', Rome: 'IT Rome', 'Saint-Pétersbourg': 'RU Saint Petersburg', Salonique: 'GR Thessaloníki',
  Séville: 'ES Sevilla', Smyrne: 'TR İzmir', Tanger: 'MA Tangier', Trèves: 'DE Trier', Tunis: 'TN Tunis', Turin: 'IT Turin', Varsovie: 'PL Warsaw', Venise: 'IT Venice', Vienne: 'AT Vienna', Zurich: 'CH Zürich', Oran: 'DZ Oran',
  Saïgon: 'VN Ho Chi Minh City', Salzbourg: 'AT Salzburg', Sarrebruck: 'DE Saarbrücken', 'Aix-la-Chapelle': 'DE Aachen', Cordoue: 'ES Córdoba', Saragosse: 'ES Zaragoza', Cadix: 'ES Cádiz', Bologne: 'IT Bologna', Palerme: 'IT Palermo',
}
const FRENCH_LABELS = new Map(Object.entries(FRENCH_NAMES).map(([name, target]) => [target, name]))
/** Nom français d'une grande ville étrangère, sinon celui de la liste. */
export const frenchName = (country: string, name: string): string => FRENCH_LABELS.get(`${country} ${name}`) ?? name
const frenchNames = new Map(Object.entries(FRENCH_NAMES).map(([name, target]) => [placeKey(name), { country: target.slice(0, 2), key: placeKey(target.slice(3)) }]))

/** Régions du monde, pour une origine vague. Le point est posé au milieu. */
const ZONES: [name: string, latitude: number, longitude: number][] = [
  ['Afrique', 5, 20], ['Afrique de l’Ouest', 11, -3], ['Afrique occidentale', 11, -3], ['Afrique centrale', 1, 18], ['Afrique de l’Est', -3, 37], ['Afrique orientale', -3, 37], ['Afrique australe', -22, 25], ['Afrique du Nord', 31, 5],
  ['Sénégambie', 14, -14.5], ['Côte des Esclaves', 6.6, 2.2], ['Côte de Guinée', 6, -1], ['Congo', -3, 17], ['Côte d’Afrique', 5, 0], ['Mozambique', -17.3, 35.5], ['Zanguebar', -5, 38.5], ['Cafrerie', -29, 28], ['Malabar', 11, 76],
  ['Coromandel', 12.5, 79.8], ['Bengale', 23.5, 88.5], ['Antilles', 17, -65], ['Caraïbes', 17, -70], ['Europe', 50, 12], ['Asie', 34, 95], ['Amérique', 15, -85], ['Amérique du Nord', 44, -98], ['Amérique du Sud', -14, -58],
  ['Amérique centrale', 13.5, -86], ['Acadie', 45.5, -64.5], ['Louisiane', 30.9, -92], ['Nouvelle-France', 47, -71], ['Moyen-Orient', 30, 43], ['Proche-Orient', 33, 37], ['Océanie', -22, 145], ['Indochine', 16, 106], ['Inde', 22, 79], ['Indes', 22, 79],
  // Origines anciennes, courantes dans les actes sur l'esclavage. Un nom dont le sens est douteux n'y est pas : il reste non placé.
  ['Côte malaise', 4.5, 101.5], ['Presqu’île malaise', 4.5, 101.5], ['Péninsule malaise', 4.5, 101.5], ['Côte de Malabar', 11, 75.8], ['Côte de Coromandel', 12.5, 79.8], ['Côte du Mozambique', -15.5, 40], ['Côte de Zanguebar', -5, 38.9],
  ['Côte occidentale d’Afrique', 5, 0], ['Côte orientale d’Afrique', -8, 39.3], ['Côte des Graines', 5.5, -9.5], ['Côte de Loango', -4.6, 11.8], ['Côte d’Angole', -9, 13.3], ['Angole', -11, 17], ['Malacca', 2.2, 102.3],
  ['Empire ottoman', 39, 33], ['Scandinavie', 62, 15], ['Océan Indien', -15, 60], ['Mascareignes', -20.6, 57], ['Savoie', 45.5, 6.4], ['Flandres', 50.9, 3], ['Catalogne', 41.8, 1.6], ['Piémont', 45, 8], ['Bavière', 48.9, 11.5], ['Palatinat', 49.5, 7.8],
]
/** « Côte Malabar », « côtes du Malabar » et « à la côte de Malabar » désignent la même région. */
const zoneKey = (text: string) => searchKey(text).replace(/\b(?:a|au|aux|de|du|des|d|la|le|les|l)\b/g, ' ').replace(/\bcotes\b/g, 'cote').replace(/\bmalaises\b/g, 'malaise').replace(/\s+/g, ' ').trim()
const zones = new Map(ZONES.map(([name, ...at]) => [zoneKey(name), { name, at: at as Position }]))
/** Vrai pour une région du monde, comme « Côte de Malabar ». */
export const isZone = (text: string): boolean => zones.has(zoneKey(text))
/** Plus précis que le pays qui l'accompagne : « Côte de Malabar, Inde ». */
const isCoast = (text: string) => /^(?:cote|presqu ile|peninsule) /.test(zoneKey(text))

const VAGUE = /^(?:(?:pr[eè]s|environs|r[eé]gion|alentours|pays|vers|c[oô]tes?)(?: d(?:e|es|u)\b| d['’]| )|vers )\s*(?:la |les? |l['’])?/i
const REGIONS = new Map(Object.entries(FRENCH_REGIONS).map(([name, codes]) => [searchKey(name), { name, codes: codes.split(' ') }]))
const DEPARTMENTS = new Map(Object.entries(FORMER_DEPARTMENTS).map(([name, codes]) => [searchKey(name), codes.split(' ')]))

/** Ces noms sont entiers : « Côte des Esclaves », « Pays de Caux » ou « Côte d’Or » ne veulent pas dire « près de ». */
const isWholeName = (text: string) => zones.has(zoneKey(text)) || REGIONS.has(searchKey(text)) || DEPARTMENTS.has(searchKey(text)) || ['cote d or', 'cotes d armor'].includes(searchKey(text))

/** Un code entre parenthèses ou entre virgules, « (76) », « 76000 » ou « 2A004 », donne le département. */
function departmentIn(text: string): string | undefined {
  const [, code] = /^(\d{2,5}|2[ab]\d{0,3})$/i.exec(text.trim()) ?? []
  if (!code || code.length === 4) return undefined
  return /^9[78]\d/.test(code) ? code.slice(0, 3) : code.slice(0, 2).toUpperCase()
}

interface Reading {
  /** Du plus petit au plus grand, sans le pays. */
  parts: string[]
  country: string | undefined
  isFormer: boolean
  departments: string[]
  isVague: boolean
}

function read(place: string): Reading {
  const codes = [...place.matchAll(/\(([^)]*)\)/g)].map(([, inside]) => inside!)
  const all = place.replace(/\([^)]*\)/g, ' ').split(',').map((part) => part.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const texts = all.filter((part) => /\p{L}/u.test(part) && !departmentIn(part))
  const departments = [...codes, ...all].flatMap((part) => departmentIn(part) ?? [])
  let country: string | undefined
  let isFormer = false
  for (let rank = texts.length - 1; rank >= 0 && !country; rank--) {
    const [today, before] = [countryCode(texts[rank]!), formerCountryCode(texts[rank]!)]
    country = today ?? before
    isFormer = !today && before !== undefined
    if (country) texts.splice(rank, 1)
  }
  // Un territoire a sa propre liste, sauf les départements d'outre-mer.
  const land = texts.findLastIndex((part) => frenchLandCode(part) !== undefined && !DEPARTMENTS.has(searchKey(part)))
  const landCode = land < 0 ? undefined : frenchLandCode(texts[land]!)
  if (landCode && !OVERSEAS.includes(landCode) && (!country || country === 'FR')) {
    country = landCode
    texts.splice(land, 1)
  }
  const isVague = texts[0] !== undefined && !isWholeName(texts[0]) && VAGUE.test(texts[0]) && texts[0].replace(VAGUE, '') !== ''
  return { parts: isVague ? [texts[0]!.replace(VAGUE, ''), ...texts.slice(1)] : texts, country, isFormer, departments, isVague }
}
const OVERSEAS = ['GP', 'MQ', 'GF', 'RE', 'YT']

/** Pays dont la liste aide à situer ce lieu. Sans pays écrit, c'est la France, ou une grande ville étrangère. */
export function countryNeeded(place: string): string {
  const { country, parts } = read(place)
  return country ?? frenchNames.get(placeKey(parts[0] ?? ''))?.country ?? 'FR'
}

const areaName = ({ areas }: CountryIndex, rank: number) => areas[rank]?.[1] ?? ''
const areaCode = ({ areas }: CountryIndex, rank: number) => (areas[rank]?.[0] ? { area: areas[rank]![0] } : {})
/** « Rouen, Seine-Maritime », mais « Paris » tout court. */
const nameIn = (town: string, area: string) => (area && area !== town ? `${town}, ${area}` : town)
const centre = (points: readonly Position[]): Position => [
  points.reduce((sum, [latitude]) => sum + latitude, 0) / points.length, points.reduce((sum, [, longitude]) => sum + longitude, 0) / points.length,
]

/** Régions citées dans le lieu : rangs des départements qui les composent. */
function areasIn(index: CountryIndex, { parts, departments }: Pick<Reading, 'parts' | 'departments'>): { name: string; ranks: number[]; part: number }[] {
  const rankOf = (code: string) => index.areas.findIndex(([one]) => one === code)
  const found = index.code === 'FR' ? departments.flatMap((code) => (rankOf(code) >= 0 ? [{ name: areaName(index, rankOf(code)), ranks: [rankOf(code)], part: -1 }] : [])) : []
  parts.forEach((text, part) => {
    const key = searchKey(text)
    const codes = index.code === 'FR' ? DEPARTMENTS.get(key) : undefined
    const region = index.code === 'FR' ? REGIONS.get(key) : undefined
    const named = index.areas.flatMap(([, name], rank) => (name && searchKey(name) === key ? [rank] : []))
    const ranks = named.length > 0 ? named : (codes ?? region?.codes ?? []).map(rankOf).filter((rank) => rank >= 0)
    if (ranks.length > 0) found.push({ name: named.length > 0 ? areaName(index, named[0]!) : region?.name ?? text, ranks, part })
  })
  return found
}

function inCountry(index: CountryIndex, reading: Reading): Located | undefined {
  const { parts, isVague, country } = reading
  const areas = areasIn(index, reading)
  const fits = (town: Town) => areas.every(({ ranks, part }) => part === 0 || ranks.includes(town.area))
  /** Une des plus grandes villes du pays, que l'on cite sans sa région. */
  const isGreat = (name: string) => index.towns.slice(0, 10).some((town) => placeKey(town.name) === placeKey(name))
  const unsure = (is: boolean) => (is ? { isUnsure: true as const } : {})
  for (const [rank, part] of parts.entries()) {
    // Au-delà du premier mot, un département n'est pas pris pour une commune du même nom.
    if (rank > 0 && areas.some((area) => area.part === rank)) break
    // « Savoie » seul est la région, pas un village. « Paris » seul est la ville.
    if (parts.length === 1 && !isGreat(part) && areas.some((area) => area.part === rank) && !reading.departments.length) break
    const named = index.byName.get(country && country !== 'FR' ? (frenchNames.get(placeKey(part))?.key ?? placeKey(part)) : placeKey(part)) ?? []
    const matching = named.filter(fits)
    const [town] = matching
    if (!town) continue
    // « Paris, France » ne laisse pas de doute, même si un hameau porte ce nom.
    const isShared = !isGreat(town.name) && matching.some((other) => other.area !== town.area || distanceKm(other.at, town.at) > 15)
    const isOneArea = isGreat(town.name) || matching.every((other) => other.area === town.area)
    return { at: town.at, level: 'town', name: nameIn(frenchName(index.code, town.name), areaName(index, town.area)), country: index.code, ...(isOneArea && areaCode(index, town.area)), ...unsure(isVague || isShared) }
  }
  const smallest = areas.toSorted((a, b) => a.ranks.length - b.ranks.length)[0]
  if (!smallest) return undefined
  const at = centre(smallest.ranks.map((rank) => [index.areas[rank]![2], index.areas[rank]![3]]))
  return { at, level: smallest.ranks.length > 1 ? 'region' : 'area', name: smallest.name, country: index.code, ...(smallest.ranks.length === 1 && areaCode(index, smallest.ranks[0]!)) }
}

let countryNames: Intl.DisplayNames | undefined
export const countryLabel = (code: string): string => (countryNames ??= new Intl.DisplayNames('fr', { type: 'region' })).of(code) ?? code

/** Position d'un lieu. undefined s'il n'est pas reconnu, ou si la liste de son pays manque encore. */
export function locate(place: string, { world, countries }: Gazetteer): Located | undefined {
  const reading = read(place)
  const { parts, country, isFormer } = reading
  const [first = ''] = parts
  const zone = parts.map((part) => zones.get(zoneKey(part))).find((one) => one !== undefined)
  if (country) {
    const index = countries.get(country)
    const found = index && inCountry(index, reading)
    if (found) return found
    const coast = isCoast(first) ? zones.get(zoneKey(first)) : undefined
    if (coast) return { at: coast.at, level: 'zone', name: coast.name }
    const at = world.countries[country]
    if (at) return { at, level: 'country', name: countryLabel(country), country, ...(isFormer && { isUnsure: true as const }) }
    return undefined
  }
  // Une grande ville étrangère passe avant un village français du même nom, sauf si le lieu cite un département.
  const [abroad, france] = [frenchNames.get(placeKey(first)), countries.get('FR')]
  const isPlaced = france && (reading.departments.length > 0 || areasIn(france, reading).some(({ part }) => part > 0))
  const foreign = abroad && countries.get(abroad.country)
  if (foreign && !isPlaced) {
    const [town] = foreign.byName.get(abroad.key) ?? []
    if (town) return { at: town.at, level: 'town', name: [frenchName(foreign.code, town.name), countryLabel(foreign.code)].join(', '), country: foreign.code }
  }
  if (zone && !isPlaced && zones.has(zoneKey(first))) return { at: zone.at, level: 'zone', name: zone.name }
  const found = france && inCountry(france, reading)
  if (found) return found
  const city = world.cities.find(([name]) => placeKey(name) === placeKey(first))
  if (city) return { at: [city[2], city[3]], level: 'town', name: [frenchName(city[1], city[0]), countryLabel(city[1])].join(', '), country: city[1], isUnsure: true }
  return zone && { at: zone.at, level: 'zone', name: zone.name }
}

export interface PlaceMark {
  at: Position
  source: 'file' | 'manual'
  /** Choisi en plaçant le lieu à la main. Absent des positions enregistrées avant ce choix. */
  isApproximate?: boolean
}
/** Le texte ne désigne qu'une région, un pays ou une partie du monde : une position choisie à la main reste approximative, sauf avis contraire. */
export function isVaguePlace(place: string, gazetteer: Gazetteer): boolean {
  const located = locate(place, gazetteer)
  return located !== undefined && located.level !== 'town'
}
/** Position donnée par le fichier ou choisie à la main. `name` est le nom affiché. */
export function fromMark(place: string, name: string, { at, source, isApproximate: isChosen }: PlaceMark, gazetteer: Gazetteer): Located {
  const isUnsure = source === 'manual' && (isChosen ?? isVaguePlace(place, gazetteer))
  return { at, level: 'town', name, source, ...(isUnsure && { isUnsure }) }
}

/** Communes dont le nom commence par ce texte, les plus peuplées d'abord. */
export function findTowns({ code, byName, areas }: CountryIndex, text: string, limit = 8): Located[] {
  const key = placeKey(text)
  if (key.length < 2) return []
  const found = new Set(byName.get(key))
  // Les noms sont rangés par la taille de leur plus grande commune.
  for (const [name, towns] of byName) {
    if (found.size >= limit) break
    if (name.startsWith(key)) for (const town of towns) found.add(town)
  }
  return [...found].slice(0, limit).map(({ name, area, at }) => ({ at, level: 'town', name: nameIn(frenchName(code, name), areas[area]?.[1] ?? '') }))
}

/** Lieu de la liste le plus proche d'une position, dans ce rayon. Donne le code de son département. */
export function areaNear({ towns, areas }: CountryIndex, at: Position, withinKm: number): string | undefined {
  let nearest: Town | undefined
  let least = withinKm
  for (const town of towns) {
    const km = distanceKm(at, town.at)
    if (km <= least) [nearest, least] = [town, km]
  }
  return (nearest && areas[nearest.area]?.[0]) || undefined
}

const RADIUS_KM = 6371
/** Distance à vol d'oiseau. */
export function distanceKm([lat1, lng1]: Position, [lat2, lng2]: Position): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180
  const half = (degrees: number) => Math.sin(rad(degrees) / 2) ** 2
  return 2 * RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(half(lat2 - lat1) + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * half(lng2 - lng1))))
}

export const isPosition = (value: unknown): value is Position =>
  Array.isArray(value) && value.length === 2 && value.every((one) => typeof one === 'number' && Number.isFinite(one)) && Math.abs(value[0]) <= 90 && Math.abs(value[1]) <= 180
