import { describe, expect, it } from 'vitest'
import { ancestorsOf } from '../tree/ancestors.ts'
import { indexTree, type CompactFamily } from '../tree/compact.ts'
import { ancestorProgress } from './progress.ts'

/** Un enfant sur chaque numéro donné : la personne 5 porte le Sosa 5. */
function treeOf(sosas: number[], surnames: Record<number, string> = {}) {
  const families: CompactFamily[] = []
  for (const id of sosas) {
    const partners = [id * 2, id * 2 + 1].filter((one) => sosas.includes(one))
    if (partners.length > 0) families.push({ id: 1000 + id, partners, children: [id] })
  }
  return indexTree({ importedAt: 1, people: sosas.map((id) => ({ id, given: `P${id}`, surname: surnames[id] ?? '', sex: id % 2 ? 'F' : 'M' })), families })
}
const progressOf = (sosas: number[], surnames?: Record<number, string>) => {
  const tree = treeOf(sosas, surnames)
  return ancestorProgress(tree, ancestorsOf(tree, 1))
}

describe('ancestorProgress', () => {
  it('compte les ancêtres sans la racine, et ceux qui existent en théorie', () => {
    expect(progressOf([1, 2, 3, 4, 6, 7, 8])).toMatchObject({ total: 6, generations: 4, found: 6, expected: 14 })
  })

  it('s’arrête à la 6e génération : au-delà, le compte n’a plus de sens', () => {
    const line = [1, 2, 4, 8, 16, 32, 64, 128]
    expect(progressOf(line)).toMatchObject({ total: 7, generations: 6, found: 5, expected: 62 })
  })

  it('donne les quatre branches, avec le nom du grand-parent ou sa place', () => {
    const { branches } = progressOf([1, 2, 3, 4, 5, 7, 8, 9, 14], { 4: 'Témoin', 7: 'Fictif' })
    expect(branches).toEqual([
      { branch: 'father-father', name: 'Témoin', found: 3, expected: 3 },
      { branch: 'father-mother', name: 'Mère du père', found: 1, expected: 3 },
      { branch: 'mother-father', name: 'Père de la mère', found: 0, expected: 3 },
      { branch: 'mother-mother', name: 'Fictif', found: 2, expected: 3 },
    ])
  })

  it('distingue deux branches du même nom', () => {
    const { branches } = progressOf([1, 2, 3, 4, 6], { 4: 'Témoin', 6: 'Témoin' })
    expect(branches.map(({ name }) => name)).toEqual(['Témoin, père du père', 'Mère du père', 'Témoin, père de la mère', 'Mère de la mère'])
  })

  it('sans grand-parent, ne montre pas de branche', () => {
    expect(progressOf([1, 2]).branches).toEqual([])
    expect(progressOf([1])).toEqual({ total: 0, generations: 1, found: 0, expected: 0, branches: [] })
  })

  it('un ancêtre présent deux fois tient deux places, mais compte pour une personne', () => {
    const tree = indexTree({
      importedAt: 1,
      people: [1, 2, 3, 4].map((id) => ({ id, given: `P${id}`, surname: 'Témoin', sex: id === 3 ? 'F' : 'M' })),
      families: [{ id: 10, partners: [2, 3], children: [1] }, { id: 11, partners: [4], children: [2, 3] }],
    })
    expect(ancestorProgress(tree, ancestorsOf(tree, 1))).toMatchObject({ total: 3, found: 4, expected: 6 })
  })
})
