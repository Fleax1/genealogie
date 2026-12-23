import { describe, expect, it } from 'vitest'
import { findParentLoops } from './pedigree.ts'

const loops = (parents: Record<string, string[]>) =>
  findParentLoops(new Map(Object.entries(parents))).map((loop) => loop.toSorted())

describe('boucles de filiation', () => {
  it('ne signale rien dans un arbre normal, implexe compris', () => {
    expect(loops({ a: ['b', 'c'], b: ['d'], c: ['d'], d: ['e'] })).toEqual([])
  })

  it('trouve une personne qui est son propre parent', () => {
    expect(loops({ a: ['a'] })).toEqual([['a']])
  })

  it('trouve chaque boucle une seule fois, sans les personnes voisines', () => {
    expect(loops({ x: ['a'], a: ['b'], b: ['c'], c: ['a', 'y'], d: ['e'], e: ['d'] })).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ])
  })

  it('réunit deux boucles qui se croisent', () => {
    expect(loops({ a: ['b', 'c'], b: ['a'], c: ['a'] })).toEqual([['a', 'b', 'c']])
  })

  it('supporte une lignée de 100 000 générations', () => {
    const parents = new Map(Array.from({ length: 100_000 }, (_, i) => [`${i}`, [`${i + 1}`]]))
    expect(findParentLoops(parents)).toEqual([])
    parents.set('100000', ['0'])
    expect(findParentLoops(parents)[0]).toHaveLength(100_001)
  })
})
