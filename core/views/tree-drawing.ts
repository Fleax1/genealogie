import type { Branch } from '../tree/ancestors.ts'

/** Éléments communs aux arbres dessinés. Les coordonnées sont en pixels, avant zoom. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Trait entre des cartes : une suite de points, dont les angles sont arrondis au dessin. */
export interface TreeLine {
  points: [x: number, y: number][]
  /** Branche de l'ascendant direct que le trait relie. */
  branch?: Branch | undefined
  isDashed?: boolean
  /** Lien que Claude propose. */
  isDraft?: boolean
}

const CORNER = 10

export function linePath(points: TreeLine['points'], corner = CORNER): string {
  return points
    .map(([x, y], index) => {
      const before = points[index - 1]
      const after = points[index + 1]
      if (!before) return `M${x} ${y}`
      if (!after) return `L${x} ${y}`
      const [start, end] = [before, after].map(([px, py]) => {
        const length = Math.hypot(px - x, py - y) || 1
        const cut = Math.min(corner, length / 2) / length
        return `${x + (px - x) * cut} ${y + (py - y) * cut}`
      })
      return `L${start}Q${x} ${y} ${end}`
    })
    .join('')
}

/** Rectangle qui contient toutes les cartes, données par leur coin haut gauche. */
export function boundsOf(corners: readonly { x: number; y: number }[], card: { width: number; height: number }): Box {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y } of corners) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + card.width)
    bottom = Math.max(bottom, y + card.height)
  }
  return corners.length === 0 ? { x: 0, y: 0, width: 0, height: 0 } : { x: left, y: top, width: right - left, height: bottom - top }
}

export const isOverlapping = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
