import type { TreeIndex } from '../tree/compact.ts'
import { fromMark, locate, type Gazetteer, type Located } from './gazetteer.ts'
import { communeOf } from '../statistics/statistics.ts'

/** Position d'après le fichier ou choisie à la main, sinon celle que l'appli reconnaît. */
export function locatorOf(tree: Pick<TreeIndex, 'places' | 'positions'>, current: Gazetteer) {
  const known = new Map<number, Located | undefined>()
  return (place: number): Located | undefined => {
    if (!known.has(place)) {
      const text = tree.places[place] ?? ''
      const mark = tree.positions[place]
      known.set(place, mark ? fromMark(text, communeOf(text) || text, mark, current) : locate(text, current))
    }
    return known.get(place)
  }
}
