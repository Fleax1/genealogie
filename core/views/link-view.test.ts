import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily } from '../tree/compact.ts'
import { FAMILY_CARD } from './family-view.ts'
import { layoutAlliance, layoutBlood } from './link-view.ts'
import { bloodLinks, relationshipBetween } from '../tree/relationship.ts'
import { isOverlapping } from './tree-drawing.ts'

const treeOf = (...families: Omit<CompactFamily, 'id'>[]) =>
  indexTree({
    importedAt: 1,
    people: Array.from({ length: 60 }, (_, id) => ({ id, given: `P${id}`, surname: '', sex: id % 2 === 0 ? 'M' : 'F' })),
    families: families.map((family, id) => ({ id, ...family })),
  })
const cousins = treeOf({ partners: [2, 3], children: [10, 20] }, { partners: [10, 11], children: [12] }, { partners: [20, 21], children: [22] }, { partners: [22, 23], children: [24] })
const blood = (tree: typeof cousins, first: number, second: number) => layoutBlood(tree, first, second, bloodLinks(tree, first, second).links[0]!)
const at = (layout: ReturnType<typeof layoutBlood>, id: number) => layout.nodes.find((node) => node.id === id)!
const expectNoOverlap = ({ nodes }: ReturnType<typeof layoutBlood>) => {
  const boxes = nodes.map(({ x, y }) => ({ x: x - FAMILY_CARD.width / 2, y, ...FAMILY_CARD }))
  boxes.forEach((box, index) => expect(boxes.slice(index + 1).some((other) => isOverlapping(box, other))).toBe(false))
}

describe('schéma d’un lien', () => {
  it('fait descendre les deux lignées côte à côte depuis le couple', () => {
    const layout = blood(cousins, 12, 24)
    expect(layout.nodes.map(({ id }) => id).toSorted((a, b) => a! - b!)).toEqual([2, 3, 10, 12, 20, 22, 24])
    expect(at(layout, 2).y).toBe(at(layout, 3).y)
    expect(at(layout, 10)).toMatchObject({ x: at(layout, 12).x, y: at(layout, 20).y, relation: 'Père de P12' })
    expect(at(layout, 12).x).toBeLessThan(at(layout, 24).x)
    expect(at(layout, 24).y).toBeGreaterThan(at(layout, 12).y)
    expect(at(layout, 20).relation).toBe('Grand-père de P24')
    expect(layout.nodes.filter(({ isCenter }) => isCenter).map(({ id }) => id)).toEqual([12, 24])
    expectNoOverlap(layout)
  })

  it('n’a qu’une lignée en ligne directe', () => {
    const layout = blood(cousins, 2, 24)
    expect(layout.nodes.map(({ id }) => id)).toEqual([2, 20, 22, 24])
    expect(new Set(layout.nodes.map(({ x }) => x)).size).toBe(1)
    expect(layout.lines).toHaveLength(3)
    expect(at(layout, 2)).toMatchObject({ isCenter: true, relation: 'Arrière-grand-père de P24' })
  })

  it('relie une fratrie sans parent connu', () => {
    const layout = blood(treeOf({ partners: [], children: [10, 20] }), 10, 20)
    expect(layout.nodes).toHaveLength(2)
    expect(layout.lines).toHaveLength(1)
  })

  it('met en pointillés la seule filiation peu sûre', () => {
    const tree = treeOf({ partners: [2, 3], children: [10, 20], pedigrees: { 20: 'ADOPTED' } }, { partners: [20, 21], children: [22] })
    expect(blood(tree, 10, 22).lines.filter(({ isDashed }) => isDashed)).toHaveLength(1)
    expect(blood(cousins, 12, 22).lines.some(({ isDashed }) => isDashed)).toBe(false)
  })

  it('met les conjoints d’une alliance à la même hauteur, sans superposition', () => {
    const tree = treeOf(
      { partners: [2, 3], children: [10, 20] }, { partners: [10, 11], children: [] },
      { partners: [30, 31], children: [11, 33] }, { partners: [33, 34], children: [36] },
    )
    for (const [first, second] of [[20, 36], [10, 36], [20, 11], [10, 11], [2, 31], [36, 20]] as const) {
      const relationship = relationshipBetween(tree, first, second)
      if (relationship.type !== 'alliance') throw new Error('Alliance attendue')
      const layout = layoutAlliance(tree, first, second, relationship.link)
      expect(at(layout, 10).y).toBe(at(layout, 11).y)
      expect(layout.nodes.filter(({ isCenter }) => isCenter).map(({ id }) => id)).toEqual([first, second])
      expectNoOverlap(layout)
    }
  })
})
