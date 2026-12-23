import { describe, expect, it } from 'vitest'
import { ancestorsOf, directAncestors } from '../tree/ancestors.ts'
import { layoutAscent, threeGenerations } from './ascent-view.ts'
import { indexTree, type CompactFamily } from '../tree/compact.ts'
import { FAMILY_CARD } from './family-block.ts'
import { isOverlapping } from './tree-drawing.ts'

const treeOf = (families: CompactFamily[], size = 60) =>
  indexTree({
    importedAt: 1,
    people: Array.from({ length: size }, (_, id) => ({ id, given: `P${id}`, surname: 'Fictif', sex: id % 2 === 0 ? 'M' : 'F' })),
    families,
  })
const couple = (id: number, father: number, mother: number, ...children: number[]): CompactFamily => ({ id, partners: [father, mother], children })
const layout = (families: CompactFamily[], generations = 5, kept?: (tree: ReturnType<typeof ancestorsOf>) => ReadonlySet<number>) => {
  const tree = treeOf(families)
  const ancestors = ancestorsOf(tree, 1)
  return layoutAscent(tree, ancestors, { generations, kept: kept?.(ancestors) })
}
const regular = [couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 6, 7, 3), couple(103, 8, 9, 6)]
const sosas = (nodes: { sosa: bigint }[]) => nodes.map(({ sosa }) => Number(sosa)).toSorted((a, b) => a - b)

function expectNoOverlap(nodes: { x: number; y: number }[]) {
  const boxes = nodes.map(({ x, y }) => ({ x, y, ...FAMILY_CARD }))
  boxes.forEach((box, index) => expect(boxes.slice(index + 1).some((other) => isOverlapping(box, other))).toBe(false))
}

describe('arbre d’ascendance', () => {
  it('range les générations de gauche à droite, le père au-dessus de la mère', () => {
    const { nodes, lines } = layout(regular)
    const at = (sosa: bigint) => nodes.find((node) => node.sosa === sosa)!
    expect(sosas(nodes)).toEqual([1, 2, 3, 4, 5, 6, 7, 12, 13])
    expect(at(2n).x).toBeGreaterThan(at(1n).x)
    expect(at(2n).y).toBeLessThan(at(3n).y)
    expect(at(1n).y).toBeCloseTo((at(2n).y + at(3n).y) / 2)
    expect(at(13n)).toMatchObject({ id: 9, generation: 4, branch: 'mother-father' })
    expect(lines).toHaveLength(8)
    expectNoOverlap(nodes)
  })

  it('s’arrête à la génération demandée et dit s’il y a une suite', () => {
    const { nodes } = layout(regular, 3)
    expect(sosas(nodes)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(nodes.filter(({ hiddenParents }) => hiddenParents).map(({ sosa, hiddenParents }) => [sosa, hiddenParents])).toEqual([[6n, 2]])
  })

  it('garde à droite la place du bouton « +2 », seulement s’il y en a un', () => {
    const right = ({ nodes, bounds }: ReturnType<typeof layout>) => bounds.x + bounds.width - Math.max(...nodes.map(({ x }) => x + FAMILY_CARD.width))
    expect(right(layout(regular, 3))).toBeGreaterThan(20)
    expect(right(layout(regular, 5))).toBe(0)
  })

  it('cadre une personne avec ses parents et ses grands-parents', () => {
    const { nodes } = layout(regular)
    const box = threeGenerations(nodes, 3n)!
    const inside = nodes.filter(({ x, y }) => x >= box.x && y >= box.y && x + FAMILY_CARD.width <= box.x + box.width && y + FAMILY_CARD.height <= box.y + box.height)
    expect(sosas(inside)).toEqual([3, 6, 7, 12, 13])
    expect(threeGenerations(nodes, 99n)).toBeUndefined()
  })

  it('ne développe qu’une fois un ancêtre présent sur plusieurs branches', () => {
    const cousins = [couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 6, 7, 3), couple(103, 8, 9, 4, 6), couple(104, 10, 11, 8)]
    const { nodes } = layout(cousins)
    expect(sosas(nodes)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 16, 17])
    expect(nodes.filter(({ firstSosa }) => firstSosa).map(({ sosa, firstSosa }) => [sosa, firstSosa])).toEqual([[12n, 8n], [13n, 9n]])
    expectNoOverlap(nodes)
  })

  it('ne se perd pas dans une boucle', () => {
    expect(sosas(layout([couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 2, 7, 4)], 20).nodes)).toEqual([1, 2, 3, 4, 5, 9])
  })

  it('suit le filtre : une branche masquée disparaît, un simple passage est estompé', () => {
    const maternal = layout(regular, 5, (all) => directAncestors(all, { side: 'maternal' })).nodes
    expect(sosas(maternal)).toEqual([1, 3, 6, 7, 12, 13])
    expect(maternal.some(({ isOutside }) => isOutside)).toBe(false)
    const old = layout(regular, 5, (all) => directAncestors(all, { from: 4 })).nodes
    expect(sosas(old)).toEqual([1, 3, 6, 12, 13])
    expect(sosas(old.filter(({ isOutside }) => !isOutside))).toEqual([12, 13])
  })

  it('dessine dix générations complètes sans superposition et sans attendre', () => {
    const size = 1024
    const families = Array.from({ length: 511 }, (_, index) => couple(5000 + index, 2 * index + 2, 2 * index + 3, index + 1))
    const tree = treeOf(families, size)
    const start = performance.now()
    const { nodes } = layoutAscent(tree, ancestorsOf(tree, 1), { generations: 10 })
    expect(performance.now() - start).toBeLessThan(300)
    expect(nodes).toHaveLength(1023)
    expectNoOverlap(nodes)
  })

  it('est vide si la racine n’est plus dans l’arbre', () => {
    const tree = treeOf([])
    expect(layoutAscent(tree, ancestorsOf(tree, 999), { generations: 5 }).nodes).toEqual([])
  })
})
