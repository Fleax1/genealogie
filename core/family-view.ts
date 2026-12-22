import { branchOf, parentageOf, type Branch } from './ancestors.ts'
import type { CompactFamily, TreeIndex } from './compact.ts'
import {
  ancestorLabel, descendantLabel, descendantPartnerLabel, halfSiblingLabel, otherPartnerLabel, partnerLabel, siblingLabel,
} from './kinship.ts'
import { boundsOf, type Box, type TreeLine } from './tree-drawing.ts'

export const FAMILY_CARD = { width: 124, height: 138 }
/** Écart entre deux cartes voisines. */
export const FAMILY_GAP = 16
/** Écart dans un couple, où passe le trait vers les enfants. */
const COUPLE_GAP = 40
const ROW = FAMILY_CARD.height + 60
/** Hauteur du trait d'union, au centre du portrait. */
const UNION_Y = 42
/** Décalage des unions suivantes, pour que leurs traits ne se confondent pas. */
const UNION_STEP = 12
/** Trait horizontal d'une fratrie, au-dessus des cartes. */
const BAR = 24
const HALF = FAMILY_CARD.width / 2
const COUPLE_HALF = HALF + COUPLE_GAP / 2

export interface FamilyOptions {
  /** Générations au-dessus et en dessous de la personne centrale. */
  up: number
  down: number
  /** Frères et sœurs, oncles et tantes, autres unions des parents. */
  hasCollaterals: boolean
  /** Filtre « Ancêtres directs ». La personne centrale reste affichée. */
  isKept?: ((id: number) => boolean) | undefined
}

export interface FamilyNode {
  /** Stable d'un dessin à l'autre : une carte se déplace au lieu de disparaître. */
  key: string
  /** Absent pour un parent ou un conjoint inconnu. */
  id?: number
  relation: string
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
}

export interface FamilyLayout {
  nodes: FamilyNode[]
  lines: TreeLine[]
  /** Points d'où partent les enfants d'une union. */
  dots: { x: number; y: number }[]
  bounds: Box
}

const topOf = (level: number) => -level * ROW

/** Partie du dessin, avec la place prise à chaque étage. */
class Block {
  nodes: Omit<FamilyNode, 'key'>[] = []
  lines: TreeLine[] = []
  dots: { x: number; y: number }[] = []
  readonly spans = new Map<number, [left: number, right: number]>()

  add(card: Omit<FamilyNode, 'key' | 'y'>) {
    this.nodes.push({ ...card, y: topOf(card.level) })
    this.widen(card.level, card.x - HALF, card.x + HALF)
  }

  absorb(other: Block, shift: number) {
    for (const node of other.nodes) this.nodes.push({ ...node, x: node.x + shift })
    for (const line of other.lines) this.lines.push({ ...line, points: line.points.map(([x, y]) => [x + shift, y]) })
    for (const dot of other.dots) this.dots.push({ ...dot, x: dot.x + shift })
    for (const [level, [left, right]] of other.spans) this.widen(level, left + shift, right + shift)
  }

  /** Plus petit décalage qui range `other` d'un côté sans rien toucher : 1 à droite, -1 à gauche. */
  clearance(other: Block, direction: 1 | -1): number {
    const shifts = [...other.spans].flatMap(([level, [left, right]]) => {
      const own = this.spans.get(level)
      return own ? [direction === 1 ? own[1] - left + FAMILY_GAP : own[0] - right - FAMILY_GAP] : []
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

export function layoutFamily(tree: TreeIndex, centerId: number, options: FamilyOptions): FamilyLayout {
  const { personOf, unions } = tree
  const isKept = (id: number) => personOf.has(id) && (!options.isKept || options.isKept(id))
  const sexOf = (id: number) => personOf.get(id)?.sex
  const card = (id: number, level: number, relation: string, x = 0) => ({ id, level, relation, x, sex: sexOf(id) })

  /** Trait qui descend d'une union, ou de la barre d'une fratrie, jusqu'à une carte. */
  const descent = (fromX: number, fromY: number, x: number, level: number): TreeLine['points'] => {
    const top = topOf(level)
    return x === fromX ? [[x, fromY], [x, top]] : [[fromX, fromY], [fromX, top - BAR], [x, top - BAR], [x, top]]
  }

  /** Enfants d'une union côte à côte, centrés sur 0. */
  function childGroup(children: readonly number[], build: (id: number) => Block) {
    const group = new Block()
    const xs: number[] = []
    for (const id of children) {
      const block = build(id)
      const shift = xs.length === 0 ? 0 : group.clearance(block, 1)
      group.absorb(block, shift)
      xs.push(shift)
    }
    const middle = ((xs[0] ?? 0) + (xs.at(-1) ?? 0)) / 2
    const centered = new Block()
    centered.absorb(group, -middle)
    return { block: centered, xs: xs.map((x) => x - middle) }
  }

  /** Unions d'une personne déjà placée en `x` : conjoints l'un après l'autre, chaque fratrie sous son union. */
  function addUnions(
    block: Block,
    person: { id: number; x: number; level: number },
    families: readonly CompactFamily[],
    side: 1 | -1,
    draw: { partner: (sex?: string) => string; child?: (id: number) => Block; exclude?: ReadonlySet<number>; isDashed?: boolean; rank?: number },
  ) {
    const { id, x, level } = person
    let last = x
    let rank = draw.rank ?? 0
    for (const family of families) {
      const others = family.partners.filter((one) => one !== id)
      const partner = others.find(isKept)
      const children = draw.child ? family.children.filter((one) => isKept(one) && !draw.exclude?.has(one)) : []
      // Un conjoint masqué par le filtre ne compte pas comme inconnu, et une union sans rien à montrer disparaît.
      if (partner === undefined && children.length === 0) continue
      const group = childGroup(children, draw.child ?? (() => new Block()))
      const middle = outermost(side, last + side * COUPLE_HALF, block.clearance(group.block, side))
      const y = topOf(level) + UNION_Y + rank * UNION_STEP
      const isDashed = draw.isDashed ?? false
      const isHidden = partner === undefined && others.length > 0
      const partnerX = middle + side * COUPLE_HALF
      if (partner !== undefined) block.add(card(partner, level, draw.partner(sexOf(partner)), partnerX))
      else if (!isHidden) block.add({ level, relation: 'Conjoint inconnu', x: partnerX })
      block.lines.push({ points: [[x + side * HALF, y], [isHidden ? middle : partnerX - side * HALF, y]], isDashed })
      if (children.length > 0) {
        block.absorb(group.block, middle)
        for (const childX of group.xs) block.lines.push({ points: descent(middle, y, middle + childX, level - 1), isDashed })
      }
      block.dots.push({ x: middle, y })
      last = isHidden ? middle : partnerX
      rank++
    }
  }

  function descendants(id: number, level: number, side: 1 | -1): Block {
    const block = new Block()
    const depth = options.down + level
    block.add({ ...card(id, level, level === 0 ? 'Personne centrale' : descendantLabel(-level, sexOf(id))), ...(level === 0 && { isCenter: true }) })
    if (level < 0 && depth <= 0) return block
    addUnions(block, { id, x: 0, level }, unions.get(id) ?? [], side, {
      partner: level === 0 ? partnerLabel : descendantPartnerLabel,
      ...(depth > 0 && { child: (child: number) => descendants(child, level - 1, 1) }),
    })
    return block
  }

  interface Parents {
    father?: number
    mother?: number
    family: CompactFamily
  }

  /** Parents d'une personne placée en 0. Renvoie la place des parents connus. */
  function addParents(block: Block, id: number, level: number, sosa: bigint | undefined): Parents | undefined {
    if (level >= options.up) return undefined
    const parentage = parentageOf(tree, id)
    // Sans aucun parent connu, le filtre ne laisse que les personnes qu'il garde.
    if (!parentage && options.isKept) return undefined
    const isAdoptive = parentage?.isAdoptive ?? false
    const slot = (parent: number | undefined, side: 1 | -1) => {
      const own = sosa === undefined || isAdoptive ? undefined : sosa * 2n + (side === 1 ? 1n : 0n)
      const branch = own === undefined ? undefined : branchOf(own)
      if (parent !== undefined) return isKept(parent) ? { block: ancestor(parent, level + 1, side, own, isAdoptive), branch, id: parent } : undefined
      if (options.isKept) return undefined
      const unknown = new Block()
      unknown.add({ level: level + 1, relation: side === 1 ? 'Mère inconnue' : 'Père inconnu', x: 0, sex: side === 1 ? 'F' : 'M' })
      return { block: unknown, branch: undefined, id: undefined }
    }
    const father = slot(parentage?.father, -1)
    const mother = slot(parentage?.mother, 1)
    if (!father && !mother) return undefined

    const y = topOf(level + 1) + UNION_Y
    const half = father && mother ? Math.max(father.block.clearance(mother.block, 1) / 2, COUPLE_HALF) : 0
    const isUnknown = !parentage
    if (father) block.absorb(father.block, -half)
    if (mother) block.absorb(mother.block, half)
    if (father && mother) {
      block.lines.push(
        { points: [[-half + HALF, y], [0, y]], branch: father.branch, isDashed: isAdoptive || father.id === undefined },
        { points: [[half - HALF, y], [0, y]], branch: mother.branch, isDashed: isAdoptive || mother.id === undefined },
      )
      block.dots.push({ x: 0, y })
    }
    block.lines.push({
      points: [[0, father && mother ? y : topOf(level + 1) + FAMILY_CARD.height], [0, topOf(level)]],
      branch: sosa === undefined || isUnknown ? undefined : branchOf(sosa),
      isDashed: isAdoptive || isUnknown,
    })
    if (!parentage) return undefined
    return {
      family: parentage.family,
      ...(father?.id !== undefined && { father: -half }),
      ...(mother?.id !== undefined && { mother: half }),
    }
  }

  /** Fratrie, vers l'extérieur, reliée au trait qui descend des parents. */
  function addSiblings(block: Block, id: number, x: number, level: number, side: 1 | -1, family: CompactFamily) {
    if (!options.hasCollaterals) return
    const siblings = [...new Set(family.children)].filter((one) => one !== id && isKept(one))
    // Posés du plus proche au plus éloigné : à gauche aussi, la fratrie se lit dans l'ordre du fichier.
    for (const sibling of side === 1 ? siblings : siblings.toReversed()) {
      const place = block.edge(level, side) + side * (FAMILY_GAP + HALF)
      block.add(card(sibling, level, siblingLabel(level, sexOf(sibling)), place))
      const top = topOf(level)
      block.lines.push({ points: [[x, top - BAR], [place, top - BAR], [place, top]] })
    }
  }

  /** Un ascendant et tout ce qui est au-dessus. Sa fratrie va vers l'extérieur du couple. */
  function ancestor(id: number, level: number, side: 1 | -1, sosa: bigint | undefined, isAdoptive: boolean): Block {
    const block = new Block()
    const relation = ancestorLabel(level, sexOf(id)) + (isAdoptive ? ', par adoption' : '')
    block.add({ ...card(id, level, relation), branch: sosa === undefined ? undefined : branchOf(sosa) })
    const parents = addParents(block, id, level, sosa)
    // Celle des parents attend leurs autres unions, qui se placent juste à côté d'eux.
    if (parents && level > 1) addSiblings(block, id, 0, level, side, parents.family)
    return block
  }

  const block = descendants(centerId, 0, -1)
  const parents = addParents(block, centerId, 0, 1n)
  if (parents) {
    addSiblings(block, centerId, 0, 0, 1, parents.family)
    const { father, mother } = parentageOf(tree, centerId)!
    const shown = new Set([centerId, ...parents.family.children])
    const parentSides = [
      { id: father, x: parents.father, side: -1 as const },
      { id: mother, x: parents.mother, side: 1 as const },
    ]
    for (const { id, x, side } of parentSides) {
      if (id === undefined || x === undefined) continue
      if (options.hasCollaterals) {
        const others = (unions.get(id) ?? []).filter((family) => family !== parents.family)
        addUnions(block, { id, x, level: 1 }, others, side, {
          partner: () => otherPartnerLabel(sexOf(id)),
          child: (child) => {
            const leaf = new Block()
            leaf.add(card(child, 0, halfSiblingLabel(sexOf(child))))
            return leaf
          },
          exclude: shown,
          isDashed: true,
          rank: 1,
        })
      }
      const above = options.up > 1 ? parentageOf(tree, id) : undefined
      if (above && [above.father, above.mother].some((one) => one !== undefined && isKept(one))) {
        addSiblings(block, id, x, 1, side, above.family)
      }
    }
  }

  const counts = new Map<number, number>()
  for (const { id } of block.nodes) if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1)
  const seen = new Map<string, number>()
  const nodes = block.nodes.map((node): FamilyNode => {
    const name = node.id === undefined ? `inconnu.${node.level}` : String(node.id)
    const rank = seen.get(name) ?? 0
    seen.set(name, rank + 1)
    return { ...node, key: rank === 0 ? name : `${name}#${rank}`, ...(node.id !== undefined && counts.get(node.id)! > 1 && { isRepeated: true }) }
  })
  const corners = nodes.map(({ x, y }) => ({ x: x - HALF, y }))
  return { nodes, lines: block.lines, dots: block.dots, bounds: boundsOf(corners, FAMILY_CARD) }
}
