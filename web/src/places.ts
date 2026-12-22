import { computed, shallowRef, triggerRef, watch } from 'vue'
import { countryNeeded, indexCountry, locate, type CountryFile, type CountryIndex, type Gazetteer, type Located, type WorldFile } from '../../core/gazetteer.ts'
import { communeOf } from '../../core/statistics.ts'
import type { LoadedTree } from './tree-data.ts'

/**
 * Positions des lieux d'un arbre, calculées dans le navigateur. Les listes viennent de l'appli elle-même :
 * aucun lieu ne part vers un service extérieur.
 */
const gazetteer = shallowRef<Gazetteer>()
const countries = new Map<string, CountryIndex>()
const pending = new Map<string, Promise<unknown>>()

/** Lit un fichier de l'appli. undefined s'il n'existe pas : tous les pays n'ont pas de liste. */
export async function readMapFile<T>(name: string): Promise<T | undefined> {
  const response = await fetch(`/carte/${name}.json`)
  if (response.status === 404 || (response.ok && !response.headers.get('Content-Type')?.includes('json'))) return undefined
  if (!response.ok) throw new Error('Lecture impossible')
  return (await response.json()) as T
}
/** Un fichier n'est lu qu'une fois. Après un échec, il est redemandé. */
function once(key: string, read: () => Promise<void>): Promise<unknown> {
  let request = pending.get(key)
  if (!request) {
    request = read().catch((error: unknown) => {
      pending.delete(key)
      throw error
    })
    pending.set(key, request)
  }
  return request
}
const readWorld = () => once('monde', async () => {
  const world = await readMapFile<WorldFile>('lieux/monde')
  if (!world) throw new Error('Liste absente')
  gazetteer.value = { world, countries }
})
export const readCountry = (code: string) => once(code, async () => {
  const file = /^[A-Z]{2}$/.test(code) ? await readMapFile<CountryFile>(`lieux/${code}`) : undefined
  if (file) countries.set(code, indexCountry(code, file))
})

/** Position d'après le fichier ou choisie à la main, sinon celle que l'appli reconnaît. */
function locatorOf(tree: LoadedTree, current: Gazetteer) {
  const known = new Map<number, Located | undefined>()
  return (place: number): Located | undefined => {
    if (!known.has(place)) {
      const text = tree.places[place] ?? ''
      const mark = tree.positions[place]
      known.set(place, mark ? { at: mark.at, level: 'town', name: communeOf(text) || text, source: mark.source } : locate(text, current))
    }
    return known.get(place)
  }
}

/** `isWanted` retarde la lecture des listes tant que l'écran n'en a pas besoin. */
export function usePlaces(tree: () => LoadedTree | undefined, isWanted: () => boolean = () => true) {
  const error = shallowRef(false)
  /** Lieux dont les listes sont prêtes. */
  const readFor = shallowRef<readonly string[]>()
  const needed = computed(() => [...new Set((tree()?.places ?? []).map(countryNeeded))])

  async function read() {
    const places = tree()?.places
    if (!places || !isWanted() || places === readFor.value) return
    error.value = false
    try {
      await Promise.all([readWorld(), ...needed.value.map(readCountry)])
      triggerRef(gazetteer)
      readFor.value = places
    } catch {
      error.value = true
    }
  }
  watch([() => tree()?.places, isWanted], read, { immediate: true })
  return {
    /** undefined pendant le chargement. */
    placeOf: computed(() => {
      const [current, one] = [gazetteer.value, tree()]
      return current && one && readFor.value === one.places ? locatorOf(one, current) : undefined
    }),
    gazetteer,
    error,
    retry: read,
  }
}
