import { describe, expect, it } from 'vitest'
import { branchOf, isInBranch, keepBranch, readShareBranch } from './branch.ts'
import { indexTree, type CompactFamily, type CompactPerson, type CompactTree } from './compact.ts'

const one = (id: number, more: Partial<CompactPerson> = {}): CompactPerson => ({ id, given: `Prénom${id}`, surname: 'Fictif', ...more })
/** 1 et 2, parents de 3 et 4 ; 3 et 5, parents de 6 ; 7, père de 5 ; 3 et 8, parents de 9. */
const families: CompactFamily[] = [
  { id: 20, partners: [1, 2], children: [3, 4], pedigrees: { 3: 'BIRTH', 4: 'ADOPTED' }, married: '1800' },
  { id: 21, partners: [3, 5], children: [6] },
  { id: 22, partners: [7], children: [5] },
  { id: 23, partners: [3, 8], children: [9], married: '1840' },
]
const tree: CompactTree = { importedAt: 1, people: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => one(id)), families, marks: { 3: ['job'], 4: ['job'] } }
const peopleOf = (kind: 'ancestors' | 'descendants' | 'both', personId: number) => [...(branchOf(indexTree(tree), { kind, personId })?.people ?? [])].sort((a, b) => a - b)

describe('branche partagée', () => {
  it('réunit les ancêtres et les descendants d’une personne, sans ses frères et sœurs', () => {
    expect(peopleOf('ancestors', 3)).toEqual([1, 2, 3])
    expect(peopleOf('descendants', 3)).toEqual([3, 5, 6, 8, 9])
    expect(peopleOf('both', 3)).toEqual([1, 2, 3, 5, 6, 8, 9])
    expect(branchOf(indexTree(tree), { kind: 'both', personId: 99 })).toBeUndefined()
  })

  it('ne garde des familles que leurs membres dans la branche', () => {
    const branch = branchOf(indexTree(tree), { kind: 'ancestors', personId: 6 })!
    const kept = keepBranch(tree, branch)
    expect(kept.people.map(({ id }) => id)).toEqual([1, 2, 3, 5, 6, 7])
    expect(kept.families).toEqual([{ id: 20, partners: [1, 2], children: [3], pedigrees: { 3: 'BIRTH' }, married: '1800' }, families[1], families[2]])
    expect(kept.marks).toEqual({ 3: ['job'] })
    expect([3, 4, 20, 23].map((id) => isInBranch(branch, id))).toEqual([true, false, true, false])
  })

  it('une branche vide ne garde rien', () => {
    const kept = keepBranch(tree, { people: new Set(), families: new Set() })
    expect([kept.people, kept.families, kept.marks]).toEqual([[], [], {}])
  })

  it('le sexe d’une fiche anonyme ne dit pas qu’elle a une union hors de la branche', () => {
    const masked = { ...tree, people: tree.people.map(({ id }) => ({ id, given: 'Personne vivante', surname: '', sex: 'M', isHidden: true as const })) }
    const sexes = keepBranch(masked, branchOf(indexTree(tree), { kind: 'ancestors', personId: 3 })!).people.map(({ sex }) => sex)
    expect(sexes).toEqual(['M', 'M', undefined])
  })

  it.each([
    [{ kind: 'both', personId: 3 }, { kind: 'both', personId: 3 }], [{ kind: 'ancestors', personId: 3, autre: 1 }, { kind: 'ancestors', personId: 3 }],
    [{ kind: 'all' }, undefined], [{ kind: 'both' }, undefined], [{ kind: 'both', personId: '3' }, undefined], [null, undefined], ['both', undefined],
  ])('lit %j', (value, expected) => expect(readShareBranch(value)).toEqual(expected))
})
