import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson } from './compact.ts'
import { descendantsOf, firstForebear } from './descendants.ts'

const treeOf = (families: CompactFamily[], births: Record<number, string> = {}, size = 60) =>
  indexTree({
    importedAt: 1,
    people: Array.from({ length: size }, (_, id): CompactPerson => ({
      id, given: `P${id}`, surname: 'Fictif', sex: id % 2 === 0 ? 'M' : 'F', ...(births[id] && { birth: { date: births[id] } }),
    })),
    families,
  })
const family = (id: number, partners: number[], children: number[], more: Partial<CompactFamily> = {}): CompactFamily => ({ id, partners, children, ...more })
/** « numéro=personne », dans l'ordre de lecture. */
const numbered = (tree: ReturnType<typeof treeOf>, id: number) =>
  descendantsOf(tree, id)!.places.map((place) => `${place.number ?? '-'}=${place.id}`)

describe('descendance et numéros d’Aboville', () => {
  it('numérote les enfants de chaque descendant, génération par génération', () => {
    const tree = treeOf([family(100, [2, 3], [4, 5]), family(101, [4, 7], [8]), family(102, [6, 5], [10, 12])])
    const descent = descendantsOf(tree, 2)!
    expect(numbered(tree, 2)).toEqual(['1=2', '1.1=4', '1.2=5', '1.1.1=8', '1.2.1=10', '1.2.2=12'])
    expect(descent.generations).toBe(3)
    expect([...descent.people]).toEqual([4, 5, 8, 10, 12])
    expect(descent.numbers.get(12)).toEqual(['1.2.2'])
    // La descendance de l'autre parent est la même.
    expect(numbered(tree, 3).slice(1)).toEqual(numbered(tree, 2).slice(1))
  })

  it('range les enfants par naissance, même si le fichier les donne dans le désordre', () => {
    const births = { 4: '1810', 5: '12 MAR 1802', 6: 'ABT 1806' }
    expect(numbered(treeOf([family(100, [2, 3], [4, 5, 6])], births), 2)).toEqual(['1=2', '1.1=5', '1.2=6', '1.3=4'])
  })

  it('laisse un enfant sans date derrière celui qu’il suit dans le fichier', () => {
    const births = { 4: '1810', 6: '1802' }
    expect(numbered(treeOf([family(100, [2, 3], [4, 5, 6, 7])], births), 2)).toEqual(['1=2', '1.1=6', '1.2=7', '1.3=4', '1.4=5'])
    expect(numbered(treeOf([family(100, [2, 3], [5, 4, 6])], births), 2)).toEqual(['1=2', '1.1=5', '1.2=6', '1.3=4'])
  })

  it('continue la numérotation d’une union à la suivante, de la plus ancienne à la plus récente', () => {
    const unions = [family(100, [2, 3], [4], { marriage: { date: '1840' } }), family(101, [2, 5], [6, 8], { marriage: { date: '1820' } })]
    expect(numbered(treeOf(unions), 2)).toEqual(['1=2', '1.1=6', '1.2=8', '1.3=4'])
    // Sans date de mariage, la première naissance situe l'union.
    expect(numbered(treeOf([family(100, [2, 3], [4]), family(101, [2, 5], [6])], { 4: '1841', 6: '1821' }), 2)).toEqual(['1=2', '1.1=6', '1.2=4'])
  })

  it('ne développe qu’une fois un descendant issu de deux lignées', () => {
    // Les cousins 8 et 9 se marient : leurs enfants descendent de 2 par les deux.
    const tree = treeOf([family(100, [2, 3], [4, 6]), family(101, [4, 5], [8]), family(102, [6, 7], [9]), family(103, [8, 9], [10]), family(104, [10, 11], [12])])
    const descent = descendantsOf(tree, 2)!
    expect(numbered(tree, 2)).toEqual(['1=2', '1.1=4', '1.2=6', '1.1.1=8', '1.2.1=9', '1.1.1.1=10', '1.2.1.1=10', '1.1.1.1.1=12'])
    expect(descent.places.filter(({ firstNumber }) => firstNumber).map(({ number, firstNumber }) => [number, firstNumber])).toEqual([['1.2.1.1', '1.1.1.1']])
    expect(descent.numbers.get(10)).toEqual(['1.1.1.1', '1.2.1.1'])
    expect(descent.people.size).toBe(6)
  })

  it('montre une adoption sans la numéroter, comme pour les numéros Sosa', () => {
    const tree = treeOf([
      family(100, [2, 3], [4, 5, 6], { pedigrees: { 5: 'ADOPTED' } }), family(101, [20, 21], [5], { pedigrees: { 5: 'BIRTH' } }), family(102, [22, 5], [24]),
    ])
    expect(numbered(tree, 2)).toEqual(['1=2', '1.1=4', '-=5', '1.2=6'])
    expect(descendantsOf(tree, 2)!.places[2]).toMatchObject({ filiation: 'adoptive', unions: [] })
    // Chez ses parents de naissance, sa descendance est complète.
    expect(numbered(tree, 20)).toEqual(['1=20', '1.1=5', '1.1.1=24'])
  })

  it('suit la première filiation possible et signale l’autre', () => {
    const tree = treeOf([family(100, [2, 3], [4]), family(101, [20, 21], [4])])
    expect(descendantsOf(tree, 2)!.places[1]).toMatchObject({ number: '1.1', filiation: 'possible' })
    const other = descendantsOf(tree, 20)!.places[1]!
    expect(other).toMatchObject({ id: 4, filiation: 'possible' })
    expect(other.number).toBeUndefined()
  })

  it('ne compte pas deux fois un enfant répété ou un couple enregistré deux fois', () => {
    expect(numbered(treeOf([family(100, [2, 3], [4, 4]), family(101, [2, 3], [4, 6])]), 2)).toEqual(['1=2', '1.1=4', '1.2=6'])
  })

  it('ne se perd pas dans une boucle', () => {
    expect(numbered(treeOf([family(100, [2, 3], [4]), family(101, [4, 5], [2, 6])]), 2)).toEqual(['1=2', '1.1=4', '1.1.1=6'])
    expect(numbered(treeOf([family(100, [2], [2])]), 2)).toEqual(['1=2'])
  })

  it('connaît une personne sans enfant, et ignore une personne disparue', () => {
    const tree = treeOf([family(100, [2, 3], [])])
    expect(descendantsOf(tree, 2)).toMatchObject({ generations: 1, places: [{ id: 2 }] })
    expect(descendantsOf(tree, 999)).toBeUndefined()
  })
})

describe('ancêtre d’où partir', () => {
  it('remonte de père en père, sinon par la mère', () => {
    const tree = treeOf([family(100, [2, 3], [1]), family(101, [4, 5], [2]), family(102, [7], [4]), family(103, [30, 31], [3])])
    expect(firstForebear(tree, 1)).toBe(7)
    expect(firstForebear(tree, 40)).toBe(40)
  })

  it('ne suit ni une adoption seule, ni une boucle', () => {
    expect(firstForebear(treeOf([family(100, [2, 3], [1], { pedigrees: { 1: 'ADOPTED' } })]), 1)).toBe(1)
    expect(firstForebear(treeOf([family(100, [2, 3], [1]), family(101, [1, 5], [2])]), 1)).toBe(2)
  })
})
