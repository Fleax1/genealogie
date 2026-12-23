import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TreeIndex } from '../../core/tree/compact.ts'
import { countryNeeded, indexCountry, type CountryFile, type CountryIndex, type Gazetteer, type WorldFile } from '../../core/places/gazetteer.ts'
import { locatorOf } from '../../core/places/place-locator.ts'
import type { PlaceOf } from '../../core/statistics/place-statistics.ts'

const ROOT = join(import.meta.dirname, '../..')
/** Listes de communes servies au navigateur : l'image n'a que l'appli construite, le dépôt a toujours l'original. */
const FOLDERS = ['web/public', 'dist/web'].map((folder) => join(ROOT, folder, 'carte/lieux'))

/** Seules les listes des pays cités sont lues. undefined si elles manquent. */
export function gazetteerFor(places: readonly string[]): Gazetteer | undefined {
  const folder = FOLDERS.find((one) => existsSync(join(one, 'monde.json')))
  if (!folder) return undefined
  const read = <T>(name: string) => JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8')) as T
  const countries = new Map<string, CountryIndex>()
  for (const code of new Set(places.map(countryNeeded))) {
    if (/^[A-Z]{2}$/.test(code) && existsSync(join(folder, `${code}.json`))) countries.set(code, indexCountry(code, read<CountryFile>(code)))
  }
  return { world: read<WorldFile>('monde'), countries }
}

/** Positions des lieux d'un arbre, pour les distances. */
export function placesOf(tree: Pick<TreeIndex, 'places' | 'positions'>): PlaceOf | undefined {
  const gazetteer = gazetteerFor(tree.places)
  return gazetteer && locatorOf(tree, gazetteer)
}
