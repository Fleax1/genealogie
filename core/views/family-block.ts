import type { Branch } from '../tree/ancestors.ts'
import { isDraftId } from '../tree/drafts.ts'
import type { RelativeTarget } from '../edit/relative-choices.ts'
import { boundsOf, type Box, type TreeLine } from './tree-drawing.ts'

/** Cartes, couples et fratries posés étage par étage : commun à la vue famille et à la descendance. */

export const FAMILY_CARD = { width: 96, height: 116 }
/** Écart entre deux cartes voisines. */
export const FAMILY_GAP = 12
/** Écart dans un couple, où passe le trait vers les enfants. */
const COUPLE_GAP = 20
const ROW = FAMILY_CARD.height + 60
/** Hauteur du trait d'union, au centre du portrait. */
export const UNION_Y = 33
/** Décalage des unions suivantes, pour que leurs traits ne se confondent pas. */
const UNION_STEP = 12
/** Trait horizontal d'une fratrie, au-dessus des cartes. */
export const BAR = 24
export const HALF = FAMILY_CARD.width / 2
/** Place d'un bouton « +2 » à côté d'une carte. */
export const FOLD_WIDTH = 40
export const COUPLE_HALF = HALF + COUPLE_GAP / 2

export interface FamilyNode {
  /** Stable d'un dessin à l'autre : une carte se déplace au lieu de disparaître. */
  key: string
  /** Absent pour un parent ou un conjoint inconnu. */
  id?: number
  /** Pour un inconnu : le lien qu'il aurait, prêt à être saisi. */
  missing?: RelativeTarget
  relation: string
  /** Ce qui s'écrit au bas de la carte : « par adoption ». */
  note?: string
  /** 0 pour la personne centrale, 1 pour ses parents, -1 pour ses enfants. */
  level: number
  /** Milieu du haut de la carte. */
  x: number
  y: number
  sex?: string | undefined
  branch?: Branch | undefined
  isCenter?: boolean
  /** La personne apparaît à plusieurs places. */
  isRepeated?: boolean
  /** Numéro d'Aboville, dans l'arbre de descendance. */
  number?: string | undefined
  /** Descendant déjà dessiné sous ce numéro : sa descendance n'est pas répétée. */
  firstNumber?: string | undefined
  /** Des enfants sont connus au-delà des générations affichées. */
  hasMore?: boolean
  /** Hors du filtre, gardé seulement pour relier ceux qui y sont. */
  isOutside?: boolean
  /** Personne que Claude propose. */
  isDraft?: boolean
}

/** Fratrie repliée : un bouton dit combien ils sont, à côté de la carte. */
export interface Fold {
  /** Personne dont la fratrie est repliée. */
  id: number
  count: number
  /** Milieu du bouton. */
  x: number
  y: number
}

export interface FamilyLayout {
  nodes: FamilyNode[]
  lines: TreeLine[]
  /** Points d'où partent les enfants d'une union. */
  dots: { x: number; y: number }[]
  bounds: Box
}

export interface FoldedLayout extends FamilyLayout {
  folds: Fold[]
}

export const topOf = (level: number) => -level * ROW

/** Partie d'un dessin, avec la place prise à chaque étage. */
export class Block {
  nodes: Omit<FamilyNode, 'key'>[] = []
  lines: TreeLine[] = []
  dots: { x: number; y: number }[] = []
  folds: Fold[] = []
  readonly spans = new Map<number, [left: number, right: number]>()

  add(card: Omit<FamilyNode, 'key' | 'y'>) {
    this.nodes.push({ ...card, y: topOf(card.level) })
    this.widen(card.level, card.x - HALF, card.x + HALF)
  }

  /** Bouton posé à l'extérieur de ce qui est déjà là. */
  fold(id: number, count: number, level: number, side: 1 | -1) {
    const edge = this.edge(level, side)
    this.folds.push({ id, count, x: edge + (side * FOLD_WIDTH) / 2, y: topOf(level) + FAMILY_CARD.height / 2 })
    this.widen(level, Math.min(edge, edge + side * FOLD_WIDTH), Math.max(edge, edge + side * FOLD_WIDTH))
  }

  absorb(other: Block, shift: number) {
    for (const fold of other.folds) this.folds.push({ ...fold, x: fold.x + shift })
    for (const node of other.nodes) this.nodes.push({ ...node, x: node.x + shift })
    for (const line of other.lines) this.lines.push({ ...line, points: line.points.map(([x, y]) => [x + shift, y]) })
    for (const dot of other.dots) this.dots.push({ ...dot, x: dot.x + shift })
    for (const [level, [left, right]] of other.spans) this.widen(level, left + shift, right + shift)
  }

  /** Plus petit décalage qui range `other` d'un côté sans rien toucher : 1 à droite, -1 à gauche. `origin` : point de `other` à placer. */
  clearance(other: Block, direction: 1 | -1, origin = 0): number {
    const shifts = [...other.spans].flatMap(([level, [left, right]]) => {
      const own = this.spans.get(level)
      return own ? [direction === 1 ? own[1] - left + origin + FAMILY_GAP : own[0] - right + origin - FAMILY_GAP] : []
    })
    if (shifts.length === 0) return direction * -Infinity
    return direction === 1 ? Math.max(...shifts) : Math.min(...shifts)
  }

  edge(level: number, direction: 1 | -1): number {
    return this.spans.get(level)![direction === 1 ? 1 : 0]
  }

  private widen(level: number, left: number, right: number) {
    const own = this.spans.get(level)
    this.spans.set(level, own ? [Math.min(own[0], left), Math.max(own[1], right)] : [left, right])
  }
}

/** Le plus à l'extérieur, dans la direction donnée. */
const outermost = (direction: 1 | -1, ...values: number[]) => (direction === 1 ? Math.max(...values) : Math.min(...values))

/** Trait qui descend d'une union, ou de la barre d'une fratrie, jusqu'à une carte. */
const descent = (fromX: number, fromY: number, x: number, level: number): TreeLine['points'] => {
  const top = topOf(level)
  return x === fromX ? [[x, fromY], [x, top]] : [[fromX, fromY], [fromX, top - BAR], [x, top - BAR], [x, top]]
}

export interface DrawnChild {
  block: Block
  branch?: Branch | undefined
  isDashed?: boolean
  isDraft?: boolean
}

export interface DrawnUnion {
  /** Sans identifiant : conjoint inconnu. Absent : conjoint masqué par le filtre. */
  partner?: { id?: number; missing?: RelativeTarget; relation: string; sex?: string | undefined; branch?: Branch | undefined }
  /** Vers l'étage du dessous, dans l'ordre d'affichage. */
  children: readonly DrawnChild[]
  isDashed?: boolean
  /** Le couple n'est que proposé. */
  isDraft?: boolean
  /** Couleurs des deux moitiés du trait d'union, quand il mène à un ascendant direct. */
  branches?: { own: Branch | undefined; partner: Branch | undefined }
}

/** Enfants d'une union côte à côte, et le milieu du groupe. Ce qui est posé est recopié : le groupe ne l'est qu'une fois, à sa place. */
function childGroup(children: readonly DrawnChild[]) {
  const group = new Block()
  const xs: number[] = []
  for (const { block } of children) {
    const shift = xs.length === 0 ? 0 : group.clearance(block, 1)
    group.absorb(block, shift)
    xs.push(shift)
  }
  return { block: group, xs, center: ((xs[0] ?? 0) + (xs.at(-1) ?? 0)) / 2 }
}

/** Unions d'une personne déjà placée en `x` : conjoints l'un après l'autre, chaque fratrie sous son union. */
export function addUnions(block: Block, { x, level }: { x: number; level: number }, unions: readonly DrawnUnion[], side: 1 | -1, firstRank = 0) {
  let last = x
  for (const [index, { partner, children, isDashed = false, isDraft = false, branches }] of unions.entries()) {
    const group = childGroup(children)
    const middle = outermost(side, last + side * COUPLE_HALF, block.clearance(group.block, side, group.center))
    const y = topOf(level) + UNION_Y + (firstRank + index) * UNION_STEP
    const partnerX = middle + side * COUPLE_HALF
    if (partner) block.add({ level, x: partnerX, ...partner })
    const [start, end] = [x + side * HALF, partner ? partnerX - side * HALF : middle]
    if (branches) {
      block.lines.push({ points: [[start, y], [middle, y]], branch: branches.own, isDashed, isDraft })
      if (partner) block.lines.push({ points: [[end, y], [middle, y]], branch: branches.partner, isDashed, isDraft })
    } else block.lines.push({ points: [[start, y], [end, y]], isDashed, isDraft })
    if (children.length > 0) {
      const shift = middle - group.center
      block.absorb(group.block, shift)
      for (const [rank, child] of children.entries()) {
        block.lines.push({ points: descent(middle, y, shift + group.xs[rank]!, level - 1), branch: child.branch, isDashed: isDashed || (child.isDashed ?? false), isDraft: child.isDraft ?? false })
      }
    }
    block.dots.push({ x: middle, y })
    last = partner ? partnerX : middle
  }
}

/** Dessin terminé : clés stables, personnes répétées repérées, limites calculées. */
export function finish({ nodes: cards, lines, dots, folds }: Block): FoldedLayout {
  const counts = new Map<number, number>()
  for (const { id } of cards) if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1)
  const seen = new Map<string, number>()
  const nodes = cards.map((node): FamilyNode => {
    const name = node.id === undefined ? `inconnu.${node.level}` : String(node.id)
    const rank = seen.get(name) ?? 0
    seen.set(name, rank + 1)
    return { ...node, key: rank === 0 ? name : `${name}#${rank}`, ...(node.id !== undefined && counts.get(node.id)! > 1 && { isRepeated: true }), ...(isDraftId(node.id) && { isDraft: true }) }
  })
  const bounds = boundsOf(nodes.map(({ x, y }) => ({ x: x - HALF, y })), FAMILY_CARD)
  const left = Math.min(bounds.x, ...folds.map(({ x }) => x - FOLD_WIDTH / 2))
  const right = Math.max(bounds.x + bounds.width, ...folds.map(({ x }) => x + FOLD_WIDTH / 2))
  return { nodes, lines, dots, folds, bounds: { ...bounds, x: left, width: right - left } }
}
