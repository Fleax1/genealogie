import { describe, expect, it } from 'vitest'
import { ancestorsOf, directAncestors } from '../tree/ancestors.ts'
import { indexTree, type CompactFamily } from '../tree/compact.ts'
import { isOverlapping } from './tree-drawing.ts'
import { layoutWheel, MAX_WHEEL, sectorPath, sectorTexts, type WheelSector } from './wheel-view.ts'

const treeOf = (families: CompactFamily[], size = 60) =>
  indexTree({
    importedAt: 1,
    people: Array.from({ length: size }, (_, id) => ({ id, given: `P${id}`, surname: 'Fictif', sex: id % 2 === 0 ? 'M' : 'F' })),
    families,
  })
const couple = (id: number, father: number, mother: number, ...children: number[]): CompactFamily => ({ id, partners: [father, mother], children })
const regular = [couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 6, 7, 3), couple(103, 8, 9, 6)]
const wheel = (families: CompactFamily[], generations = 5, kept?: ReadonlySet<number>) => layoutWheel(treeOf(families), 1, { generations, kept }).sectors
const known = (sectors: WheelSector[]) => sectors.flatMap(({ id, sosa }) => (id === undefined ? [] : [Number(sosa)]))
const unknown = (sectors: WheelSector[]) => sectors.flatMap(({ id, sosa }) => (id === undefined ? [Number(sosa)] : []))
const at = (sectors: WheelSector[], sosa: number) => sectors.find((one) => one.sosa === BigInt(sosa))!

describe('roue d’ascendance', () => {
  it('met les ancêtres du père à gauche et ceux de la mère à droite', () => {
    const sectors = wheel(regular)
    expect(known(sectors)).toEqual([1, 2, 3, 4, 5, 6, 7, 12, 13])
    // Angles en degrés, dans le sens des aiguilles d'une montre depuis le haut.
    expect(at(sectors, 2)).toMatchObject({ start: 180, end: 360 })
    expect(at(sectors, 3)).toMatchObject({ start: 360, end: 540 })
    expect(at(sectors, 4)).toMatchObject({ start: 180, end: 270, branch: 'father-father' })
    expect(at(sectors, 7)).toMatchObject({ start: 450, end: 540, branch: 'mother-mother' })
    expect(at(sectors, 4).box.x + at(sectors, 4).box.width).toBeLessThanOrEqual(0.001)
    expect(at(sectors, 7).box.x).toBeGreaterThanOrEqual(-0.001)
    expect(at(sectors, 12).inner).toBe(at(sectors, 6).outer)
  })

  it('laisse une place aux parents inconnus d’un ancêtre connu', () => {
    const sectors = wheel([couple(100, 2, 3, 1), { id: 101, partners: [4], children: [2] }], 3)
    expect(unknown(sectors)).toEqual([5, 6, 7])
    expect(at(sectors, 5)).toMatchObject({ relation: 'Mère inconnue', childId: 2 })
    // Rien au-delà d'un inconnu, ni après la dernière génération demandée.
    expect(unknown(wheel([couple(100, 2, 3, 1)], 5))).toEqual([4, 5, 6, 7])
    expect(unknown(wheel([couple(100, 2, 3, 1)], 2))).toEqual([])
  })

  it('n’appelle pas « inconnus » les parents d’une personne seulement adoptée', () => {
    const adopted = [couple(100, 2, 3, 1), { ...couple(101, 4, 5, 2), pedigrees: { 2: 'ADOPTED' } }]
    const sectors = wheel(adopted, 3)
    expect(known(sectors)).toEqual([1, 2, 3])
    expect(unknown(sectors)).toEqual([6, 7])
  })

  it('montre à toutes ses places un ancêtre présent sur plusieurs branches', () => {
    const sectors = wheel([couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 6, 7, 3), couple(103, 8, 9, 4, 6), couple(104, 10, 11, 8)])
    expect(sectors.filter(({ id }) => id === 10).map(({ sosa }) => sosa)).toEqual([16n, 24n])
    expect(sectors.filter(({ isRepeated }) => isRepeated)).toHaveLength(8)
  })

  it('ne se perd pas dans une boucle', () => {
    expect(known(wheel([couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 2, 7, 4)], 10))).toEqual([1, 2, 3, 4, 5, 9])
  })

  it('suit le filtre : une branche masquée disparaît, un simple passage est estompé', () => {
    const tree = treeOf(regular)
    const ancestors = ancestorsOf(tree, 1)
    const maternal = wheel(regular, 5, directAncestors(ancestors, { side: 'maternal' }))
    expect(known(maternal)).toEqual([1, 3, 6, 7, 12, 13])
    expect(unknown(maternal)).toEqual([])
    const old = wheel(regular, 5, directAncestors(ancestors, { from: 4 }))
    expect(known(old)).toEqual([1, 3, 6, 12, 13])
    expect(known(old.filter(({ isOutside }) => !isOutside))).toEqual([1, 12, 13])
  })

  it('dessine dix générations complètes sans attendre, et pas davantage', () => {
    const families = Array.from({ length: 2047 }, (_, index) => couple(5000 + index, 2 * index + 2, 2 * index + 3, index + 1))
    const tree = treeOf(families, 4096)
    const start = performance.now()
    const { sectors, bounds } = layoutWheel(tree, 1, { generations: 12 })
    expect(performance.now() - start).toBeLessThan(200)
    expect(sectors).toHaveLength(2 ** MAX_WHEEL - 1)
    expect(bounds.width).toBeCloseTo(2 * at(sectors, 512).outer)
    // Deux secteurs voisins se touchent sans se recouvrir.
    expect(at(sectors, 513).start).toBeCloseTo(at(sectors, 512).end)
  })

  it('est vide si la racine n’est plus dans l’arbre', () => {
    expect(layoutWheel(treeOf([]), 999, { generations: 5 }).sectors).toEqual([])
  })
})

describe('forme et texte d’un secteur', () => {
  const sectors = layoutWheel(treeOf(Array.from({ length: 511 }, (_, index) => couple(5000 + index, 2 * index + 2, 2 * index + 3, index + 1)), 1100), 1, { generations: 10 }).sectors

  it('ferme chaque contour, disque central compris', () => {
    for (const sosa of [1, 2, 7, 600]) expect(sectorPath(at(sectors, sosa))).toMatch(/^M.*Z$/)
    expect(sectorPath(at(sectors, 7))).not.toContain('NaN')
  })

  it('garde le texte à l’endroit : suivi de l’arc près du centre, rayon au bord', () => {
    const near = sectorTexts(at(sectors, 5))
    expect(near).toHaveLength(3)
    expect(near.every(({ arc }) => arc)).toBe(true)
    // En bas de la roue, le premier texte est le plus proche du centre.
    const below = sectorTexts(at(sectors, 4)).map(({ radius }) => radius)
    expect(below[0]).toBeLessThan(below[2]!)
    expect(near[0]!.radius).toBeGreaterThan(near[2]!.radius)
    for (const sector of sectors.filter(({ generation }) => generation >= 6)) {
      for (const { transform } of sectorTexts(sector)) {
        const angle = Number(transform!.match(/rotate\((-?[\d.]+)\)$/)![1])
        expect(Math.abs(angle)).toBeLessThanOrEqual(90)
      }
    }
  })

  it('donne moins de lignes quand la place manque', () => {
    const lines = [2, 32, 128, 512].map((sosa) => sectorTexts(at(sectors, sosa)).length)
    expect(lines).toEqual([3, 3, 2, 1])
    for (const sosa of [2, 16, 32, 64, 128, 256, 512]) expect(sectorTexts(at(sectors, sosa)).every(({ room }) => room > 60)).toBe(true)
  })

  it('dit quels secteurs sont proches de l’écran', () => {
    expect(isOverlapping(at(sectors, 4).box, { x: 200, y: -300, width: 100, height: 100 })).toBe(false)
    expect(isOverlapping(at(sectors, 2).box, { x: -100, y: -10, width: 20, height: 20 })).toBe(true)
  })
})
