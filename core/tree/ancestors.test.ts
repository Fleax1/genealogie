import { describe, expect, it } from 'vitest'
import { ancestorsOf, branchOf, directAncestors, filiationsOf, generationOf, parentageOf, type AncestorFilter } from './ancestors.ts'
import { indexTree, type CompactFamily } from './compact.ts'

/** Les identifiants pairs sont des hommes, sauf indication contraire. */
const treeOf = (families: CompactFamily[], sexes: Record<number, string> = {}) =>
  indexTree({
    importedAt: 1,
    people: Array.from({ length: 60 }, (_, id) => ({ id, given: `P${id}`, surname: 'Fictif', sex: sexes[id] ?? (id % 2 === 0 ? 'M' : 'F') })),
    families,
  })
const couple = (id: number, father: number, mother: number, ...children: number[]): CompactFamily => ({ id, partners: [father, mother], children })
const numbers = (families: CompactFamily[], root = 1) =>
  Object.fromEntries([...ancestorsOf(treeOf(families), root).numbers].map(([id, list]) => [id, list.map(Number)]))
const filtered = (families: CompactFamily[], filter?: AncestorFilter, root = 1) =>
  [...directAncestors(ancestorsOf(treeOf(families), root), filter)].toSorted((a, b) => a - b)

/** Racine 1, ses parents 2 et 3, ses grands-parents 4 à 7 : chacun porte son numéro Sosa. */
const regular = [couple(100, 2, 3, 1, 20), couple(101, 4, 5, 2, 21), couple(102, 6, 7, 3), couple(103, 2, 23, 22)]

describe('filiation suivie', () => {
  it('range le père et la mère d’après leur sexe, sinon dans l’ordre du fichier', () => {
    expect(parentageOf(treeOf([couple(100, 3, 2, 1)]), 1)).toMatchObject({ father: 2, mother: 3 })
    expect(parentageOf(treeOf([couple(100, 3, 5, 1)]), 1)).toMatchObject({ father: 3, mother: 5 })
    expect(parentageOf(treeOf([{ id: 100, partners: [3], children: [1] }]), 1)).toEqual({
      family: expect.anything(), father: undefined, mother: 3, isAdoptive: false, isUncertain: false,
    })
    expect(parentageOf(treeOf([{ id: 100, partners: [3], children: [1] }], { 3: 'U' }), 1)).toMatchObject({ father: 3, mother: undefined })
    expect(parentageOf(treeOf([]), 1)).toBeUndefined()
  })

  it('préfère la naissance, sinon la première du fichier avec un signalement', () => {
    const second = { ...couple(101, 4, 5, 1), pedigrees: { 1: 'BIRTH' } }
    expect(parentageOf(treeOf([couple(100, 2, 3, 1), second]), 1)).toMatchObject({ father: 4, isUncertain: false })
    expect(parentageOf(treeOf([couple(100, 2, 3, 1), couple(101, 4, 5, 1)]), 1)).toMatchObject({ father: 2, isUncertain: true })
  })

  it('ne retient une adoption qu’à défaut d’une autre filiation', () => {
    const adoption = { ...couple(100, 2, 3, 1), pedigrees: { 1: 'ADOPTED' } }
    expect(parentageOf(treeOf([adoption, couple(101, 4, 5, 1)]), 1)).toMatchObject({ father: 4, isAdoptive: false, isUncertain: false })
    expect(parentageOf(treeOf([adoption]), 1)).toMatchObject({ father: 2, isAdoptive: true })
    expect(numbers([adoption])).toEqual({ 1: [1] })
  })
})

describe('filiation mise en doute', () => {
  const doubtful = { ...couple(100, 2, 3, 1), pedigrees: { 1: 'CHALLENGED' } }
  it('est signalée même seule, et garde son numéro Sosa', () => {
    expect(parentageOf(treeOf([doubtful]), 1)).toMatchObject({ father: 2, isAdoptive: false, isUncertain: true })
    expect(numbers([doubtful])).toMatchObject({ 2: [2] })
  })
  it('passe après une filiation sans doute, qui reste sûre', () => {
    expect(parentageOf(treeOf([doubtful, couple(101, 4, 5, 1)]), 1)).toMatchObject({ father: 4, isUncertain: false })
    expect(filiationsOf(treeOf([doubtful, couple(101, 4, 5, 1)]), 1).map(({ kind }) => kind)).toEqual(['known', 'possible'])
  })
})

describe('numéros Sosa', () => {
  it('double pour le père, double plus un pour la mère', () => {
    expect(numbers(regular)).toEqual({ 1: [1], 2: [2], 3: [3], 4: [4], 5: [5], 6: [6], 7: [7] })
  })

  it('donne plusieurs numéros en cas d’implexe, du plus petit au plus grand', () => {
    // Les deux grands-pères sont frères.
    const cousins = [couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 6, 7, 3), couple(103, 8, 9, 4, 6)]
    expect(numbers(cousins)).toMatchObject({ 8: [8, 12], 9: [9, 13] })
    expect(filtered(cousins)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('s’arrête sur une boucle', () => {
    expect(numbers([couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 2, 7, 4)])).toEqual({ 1: [1], 2: [2], 3: [3], 4: [4], 5: [5], 7: [9] })
    expect(numbers([couple(100, 1, 3, 1)])).toEqual({ 1: [1], 3: [3] })
  })

  it('reste exact au-delà de 53 générations', () => {
    const line = Array.from({ length: 58 }, (_, index) => ({ id: 100 + index, partners: [index + 2], children: [index + 1] }))
    const everyone = ancestorsOf(treeOf(line, Object.fromEntries(line.map((_, index) => [index + 2, 'F']))), 1)
    expect(everyone.numbers.get(59)).toEqual([2n ** 59n - 1n])
    expect(generationOf(2n ** 59n - 1n)).toBe(59)
  })

  it('reste borné quand les mêmes couples reviennent sans cesse', () => {
    // Chaque génération est un frère et une sœur : le nombre de chemins double à chaque fois.
    const inbred = Array.from({ length: 28 }, (_, index) => couple(100 + index, 2 * index + 2, 2 * index + 3, ...(index === 0 ? [1] : [2 * index, 2 * index + 1])))
    const ancestors = ancestorsOf(treeOf(inbred), 1)
    expect(ancestors.numbers.size).toBe(57)
    expect(Math.max(...[...ancestors.numbers.values()].map((list) => list.length))).toBeLessThanOrEqual(128)
  })

  it('signale les filiations incertaines suivies', () => {
    const ancestors = ancestorsOf(treeOf([...regular, couple(104, 30, 31, 2)]), 1)
    expect([...ancestors.uncertain]).toEqual([2])
  })
})

describe('filtre « Ancêtres directs »', () => {
  it('garde la racine et ses ancêtres, sans fratrie ni autre conjoint', () => {
    expect(filtered(regular)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('s’affine par côté et par génération, la racine étant la génération 1', () => {
    expect(filtered(regular, { side: 'paternal' })).toEqual([1, 2, 4, 5])
    expect(filtered(regular, { side: 'maternal' })).toEqual([1, 3, 6, 7])
    expect(filtered(regular, { from: 2, to: 2 })).toEqual([2, 3])
    expect(filtered(regular, { side: 'maternal', from: 3 })).toEqual([6, 7])
  })

  it('garde une personne dès que l’un de ses numéros convient', () => {
    const cousins = [couple(100, 2, 3, 1), couple(101, 4, 5, 2), couple(102, 6, 7, 3), couple(103, 8, 9, 4, 6)]
    expect(filtered(cousins, { side: 'paternal' })).toEqual([1, 2, 4, 5, 8, 9])
    expect(filtered(cousins, { side: 'maternal', from: 4 })).toEqual([8, 9])
  })
})

describe('branches', () => {
  it('suit les quatre grands-parents, le père et la mère portant celle de leur père', () => {
    expect([1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 11n, 13n, 15n].map(branchOf)).toEqual([
      undefined, 'father-father', 'mother-father', 'father-father', 'father-mother', 'mother-father', 'mother-mother',
      'father-father', 'father-mother', 'mother-father', 'mother-mother',
    ])
  })
})
