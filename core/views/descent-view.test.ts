import { describe, expect, it } from 'vitest'
import { ancestorsOf, directAncestors } from '../tree/ancestors.ts'
import { indexTree, type CompactFamily } from '../tree/compact.ts'
import { descendantsOf } from '../tree/descendants.ts'
import { layoutDescent, type DescentOptions } from './descent-view.ts'
import { FAMILY_CARD, type FamilyNode } from './family-block.ts'
import { isOverlapping } from './tree-drawing.ts'

const treeOf = (families: CompactFamily[], size = 60) =>
  indexTree({
    importedAt: 1,
    people: Array.from({ length: size }, (_, id) => ({ id, given: `P${id}`, surname: 'Fictif', sex: id % 2 === 0 ? 'M' : 'F' })),
    families,
  })
const family = (id: number, partners: number[], children: number[], more: Partial<CompactFamily> = {}): CompactFamily => ({ id, partners, children, ...more })
const layout = (families: CompactFamily[], centerId = 2, options: Partial<DescentOptions> = {}) => {
  const tree = treeOf(families)
  return layoutDescent(tree, descendantsOf(tree, centerId)!, { generations: 10, ...options })
}
const regular = [family(100, [2, 3], [4, 5]), family(101, [4, 7], [8]), family(102, [6, 5], [10, 12])]
const at = (nodes: FamilyNode[], number: string) => nodes.find((node) => node.number === number)!
const ids = (nodes: FamilyNode[]) => nodes.map(({ id }) => id).toSorted((a, b) => a! - b!)

function expectNoOverlap(nodes: FamilyNode[]) {
  const boxes = nodes.map(({ x, y }) => ({ x, y, ...FAMILY_CARD }))
  boxes.forEach((box, index) => expect(boxes.slice(index + 1).some((other) => isOverlapping(box, other))).toBe(false))
}

describe('arbre de descendance', () => {
  it('descend d’une génération à l’autre, chaque conjoint à côté du descendant', () => {
    const { nodes, dots } = layout(regular)
    expect(ids(nodes)).toEqual([2, 3, 4, 5, 6, 7, 8, 10, 12])
    expect(at(nodes, '1')).toMatchObject({ id: 2, isCenter: true, level: 0 })
    expect(at(nodes, '1.1').y).toBeGreaterThan(at(nodes, '1').y)
    expect(at(nodes, '1.1').x).toBeLessThan(at(nodes, '1.2').x)
    expect(at(nodes, '1.2.2')).toMatchObject({ id: 12, relation: 'Petit-fils' })
    const partner = nodes.find(({ id }) => id === 6)!
    expect(partner).toMatchObject({ relation: 'Conjoint d’un descendant', y: at(nodes, '1.2').y })
    expect(partner.number).toBeUndefined()
    expect(dots).toHaveLength(3)
    expectNoOverlap(nodes)
  })

  it('s’arrête à la génération demandée et dit s’il y a une suite', () => {
    const { nodes } = layout(regular, 2, { generations: 2 })
    // Les conjoints de la dernière génération restent visibles.
    expect(ids(nodes)).toEqual([2, 3, 4, 5, 6, 7])
    expect(nodes.filter(({ hasMore }) => hasMore).map(({ number }) => number)).toEqual(['1.1', '1.2'])
    expect(layout(regular).nodes.some(({ hasMore }) => hasMore)).toBe(false)
  })

  it('range plusieurs unions côte à côte, avec un conjoint inconnu', () => {
    const { nodes } = layout([family(100, [2, 3], [4, 6]), family(101, [2, 5], [8]), family(102, [2], [10])])
    expect(['1.1', '1.2', '1.3', '1.4'].map((number) => at(nodes, number).id)).toEqual([4, 6, 8, 10])
    expect(nodes.find(({ id }) => id === undefined)).toMatchObject({ relation: 'Conjoint inconnu', level: 0 })
    expectNoOverlap(nodes)
  })

  it('ne répète pas la descendance de cousins mariés', () => {
    const { nodes } = layout([family(100, [2, 3], [4, 6]), family(101, [4, 5], [8]), family(102, [6, 7], [9]), family(103, [8, 9], [10]), family(104, [10, 11], [12])])
    expect(at(nodes, '1.2.1.1')).toMatchObject({ id: 10, firstNumber: '1.1.1.1', isRepeated: true })
    expect(nodes.filter(({ id }) => id === 12)).toHaveLength(1)
    expectNoOverlap(nodes)
  })

  it('relie un enfant adopté par un trait en pointillé, sans numéro', () => {
    const { nodes, lines } = layout([family(100, [2, 3], [4, 6], { pedigrees: { 6: 'ADOPTED' } })])
    expect(nodes.find(({ id }) => id === 6)).toMatchObject({ number: undefined, relation: 'Fils, par adoption' })
    expect(lines.filter(({ isDashed }) => isDashed)).toHaveLength(1)
  })

  it('colore la lignée qui mène à l’individu racine', () => {
    const tree = treeOf(regular)
    const { nodes, lines } = layoutDescent(tree, descendantsOf(tree, 2)!, { generations: 10, ancestors: ancestorsOf(tree, 10) })
    // 10 est la racine ; 6 et 5 sont ses parents, 2 et 3 ses grands-parents maternels.
    expect(Object.fromEntries(nodes.filter(({ branch }) => branch).map(({ id, branch }) => [id, branch]))).toEqual({
      2: 'mother-father', 3: 'mother-mother', 5: 'mother-father', 6: 'father-father',
    })
    expect(lines.filter(({ branch }) => branch).map(({ branch }) => branch).toSorted()).toEqual(['father-father', 'mother-father', 'mother-father', 'mother-father', 'mother-mother'].toSorted())
  })

  it('suit le filtre : seule la lignée de la racine reste, avec ses numéros', () => {
    const tree = treeOf(regular)
    const ancestors = ancestorsOf(tree, 12)
    const shown = (kept: ReadonlySet<number>) => layoutDescent(tree, descendantsOf(tree, 2)!, { generations: 10, kept, ancestors }).nodes
    const direct = shown(directAncestors(ancestors))
    expect(ids(direct)).toEqual([2, 3, 5, 6, 12])
    expect(at(direct, '1.2.2').id).toBe(12)
    expect(direct.some(({ isOutside }) => isOutside)).toBe(false)
    // Un simple passage vers une personne gardée est estompé, sauf la personne de départ.
    const only = shown(new Set([12]))
    expect(only.map(({ id, isOutside }) => [id, isOutside ?? false]).toSorted()).toEqual([[12, false], [2, false], [5, true]].toSorted())
    // Quelqu'un hors du filtre reste affiché au centre.
    expect(ids(layout(regular, 4, { kept: new Set([12]) }).nodes)).toEqual([4])
  })

  it('dessine une grande descendance sans superposition et sans attendre', () => {
    // Trois enfants par couple sur sept générations : 1 093 descendants et leurs conjoints.
    const size = 1093
    const families = Array.from({ length: 364 }, (_, index) => family(5000 + index, [index, size + index], [3 * index + 1, 3 * index + 2, 3 * index + 3]))
    const tree = treeOf(families, 2 * size)
    const start = performance.now()
    const { nodes } = layoutDescent(tree, descendantsOf(tree, 0)!, { generations: 7 })
    expect(performance.now() - start).toBeLessThan(300)
    expect(nodes).toHaveLength(1093 + 364)
    expectNoOverlap(nodes)
  })
})
