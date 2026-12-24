import { describe, expect, it } from 'vitest'
import { ancestorsOf } from '../tree/ancestors.ts'
import { indexTree, type CompactFamily, type TreeIndex } from '../tree/compact.ts'
import { FAMILY_CARD, FAMILY_GAP, layoutFamily, type FamilyNode, type FamilyOptions } from './family-view.ts'
import { ancestorLabel, descendantLabel, siblingLabel } from '../tree/kinship.ts'
import { linePath } from './tree-drawing.ts'

/** Les identifiants pairs sont des hommes. */
const treeOf = (families: CompactFamily[], size = 80) =>
  indexTree({
    importedAt: 1,
    people: Array.from({ length: size }, (_, id) => ({ id, given: `P${id}`, surname: 'Fictif', sex: id % 2 === 0 ? 'M' : 'F' })),
    families,
  })
const couple = (id: number, father: number, mother: number, ...children: number[]): CompactFamily => ({ id, partners: [father, mother], children })

const layout = (tree: TreeIndex, options: Partial<FamilyOptions> = {}, center = 10) =>
  layoutFamily(tree, center, { up: 3, down: 1, hasCollaterals: true, ...options })
const ids = (nodes: readonly FamilyNode[]) => nodes.flatMap(({ id }) => id ?? []).toSorted((a, b) => a - b)

/** Personne 10, ses parents 2 et 3, ses grands-parents 4 à 7, sa femme 11 et deux enfants. */
const families = [
  couple(100, 2, 3, 10, 13),
  couple(101, 4, 5, 2, 20, 21),
  couple(102, 6, 7, 3, 23),
  couple(103, 10, 11, 14, 15),
  couple(104, 30, 3, 32, 33),
  couple(105, 2, 35, 36),
]

/** Aucune carte n'en touche une autre. */
function expectNoOverlap(nodes: readonly FamilyNode[]) {
  const rows = Map.groupBy(nodes, ({ level }) => level)
  for (const row of rows.values()) {
    const xs = row.map(({ x }) => x).toSorted((a, b) => a - b)
    xs.forEach((x, index) => {
      if (index > 0) expect(x - xs[index - 1]!).toBeGreaterThanOrEqual(FAMILY_CARD.width + FAMILY_GAP - 0.001)
    })
    expect(new Set(row.map(({ y }) => y)).size).toBe(1)
  }
}

describe('vue famille', () => {
  const { nodes, lines } = layout(treeOf(families))
  const at = (id: number) => nodes.find((node) => node.id === id)!

  it('place chacun à son étage, avec son lien', () => {
    const levels = Object.fromEntries([...Map.groupBy(nodes, ({ level }) => level)].map(([level, row]) => [level, ids(row)]))
    expect(levels).toMatchObject({ 0: [10, 11, 13, 32, 33, 36], 1: [2, 3, 20, 21, 23, 30, 35], 2: [4, 5, 6, 7], '-1': [14, 15] })
    const relations = Object.fromEntries(nodes.flatMap(({ id, relation }) => (id === undefined ? [] : [[id, relation]])))
    expect(relations).toMatchObject({
      10: 'Personne centrale', 2: 'Père', 3: 'Mère', 4: 'Grand-père', 7: 'Grand-mère', 11: 'Femme ou conjointe', 13: 'Sœur',
      14: 'Fils', 20: 'Oncle', 21: 'Tante', 30: 'Autre conjoint de la mère', 35: 'Autre conjoint du père', 32: 'Demi-frère', 33: 'Demi-sœur',
    })
    expect(at(10)).toMatchObject({ isCenter: true, x: 0 })
    expect(at(2).y).toBeLessThan(at(10).y)
    expect(at(14).y).toBeGreaterThan(at(10).y)
  })

  it('aligne chaque ascendant sous le milieu de ses parents, le père à gauche', () => {
    expect((at(2).x + at(3).x) / 2).toBeCloseTo(at(10).x)
    expect((at(4).x + at(5).x) / 2).toBeCloseTo(at(2).x)
    expect((at(6).x + at(7).x) / 2).toBeCloseTo(at(3).x)
    expect(at(2).x).toBeLessThan(at(3).x)
    // La fratrie du père part à gauche, celle de la mère à droite, après leurs autres conjoints.
    expect(at(20).x).toBeLessThan(at(21).x)
    expect(at(21).x).toBeLessThan(at(35).x)
    expect(at(35).x).toBeLessThan(at(2).x)
    expect(at(3).x).toBeLessThan(at(30).x)
    expect(at(30).x).toBeLessThan(at(23).x)
  })

  it('range les enfants et les fratries par naissance, de gauche à droite', () => {
    const born: Record<number, string> = { 14: '1830', 15: '1825', 13: '1801', 16: '1799', 20: '1775', 21: '1770' }
    const tree = treeOf([couple(100, 2, 3, 13, 10, 16), couple(101, 4, 5, 20, 2, 21), couple(103, 10, 11, 14, 15)])
    for (const [id, date] of Object.entries(born)) tree.personOf.get(Number(id))!.birth = { date }
    const drawn = layout(tree).nodes
    const order = (...list: number[]) => drawn.filter(({ id }) => list.includes(id!)).toSorted((a, b) => a.x - b.x).map(({ id }) => id)
    expect(order(14, 15)).toEqual([15, 14])
    expect(order(13, 16)).toEqual([16, 13])
    // À gauche aussi, la fratrie du père se lit de l'aîné au plus jeune.
    expect(order(20, 21)).toEqual([21, 20])
  })

  it('ne superpose aucune carte et relie tout le monde', () => {
    expectNoOverlap(nodes)
    for (const { id, x, y, level } of nodes) {
      if (id === undefined || level >= 2) continue
      const isPartner = [11, 30, 35].includes(id)
      const touches = lines.some(({ points }) =>
        points.some(([px, py]) => (isPartner ? Math.abs(px - x) <= FAMILY_CARD.width / 2 + 0.001 && py >= y && py <= y + FAMILY_CARD.height : Math.abs(px - x) < 0.001 && py === y)))
      expect(touches, `carte ${id}`).toBe(true)
    }
  })

  it('ne colore que les ascendants directs', () => {
    const branches = Object.fromEntries(nodes.flatMap(({ id, branch }) => (branch && id !== undefined ? [[id, branch]] : [])))
    expect(branches).toEqual({
      2: 'father-father', 4: 'father-father', 5: 'father-mother', 3: 'mother-father', 6: 'mother-father', 7: 'mother-mother',
    })
  })

  it('montre la place d’un parent inconnu', () => {
    const half = layout(treeOf([{ id: 100, partners: [3], children: [10] }]), { up: 2 })
    expect(half.nodes.filter(({ id }) => id === undefined).map(({ relation, level }) => [relation, level])).toEqual(
      expect.arrayContaining([['Père inconnu', 1], ['Père inconnu', 2], ['Mère inconnue', 2]]),
    )
    expectNoOverlap(half.nodes)
    expect(ids(layout(treeOf([])).nodes)).toEqual([10])
  })

  it('une place inconnue dit quel lien saisir', () => {
    const missingOf = (tree: ReturnType<typeof treeOf>, options = {}) => layout(tree, { up: 2, ...options }).nodes.flatMap(({ missing }) => missing ?? [])
    expect(missingOf(treeOf([{ id: 100, partners: [3], children: [10] }, { id: 101, partners: [10], children: [14] }]))).toEqual(expect.arrayContaining([
      { kind: 'parent', of: 10, familyId: 100, sex: 'M' },
      { kind: 'parent', of: 3, familyId: null, sex: 'M' },
      { kind: 'parent', of: 3, familyId: null, sex: 'F' },
      { kind: 'partner', of: 10, familyId: 101 },
    ]))
    expect(missingOf(treeOf([]), { isKept: (id: number) => id === 10 })).toEqual([])
  })

  it('règle les générations et les collatéraux', () => {
    const shown = (options: Partial<FamilyOptions>) => ids(layout(treeOf(families), options).nodes)
    expect(shown({ up: 0, down: 0 })).toEqual([10, 11])
    expect(shown({ up: 1, down: 0 })).toEqual([2, 3, 10, 11, 13, 30, 32, 33, 35, 36])
    expect(shown({ hasCollaterals: false })).toEqual([2, 3, 4, 5, 6, 7, 10, 11, 14, 15])
  })

  it('replie la fratrie des ascendants sur demande, et dit combien ils sont', () => {
    const folded = (isFolded: (id: number) => boolean) => layout(treeOf(families), { isFolded })
    const all = folded(() => true)
    expect(ids(all.nodes)).toEqual([2, 3, 4, 5, 6, 7, 10, 11, 13, 14, 15, 30, 32, 33, 35, 36])
    expect(all.folds.map(({ id, count }) => [id, count])).toEqual([[2, 2], [3, 1]])
    expect(all.folds[0]!.x).toBeLessThan(at(2).x)
    // Le bouton ne tombe sur aucune carte, et le cadre le contient.
    for (const { x, y } of all.folds) {
      expect(all.nodes.some((node) => Math.abs(node.x - x) < FAMILY_CARD.width / 2 + 12 && y > node.y && y < node.y + FAMILY_CARD.height)).toBe(false)
      expect(x).toBeGreaterThan(all.bounds.x)
      expect(x).toBeLessThan(all.bounds.x + all.bounds.width)
    }
    const one = folded((id) => id === 3)
    expect(ids(one.nodes)).toEqual(expect.arrayContaining([20, 21]))
    expect(one.folds.map(({ id }) => id)).toEqual([3])
    expect(layout(treeOf(families), { isFolded: () => true, hasCollaterals: false }).folds).toEqual([])
  })

  it('descend sur plusieurs générations, avec les conjoints', () => {
    const { nodes: all } = layout(
      treeOf([couple(100, 10, 11, 14, 15, 16), couple(101, 14, 17, 40, 41, 42), couple(102, 16, 19, 44), couple(103, 16, 29, 46, 47), couple(104, 40, 49, 50)]),
      { up: 0, down: 3 },
    )
    expect(ids(all)).toEqual([10, 11, 14, 15, 16, 17, 19, 29, 40, 41, 42, 44, 46, 47, 49, 50])
    expect(all.find(({ id }) => id === 50)).toMatchObject({ level: -3, relation: 'Arrière-petit-fils' })
    expect(all.find(({ id }) => id === 17)?.relation).toBe('Conjointe d’un descendant')
    expectNoOverlap(all)
  })

  it('garde à part les unions multiples, même sans autre parent connu', () => {
    const { nodes: all } = layout(treeOf([
      couple(100, 10, 11, 14, 15, 16, 17), couple(101, 10, 21, 24, 25), { id: 102, partners: [10], children: [26] }, couple(103, 10, 31),
    ]))
    expect(ids(all.filter(({ level }) => level === -1))).toEqual([14, 15, 16, 17, 24, 25, 26])
    expect(all.filter(({ relation }) => relation === 'Conjoint inconnu')).toHaveLength(1)
    expectNoOverlap(all)
  })

  it('répète une personne présente à deux places, et la signale', () => {
    const { nodes: all } = layout(treeOf([couple(100, 2, 3, 10), couple(101, 4, 5, 2), couple(102, 6, 7, 3), couple(103, 8, 9, 4, 6)]))
    const twice = all.filter(({ id }) => id === 8)
    expect(twice.map(({ branch, isRepeated }) => [branch, isRepeated])).toEqual([['father-father', true], ['mother-father', true]])
    expect(new Set(all.map(({ key }) => key)).size).toBe(all.length)
    expectNoOverlap(all)
  })

  it('ne se perd pas dans une boucle', () => {
    const { nodes: all } = layout(treeOf([couple(100, 10, 11, 10), couple(101, 2, 3, 11), couple(102, 11, 2, 3)]), { up: 5, down: 3 })
    expect(all.length).toBeGreaterThan(5)
    expectNoOverlap(all)
  })

  it('montre une filiation adoptive en pointillés, sans couleur', () => {
    const { nodes: all, lines: links } = layout(treeOf([{ ...couple(100, 2, 3, 10), pedigrees: { 10: 'ADOPTED' } }]), { up: 1, down: 0 })
    expect(ids(all)).toEqual([2, 3, 10])
    expect(all.every(({ branch }) => !branch)).toBe(true)
    expect(all.find(({ id }) => id === 2)?.relation).toBe('Père, par adoption')
    expect(links.every(({ isDashed }) => isDashed)).toBe(true)
  })

  describe('un enfant adopté par le mari de sa mère', () => {
    // 10 a pour parents 2 et 3. 30, le second mari de 3, l'adopte ; ils ont aussi 32.
    const birth = couple(100, 2, 3, 10)
    const inCouple = [birth, { ...couple(101, 30, 3, 10, 32), pedigrees: { 10: 'ADOPTED' } }]
    const alone = [birth, couple(101, 30, 3, 32), { id: 102, partners: [30], children: [10], pedigrees: { 10: 'ADOPTED' } }]
    const apart = [birth, { ...couple(101, 30, 31, 10), pedigrees: { 10: 'ADOPTED' } }]
    const byId = (all: readonly FamilyNode[], id: number) => all.filter((node) => node.id === id)

    it.each([['dans leur couple', inCouple], ['dans sa propre famille', alone]])('le montre une fois, %s', (_, list) => {
      const { nodes: all, lines: links } = layout(treeOf(list))
      expect(byId(all, 30)).toMatchObject([{ relation: 'Père, par adoption', note: 'par adoption', level: 1 }])
      expect(byId(all, 3)[0]).toMatchObject({ relation: 'Mère' })
      expect(byId(all, 2)[0]).toMatchObject({ relation: 'Père' })
      expect(byId(all, 10)[0]).not.toHaveProperty('note')
      const { x, y } = byId(all, 30)[0]!
      expect(links.filter(({ points: [start], isDashed }) => isDashed && start![0] === x && start![1] === y + FAMILY_CARD.height)).toHaveLength(1)
      expectNoOverlap(all)
    })
    it('le montre aussi quand il n’est pas en couple avec un parent, ou sans les collatéraux', () => {
      const { nodes: all } = layout(treeOf(apart))
      expect([30, 31].map((id) => byId(all, id)[0]?.relation)).toEqual(['Père, par adoption', 'Mère, par adoption'])
      expectNoOverlap(all)
      expect(byId(layout(treeOf(inCouple), { hasCollaterals: false }).nodes, 30)).toHaveLength(1)
      expect(byId(layout(treeOf(inCouple), { up: 0 }).nodes, 30)).toHaveLength(0)
      expect(byId(layout(treeOf(inCouple), { isKept: (id) => id !== 30 }).nodes, 30)).toHaveLength(0)
    })
    it('l’écrit sous l’enfant, chez le père adoptif comme chez la mère', () => {
      const [paul, anne] = [30, 3].map((center) => layout(treeOf(inCouple), {}, center))
      expect(byId(paul!.nodes, 10)).toMatchObject([{ relation: 'Fils, par adoption', note: 'par adoption' }])
      expect(byId(anne!.nodes, 10).map(({ relation }) => relation).sort()).toEqual(['Fils', 'Fils, adopté par P30 Fictif'])
      expect(byId(paul!.nodes, 32)[0]).not.toHaveProperty('note')
    })
    it('ne change pas les ancêtres', () => {
      const { numbers } = ancestorsOf(treeOf(inCouple), 10)
      expect([...numbers].map(([id, list]) => [id, list.map(Number)])).toEqual([[10, [1]], [2, [2]], [3, [3]]])
    })
  })

  it('se limite aux personnes gardées par le filtre, la personne centrale restant là', () => {
    const only = (kept: number[]) => layout(treeOf(families), { isKept: (id) => kept.includes(id) }).nodes
    expect(ids(only([10, 2, 3, 4, 5, 6, 7]))).toEqual([2, 3, 4, 5, 6, 7, 10])
    // Un parent masqué n'est pas annoncé comme inconnu.
    const paternal = only([10, 2, 4, 5])
    expect(ids(paternal)).toEqual([2, 4, 5, 10])
    expect(paternal.filter(({ level }) => level === 1)).toHaveLength(1)
    expect(ids(only([]))).toEqual([10])
  })

  it('ne superpose rien sur des familles tirées au hasard', () => {
    let state = 7
    const random = (max: number) => {
      state = (state * 1103515245 + 12345) % 2147483648
      return Math.floor((state / 2147483648) * max)
    }
    for (let turn = 0; turn < 150; turn++) {
      const any = Array.from({ length: 5 + random(40) }, (_, index): CompactFamily => ({
        id: 100 + index,
        partners: [...new Set(Array.from({ length: random(3) }, () => random(40)))],
        children: [...new Set(Array.from({ length: random(6) }, () => random(40)))],
      }))
      const { nodes: all } = layout(treeOf(any, 40), { up: random(5), down: random(4), hasCollaterals: turn % 4 > 0 })
      expect(all.filter(({ isCenter }) => isCenter)).toHaveLength(1)
      expect(new Set(all.map(({ key }) => key)).size).toBe(all.length)
      expectNoOverlap(all)
    }
  })
})

describe('mots et traits', () => {
  it('nomme les générations', () => {
    expect([1, 2, 3, 4].map((level) => ancestorLabel(level, 'M'))).toEqual(['Père', 'Grand-père', 'Arrière-grand-père', 'Arrière-arrière-grand-père'])
    expect([0, 1, 2, 3].map((level) => siblingLabel(level, 'F'))).toEqual(['Sœur', 'Tante', 'Grand-tante', 'Arrière-grand-tante'])
    expect([1, 2, 3].map((level) => descendantLabel(level))).toEqual(['Enfant', 'Petit-enfant', 'Arrière-petit-enfant'])
  })

  it('arrondit les angles sans dépasser les segments', () => {
    expect(linePath([[0, 0], [0, 20], [30, 20]])).toBe('M0 0L0 10Q0 20 10 20L30 20')
    expect(linePath([[0, 0], [0, 4], [30, 4]])).toBe('M0 0L0 2Q0 4 10 4L30 4')
  })
})
