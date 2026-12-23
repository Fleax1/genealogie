import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import type { Pair } from './duplicates.ts'
import { findMatches, readLinkChange } from './same-person.ts'

type Shape = Partial<CompactPerson> & { born?: string; died?: string; at?: number }
const one = (id: number, name: string, { born, died, at, ...more }: Shape = {}): CompactPerson => {
  const [given = '', surname = ''] = name.split('/')
  return { id, given: given.trim(), surname, ...(born && { birth: { date: born, ...(at !== undefined && { place: at }) } }), ...(died && { death: { date: died } }), ...more }
}
const home = (id: number, partners: number[], children: number[] = []): CompactFamily => ({ id, partners, children })
const tree = (people: CompactPerson[], families: CompactFamily[] = [], places = ['Testigny']) => indexTree({ importedAt: 0, people, families, places })
const keys = (a: ReturnType<typeof tree>, b: ReturnType<typeof tree>, linked: Pair[] = []) => findMatches(a, b, linked).map(({ key }) => key)

describe('même personne dans deux arbres', () => {
  it('rapproche les fiches de deux arbres, jamais deux fiches du même', () => {
    const jean = { born: '12 MAR 1802' }
    const [a, b] = [tree([one(1, 'Jean /Témoin', jean), one(2, 'Jean /Témoin', jean)]), tree([one(11, 'Jean /Témoin', jean), one(12, 'Rose /Fictif', jean)])]
    expect(keys(a, b).sort()).toEqual(['1-11', '2-11'])
    expect(findMatches(a, b, [])[0]).toMatchObject({ isLikely: true, reasons: ['Même nom', 'Nés le même jour'] })
    expect(keys(b, a).sort()).toEqual(['1-11', '2-11'])
  })

  it('un nom commun ne suffit pas, et rien ne doit se contredire', () => {
    expect(keys(tree([one(1, 'Jean /Témoin')]), tree([one(11, 'Jean /Témoin')]))).toEqual([])
    expect(keys(tree([one(1, 'Jean /Témoin', { born: 'AFT 1802' })]), tree([one(11, 'Jean /Témoin', { born: 'AFT 1802' })]))).toEqual([])
    expect(keys(tree([one(1, 'Camille /Témoin', { born: '12 MAR 1802', sex: 'M' })]), tree([one(11, 'Camille /Témoin', { born: '12 MAR 1802', sex: 'F' })]))).toEqual([])
  })

  it('compare le nom des lieux, pas leur rang dans chaque arbre', () => {
    const born = { born: '1802' }
    const mine = tree([one(1, 'Jean /Témoin', { ...born, at: 0 })], [], ['Testigny', 'Bourg-Modèle'])
    expect(keys(mine, tree([one(11, 'Jean /Témoin', { ...born, at: 1 })], [], ['Bourg-Modèle', 'Testigny']))).toEqual(['1-11'])
    expect(keys(mine, tree([one(11, 'Jean /Témoin', { ...born, at: 0 })], [], ['Bourg-Modèle', 'Testigny']))).toEqual([])
  })

  it('ne propose plus une personne déjà reliée, et s’appuie sur elle pour ses proches', () => {
    const mine = tree([one(1, 'Jean /Témoin', { born: '12 MAR 1802' }), one(2, 'Marc /Témoin', { born: '1830' })], [home(5, [1], [2])])
    // Le père porte un autre nom dans l'autre arbre : seul le lien dit que c'est lui.
    const other = tree([one(11, 'Johann /Zeuge', { born: '12 MAR 1802' }), one(12, 'Marc /Témoin', { born: '1830' }), one(13, 'Jean /Témoin', { born: '12 MAR 1802' })], [home(15, [11], [12])])
    expect(keys(mine, other)).toEqual(['1-13'])
    const found = findMatches(mine, other, [[1, 11]])
    expect(found.map(({ key }) => key)).toEqual(['2-12'])
    expect(found[0]!.reasons).toContain('Mêmes parents')
  })

  it('compare les proches d’une personne reliée même si un nom manque', () => {
    const mine = tree([one(1, 'Jean /Témoin'), one(2, 'Anne /Fictif')], [home(5, [1, 2])])
    const other = tree([one(11, 'Jean /Témoin'), one(12, 'Anne /')], [home(15, [11, 12])])
    expect(keys(mine, other)).toEqual([])
    expect(findMatches(mine, other, [[1, 11]])).toMatchObject([{ key: '2-12', reasons: ['Noms proches', 'Même conjoint'] }])
  })

  it('n’utilise pas une personne masquée', () => {
    expect(keys(tree([one(1, 'Jean /Témoin', { born: '12 MAR 1802' })]), tree([one(11, 'Jean /Témoin', { born: '12 MAR 1802', isHidden: true })]))).toEqual([])
  })
})

describe('demande de lien', () => {
  it('lit deux personnes de deux arbres et ce qu’on en dit', () => {
    const change = { personId: 1, otherTreeId: 2, otherId: 11, state: 'same' }
    expect(readLinkChange(change)).toEqual(change)
    expect(readLinkChange({ ...change, state: null, plus: 1 })).toEqual({ ...change, state: null })
    for (const bad of [{ state: 'peut-être' }, { state: undefined }, { personId: '1' }, { otherId: 0 }, { otherTreeId: 1.5 }]) expect(readLinkChange({ ...change, ...bad })).toBeUndefined()
  })
})
