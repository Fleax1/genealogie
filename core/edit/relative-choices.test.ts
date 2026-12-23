import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import { asksPedigree, blankPerson, familyChoices, initialPedigree, relativeEdit, relativeTitle, suggestPerson } from './relative-choices.ts'

const people: CompactPerson[] = [
  { id: 1, given: 'Pierre', surname: 'Témoin', sex: 'M' }, { id: 2, given: 'Anne', surname: 'Fictif', sex: 'F' },
  { id: 3, given: 'Jean', surname: 'Témoin', sex: 'M' }, { id: 4, given: 'Rose', surname: 'Modèle', sex: 'F' },
  { id: 5, given: 'Luc', surname: 'Témoin' }, { id: 6, given: '', surname: '' },
]
const treeOf = (...families: Partial<CompactFamily>[]) =>
  indexTree({ importedAt: 0, people, families: families.map((family, at) => ({ id: 10 + at, partners: [], children: [], ...family })) })
const blank = { date: '', place: '' }

describe('famille à compléter', () => {
  it('un parent prend la place libre, si l’autre parent est du sexe opposé', () => {
    const tree = treeOf({ partners: [1], children: [3] })
    expect(familyChoices(tree, { kind: 'parent', of: 3, sex: 'F' })).toEqual({
      choices: [{ familyId: 10, label: 'En couple avec Pierre Témoin' }, { familyId: null, label: 'D’autres parents, à part' }], initial: 10,
    })
    expect(familyChoices(tree, { kind: 'parent', of: 3, sex: 'M' }).initial).toBeNull()
    expect(familyChoices(tree, { kind: 'parent', of: 1, sex: 'M' })).toEqual({ choices: [{ familyId: null, label: 'Nouveaux parents' }], initial: null })
    expect(familyChoices(tree, { kind: 'parent', of: 3, sex: 'M', familyId: 10 }).initial).toBe(10)
  })

  it('un enfant va dans la seule union, et la question se pose s’il y en a plusieurs', () => {
    expect(familyChoices(treeOf(), { kind: 'child', of: 1 })).toEqual({ choices: [{ familyId: null, label: 'Sans autre parent connu' }], initial: null })
    expect(familyChoices(treeOf({ partners: [1, 2] }), { kind: 'child', of: 1 })).toEqual({
      choices: [{ familyId: 10, label: 'Avec Anne Fictif' }, { familyId: null, label: 'Sans autre parent connu' }], initial: 10,
    })
    // L'enfant d'un parent seul rejoint les siens : pas de seconde famille sans conjoint.
    expect(familyChoices(treeOf({ partners: [1], children: [3] }), { kind: 'child', of: 1 })).toEqual({ choices: [{ familyId: 10, label: 'Sans autre parent connu' }], initial: 10 })
    const twice = familyChoices(treeOf({ partners: [1, 2] }, { partners: [1, 4] }), { kind: 'child', of: 1 })
    expect(twice.choices).toHaveLength(3)
    expect(twice).not.toHaveProperty('initial')
  })

  it('un conjoint est d’abord l’autre parent des enfants sans second parent', () => {
    expect(familyChoices(treeOf({ partners: [1], children: [3, 5] }), { kind: 'partner', of: 1 })).toEqual({
      choices: [{ familyId: 10, label: 'Autre parent de Jean Témoin et Luc Témoin' }, { familyId: null, label: 'Nouvelle union' }], initial: 10,
    })
    expect(familyChoices(treeOf({ partners: [1, 2] }), { kind: 'partner', of: 1 })).toEqual({ choices: [{ familyId: null, label: 'Nouvelle union' }], initial: null })
  })

  it('un frère ou une sœur partage les parents connus', () => {
    expect(familyChoices(treeOf({ partners: [1, 2], children: [3] }), { kind: 'sibling', of: 3 })).toEqual({ choices: [{ familyId: 10, label: 'Pierre Témoin et Anne Fictif' }], initial: 10 })
    expect(familyChoices(treeOf(), { kind: 'sibling', of: 3 }).initial).toBeNull()
  })
})

describe('champs déjà remplis', () => {
  const tree = treeOf({ partners: [1, 2], children: [3] })
  const nameAndSex = (...args: Parameters<typeof suggestPerson>) => {
    const { surname, sex } = suggestPerson(...args)
    return [surname, sex]
  }
  it('devine le nom et le sexe, jamais un décès', () => {
    expect(nameAndSex(tree, { kind: 'parent', of: 1, sex: 'M' }, null)).toEqual(['Témoin', 'M'])
    expect(nameAndSex(tree, { kind: 'parent', of: 1, sex: 'F' }, null)).toEqual(['', 'F'])
    expect(nameAndSex(tree, { kind: 'partner', of: 3 }, null)).toEqual(['', 'F'])
    expect(nameAndSex(tree, { kind: 'partner', of: 5 }, null)).toEqual(['', ''])
    expect(nameAndSex(tree, { kind: 'child', of: 2 }, 10)).toEqual(['Témoin', ''])
    expect(nameAndSex(tree, { kind: 'child', of: 2 }, null)).toEqual(['Fictif', ''])
    expect(nameAndSex(tree, { kind: 'sibling', of: 3 }, 10)).toEqual(['Témoin', ''])
    expect(blankPerson().isDead).toBe(false)
  })
  it('des seconds parents sont proposés comme incertains', () => {
    expect(initialPedigree(tree, { kind: 'parent', of: 3 }, null)).toBe('uncertain')
    expect(initialPedigree(tree, { kind: 'parent', of: 1 }, null)).toBe('birth')
    expect(initialPedigree(tree, { kind: 'child', of: 1 }, 10)).toBe('birth')
  })
  it('la filiation ne se demande que pour un nouveau lien', () => {
    expect(asksPedigree({ kind: 'parent', of: 3 }, 10)).toBe(false)
    expect(asksPedigree({ kind: 'parent', of: 3 }, null)).toBe(true)
    expect(asksPedigree({ kind: 'partner', of: 3 }, null)).toBe(false)
  })
  it('dit qui est ajouté, et à qui', () => {
    expect(relativeTitle(tree, { kind: 'parent', of: 2, sex: 'M' })).toBe('Ajouter le père d’Anne Fictif')
    expect(relativeTitle(tree, { kind: 'child', of: 6 })).toBe('Ajouter un enfant à une personne sans nom')
  })
})

describe('demande envoyée', () => {
  const rest = { pedigree: 'birth' as const, marriage: blank }
  it('un parent déjà marié garde son union : l’enfant la rejoint', () => {
    const target = { kind: 'parent' as const, of: 5, sex: 'M' as const }
    expect(relativeEdit(target, { ...rest, familyId: null, who: { id: 1 }, union: 10 })).toEqual({ kind: 'child', of: 1, familyId: 10, who: { id: 5 }, pedigree: 'birth' })
    expect(relativeEdit(target, { ...rest, familyId: null, who: { id: 1 }, union: null })).toEqual({ kind: 'parent', of: 5, familyId: null, who: { id: 1 }, pedigree: 'birth' })
    expect(relativeEdit(target, { ...rest, familyId: 12, who: { id: 1 }, union: 10 })).toMatchObject({ kind: 'parent', familyId: 12 })
  })
  it('un conjoint porte le mariage', () => {
    expect(relativeEdit({ kind: 'partner', of: 1 }, { ...rest, familyId: null, who: { id: 2 } })).toEqual({ kind: 'partner', of: 1, familyId: null, who: { id: 2 }, marriage: blank })
  })
})
