import { branchOf, generationOf, parentageOf, type Ancestors, type Branch } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { isDraftId, isDraftLink } from '../tree/drafts.ts'
import { FAMILY_CARD, FOLD_WIDTH } from './family-block.ts'
import { boundsOf, type Box, type TreeLine } from './tree-drawing.ts'

const COLUMN = FAMILY_CARD.width + 34
const ROW = FAMILY_CARD.height + 14
const MIDDLE = FAMILY_CARD.height / 2

export interface AscentNode {
  id: number
  sosa: bigint
  generation: number
  /** Coin haut gauche. */
  x: number
  y: number
  sex?: string | undefined
  branch?: Branch | undefined
  /** Ancêtre déjà dessiné ailleurs sous ce numéro : son ascendance n'est pas répétée. */
  firstSosa?: bigint
  /** Parents connus au-delà des générations affichées. */
  hiddenParents?: number
  /** Hors du filtre, gardé seulement pour relier ceux qui y sont. */
  isOutside?: boolean
  /** Personne que Claude propose. */
  isDraft?: boolean
}

export interface AscentLayout {
  nodes: AscentNode[]
  lines: TreeLine[]
  bounds: Box
}

export interface AscentOptions {
  generations: number
  /** Personnes gardées par le filtre « Ancêtres directs », quand il est actif. */
  kept?: ReadonlySet<number> | undefined
}

/** Ascendance de gauche à droite, avec les cartes de la vue famille. Seule la première place d'un ancêtre est développée : le dessin reste borné. */
export function layoutAscent(tree: TreeIndex, { rootId, numbers }: Ancestors, { generations, kept }: AscentOptions): AscentLayout {
  if (!numbers.has(rootId)) return { nodes: [], lines: [], bounds: boundsOf([], FAMILY_CARD) }

  interface Place {
    node: AscentNode
    child: Place | undefined
    parents: Place[]
    isShown: boolean
    /** Le lien avec son enfant n'est que proposé. */
    isDraftLink: boolean
  }
  const first = new Map<number, bigint>()
  const place = (id: number, sosa: bigint, child?: Place, isDraft = false): Place => ({
    node: {
      id, sosa, generation: generationOf(sosa), x: 0, y: 0, sex: tree.personOf.get(id)?.sex, branch: branchOf(sosa),
      ...(kept && !kept.has(id) && { isOutside: true }),
      ...(isDraftId(id) && { isDraft: true }),
    },
    child,
    parents: [],
    isShown: !kept || kept.has(id),
    isDraftLink: isDraft,
  })
  const isLoop = (id: number, from: Place) => {
    for (let one: Place | undefined = from; one; one = one.child) if (one.node.id === id) return true
    return false
  }
  // Génération par génération : la place développée est celle du plus petit numéro.
  const root = place(rootId, 1n)
  const places = [root]
  for (const one of places) {
    const { node } = one
    const firstSosa = first.get(node.id)
    if (firstSosa !== undefined) {
      node.firstSosa = firstSosa
      continue
    }
    first.set(node.id, node.sosa)
    const parentage = parentageOf(tree, node.id)
    if (!parentage || parentage.isAdoptive) continue
    const known = [[parentage.father, node.sosa * 2n], [parentage.mother, node.sosa * 2n + 1n]] as const
    const parents = known.flatMap(([id, sosa]) => (id === undefined || isLoop(id, one) ? [] : [place(id, sosa, one, [id, node.id].some((member) => isDraftLink(tree, parentage.family.id, member)))]))
    if (node.generation >= generations) {
      if (parents.length > 0) node.hiddenParents = parents.length
      continue
    }
    one.parents = parents
    places.push(...parents)
  }

  // Des plus anciens vers la racine : une place reste si elle est gardée ou mène à une place gardée.
  for (const one of places.toReversed()) if (one.isShown && one.child) one.child.isShown = true
  root.isShown = true
  const shown = places.filter(({ isShown }) => isShown)
  for (const one of shown) one.parents = one.parents.filter(({ isShown }) => isShown)

  // Une ligne par bout de branche, de haut en bas, sans récursion : un arbre peut être très profond.
  let row = 0
  const stack = [root]
  for (let one = stack.pop(); one; one = stack.pop()) {
    one.node.x = (one.node.generation - 1) * COLUMN
    if (one.parents.length === 0) one.node.y = row++ * ROW
    else stack.push(...one.parents.toReversed())
  }
  const lines: TreeLine[] = []
  for (const { node, parents } of shown.toReversed()) {
    if (parents.length === 0) continue
    node.y = (parents[0]!.node.y + parents.at(-1)!.node.y) / 2
    const [right, from] = [node.x + FAMILY_CARD.width, node.y + MIDDLE]
    const bend = (right + node.x + COLUMN) / 2
    for (const { node: parent, isDraftLink: isDraft } of parents) {
      const to = parent.y + MIDDLE
      lines.push({ points: from === to ? [[right, from], [parent.x, to]] : [[right, from], [bend, from], [bend, to], [parent.x, to]], branch: parent.branch, isDraft })
    }
  }
  const nodes = shown.map(({ node }) => node)
  const bounds = boundsOf(nodes, FAMILY_CARD)
  const right = Math.max(bounds.x + bounds.width, ...nodes.flatMap(({ x, hiddenParents }) => (hiddenParents ? [x + FAMILY_CARD.width + FOLD_WIDTH] : [])))
  return { nodes, lines, bounds: { ...bounds, width: right - bounds.x } }
}

/** Cadre d'une personne, de ses parents et de ses grands-parents : ce qu'un téléphone montre d'un coup. */
export function threeGenerations(nodes: readonly AscentNode[], sosa: bigint): Box | undefined {
  const family = nodes.filter((node) => [0n, 1n, 2n].some((up) => node.sosa >> up === sosa))
  if (family.length === 0) return undefined
  const box = boundsOf(family, FAMILY_CARD)
  return family.some(({ hiddenParents }) => hiddenParents) ? { ...box, width: box.width + FOLD_WIDTH } : box
}
