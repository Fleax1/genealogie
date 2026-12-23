// Régénère web/public/carte : communes, villes du monde et contours des pays, servis par l'application elle-même.
// Sources libres : Etalab (communes), GeoNames (villes, CC BY 4.0), Natural Earth (contours, domaine public).
// À lancer seulement pour mettre ces listes à jour : npm run map:data
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { placeKey } from '../core/places/gazetteer.ts'
import type { CountryFile, WorldFile } from '../core/places/gazetteer.ts'

const PACKAGES = ['cities.json@1.1.67', 'all-the-cities@3.1.0', '@etalab/fr-bounding-boxes@0.1.3', '@etalab/decoupage-administratif@6.1.0', '@motionscript/geography@1.12.0']
/** Départements d'outre-mer, rangés avec la France. */
const OVERSEAS: Record<string, string> = { GP: '971', MQ: '972', GF: '973', RE: '974', YT: '976' }
/** Assez grande pour être reconnue sans son pays. */
const BIG_CITY = 300_000

const work = mkdtempSync(join(tmpdir(), 'carte-'))
const modules = join(work, 'node_modules')
execFileSync('npm', ['install', '--prefix', work, '--ignore-scripts', '--no-audit', '--no-fund', '--legacy-peer-deps', ...PACKAGES], { stdio: 'inherit', shell: process.platform === 'win32' })
const read = (path: string) => JSON.parse(readFileSync(join(modules, path), 'utf8'))

const out = join(import.meta.dirname, '../web/public/carte')
rmSync(out, { recursive: true, force: true })
for (const folder of ['lieux', 'contours']) mkdirSync(join(out, folder), { recursive: true })

interface Point { name: string; area: string; at: [number, number]; size: number }
const round = (value: number, digits = 3) => Number(value.toFixed(digits))
const middle = (points: readonly [number, number][]): [number, number] => {
  const sum = (rank: 0 | 1) => points.reduce((total, point) => total + point[rank], 0) / points.length
  return [round(sum(0), 2), round(sum(1), 2)]
}

// Villes du monde, avec leur population quand elle est connue

const populations = new Map<string, number>()
const cellOf = (country: string, name: string, [lat, lng]: readonly [number, number]) => `${country}|${placeKey(name)}|${Math.round(lat * 5)}|${Math.round(lng * 5)}`
for (const { country, name, population, loc } of createRequire(join(work, 'x.js'))('all-the-cities') as { country: string; name: string; population: number; loc: { coordinates: [number, number] } }[]) {
  const [lng, lat] = loc.coordinates
  populations.set(cellOf(country, name, [lat, lng]), population)
}
const byCountry = new Map<string, Point[]>()
const add = (country: string, point: Point) => byCountry.get(country)?.push(point) ?? byCountry.set(country, [point])
for (const city of read('cities.json/cities.json') as { name: string; lat: string; lng: string; country: string; admin1: string; admin2: string }[]) {
  const at: [number, number] = [round(Number(city.lat)), round(Number(city.lng))]
  const overseas = OVERSEAS[city.country]
  const isFrench = city.country === 'FR' || overseas !== undefined
  add(isFrench ? 'FR' : city.country, { name: city.name, area: overseas ?? (isFrench ? city.admin2 : city.admin1), at, size: populations.get(cellOf(city.country, city.name, at)) ?? 0 })
}

// Communes françaises, anciennes comprises. GeoNames donne le bourg, plus juste que le milieu de la commune.

interface Commune { code: string; nom: string; departement?: string; chefLieu?: string; population?: number }
const official = read('@etalab/decoupage-administratif/data/communes.json') as Commune[]
const boxes = new Map((read('@etalab/fr-bounding-boxes/dist/communes.json') as { id: string; name: string; bbox: number[] }[])
  .map(({ id, name, bbox: [west, south, east, north] }) => [id.split(':').at(-1)!, { name, at: [round((south! + north!) / 2), round((west! + east!) / 2)] as [number, number] }]))
const departmentOf = (code: string) => (/^9[78]/.test(code) ? code.slice(0, 3) : code.slice(0, 2))
const french = new Map((byCountry.get('FR') ?? []).map((point) => [`${point.area}|${placeKey(point.name)}`, point]))
const populationOf = new Map(official.map(({ code, population }) => [code, population ?? 0]))
const communes = new Map<string, Point>()
for (const [code, name, seat] of [
  ...official.map(({ code, nom, chefLieu }) => [code, nom, chefLieu ?? code] as const), ...[...boxes].map(([code, { name }]) => [code, name, code] as const),
]) {
  const area = departmentOf(code)
  const key = `${area}|${placeKey(name)}`
  if (communes.has(key)) continue
  const at = french.get(key)?.at ?? boxes.get(code)?.at ?? boxes.get(seat)?.at
  if (at) communes.set(key, { name, area, at, size: populationOf.get(code) ?? 0 })
}
// Les hameaux de GeoNames complètent la liste.
for (const [key, point] of french) if (!communes.has(key)) communes.set(key, { ...point, size: 0 })
byCountry.set('FR', [...communes.values()])

// Régions, départements et pays

const admin1 = new Map((read('cities.json/admin1.json') as { code: string; name: string }[]).map(({ code, name }) => [code, name]))
const departments = new Map((read('@etalab/decoupage-administratif/data/departements.json') as { code: string; nom: string }[]).map(({ code, nom }) => [code, nom]))
const world: WorldFile = { countries: {}, cities: [] }
for (const [country, points] of [...byCountry].sort(([a], [b]) => (a < b ? -1 : 1))) {
  points.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name, 'fr'))
  const codes = [...new Set(points.map(({ area }) => area))].sort()
  const file: CountryFile = {
    areas: codes.map((code) => [code, (country === 'FR' ? departments.get(code) : admin1.get(`${country}.${code}`)) ?? '', ...middle(points.filter(({ area }) => area === code).map(({ at }) => at))]),
    // Du plus au moins peuplé. Une ligne par lieu : nom, rang de la région, latitude, longitude.
    places: points.map(({ name, area, at }) => [name, codes.indexOf(area), ...at].join('\t')).join('\n'),
  }
  writeFileSync(join(out, 'lieux', `${country}.json`), JSON.stringify(file))
  world.countries[country] = middle(points.filter(({ area }) => country !== 'FR' || area.length === 2).map(({ at }) => at))
  if (country !== 'FR') for (const { name, at, size } of points) if (size >= BIG_CITY) world.cities.push([name, country, ...at])
}
writeFileSync(join(out, 'lieux/monde.json'), JSON.stringify(world))

// Contours. Le poids de chaque point permet d'en garder moins pour la carte du monde.

interface Outline {
  transform: { scale: [number, number]; translate: [number, number] }
  arcs: number[][]
  features: { code: string; name: string; polygons: number[][][] }[]
}
/** Un contour qui passe le 180e méridien continue au-delà, au lieu de traverser toute la carte dans l'autre sens. */
function unwrap(ring: [number, number][]): [number, number][] {
  let shift = 0
  const points = ring.map(([lng, lat], rank): [number, number] => {
    const across = lng - (ring[rank - 1]?.[0] ?? lng)
    if (Math.abs(across) > 180) shift -= Math.sign(across) * 360
    return [round(lng + shift), lat]
  })
  // L'Antarctique fait le tour de la Terre : il n'y a pas de meilleur côté.
  if (shift !== 0) return ring
  // Le milieu reste dans la carte, pour que les lacs tombent bien dans leur pays.
  const lngs = points.map(([lng]) => lng)
  const turn = Math.round((Math.min(...lngs) + Math.max(...lngs)) / 720) * 360
  return turn === 0 ? points : points.map(([lng, lat]) => [round(lng - turn), lat])
}
function outline(path: string, precision: number, digits: number, minimum: number, keep: (code: string) => boolean = () => true) {
  const { transform: { scale, translate }, arcs, features } = read(path) as Outline
  const lines = arcs.map((arc) => {
    const points: [number, number][] = []
    let [x, y] = [0, 0]
    for (let rank = 0; rank < arc.length; rank += 3) {
      x += arc[rank]!
      y += arc[rank + 1]!
      const point: [number, number] = [round(x * scale[0] + translate[0], digits), round(y * scale[1] + translate[1], digits)]
      const last = points.at(-1)
      if (arc[rank + 2]! <= precision && (last?.[0] !== point[0] || last[1] !== point[1])) points.push(point)
    }
    return points
  })
  const ringOf = (refs: number[]) => unwrap(refs.flatMap((ref, rank) => {
    const line = ref < 0 ? lines[~ref]!.toReversed() : lines[ref]!
    return rank === 0 ? line : line.slice(1)
  }))
  const span = (ring: [number, number][]) => Math.max(...([0, 1] as const).map((axis) => Math.max(...ring.map((point) => point[axis])) - Math.min(...ring.map((point) => point[axis]))))
  return features.filter(({ code }) => keep(code)).flatMap(({ code, name, polygons }) => {
    const coordinates = polygons.map((rings) => rings.map(ringOf).filter((ring) => ring.length > 3)).filter(([outer]) => outer && span(outer) >= minimum)
    return coordinates.length > 0 ? [{ type: 'Feature' as const, properties: { code, name }, geometry: { type: 'MultiPolygon' as const, coordinates } }] : []
  })
}
const save = (name: string, features: unknown[]) => writeFileSync(join(out, 'contours', `${name}.json`), JSON.stringify({ type: 'FeatureCollection', features }))
const DATA = '@motionscript/geography/data/v1'
const codes = readdirSync(join(modules, DATA, 'countries')).map((name) => name.replace('.json', ''))
save('monde', codes.flatMap((code) => outline(`${DATA}/countries/${code}.json`, 40, 2, 0.3, (one) => one === code)))
for (const name of readdirSync(join(modules, DATA, 'states'))) {
  const country = name.replace('.json', '')
  if (country === 'AQ' || !byCountry.has(country)) continue
  // Le détail seulement : une région recouvrirait ses départements.
  const parents = new Set((read(`${DATA}/states/${name}`) as { features: { parent: string | null }[] }).features.map(({ parent }) => parent))
  save(country, outline(`${DATA}/states/${name}`, country === 'FR' ? 255 : 46, 3, country === 'FR' ? 0 : 0.03, (code) => !parents.has(code)))
}
rmSync(work, { recursive: true, force: true })
