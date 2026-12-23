import { describe, expect, it } from 'vitest'
import { person } from '../../tests/support/family.ts'
import { MemoryTree } from '../../tests/support/memory-tree.ts'
import { addLink, addPerson, proposal } from '../../tests/support/proposals.ts'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import { contributedEvent, contributedRelative, contributionFamilies } from './contribution.ts'
import { draftId, refOf } from '../tree/drafts.ts'
import { prepareProposal, readProposal, type ProposalContent, type Ref } from './proposals.ts'
import { blankPerson } from '../edit/relative-choices.ts'

const people: CompactPerson[] = [
  { id: 1, given: 'Pierre', surname: 'Témoin', sex: 'M' }, { id: 2, given: 'Anne', surname: 'Fictif', sex: 'F' },
  { id: 3, given: 'Jean', surname: 'Témoin', sex: 'M' }, { id: 4, given: 'Rose', surname: 'Modèle', sex: 'F' }, { id: -7000, given: 'Paul', surname: 'Témoin', sex: 'M' },
]
const treeOf = (...families: Partial<CompactFamily>[]) => indexTree({ importedAt: 0, people, families: families.map((family, at) => ({ id: 10 + at, partners: [], children: [], ...family })) })
const luc = { ...blankPerson(), given: 'Luc', surname: 'Témoin', sex: 'M' }
const blank = { date: '', place: '' }
const answers = { familyId: null, who: { person: luc }, pedigree: 'birth', marriage: blank } as const
const relationOf = (content: ProposalContent) => (content.kind === 'person' || content.kind === 'link' ? content.relation : undefined)

describe('désigner quelqu’un', () => {
  it('reconnaît une personne déjà proposée à son numéro de brouillon', () => {
    expect([draftId(7, 0), draftId(7, 12)]).toEqual([-7000, -7012])
    expect([refOf(3), refOf(-7000), refOf(-7012)]).toEqual([{ id: 3 }, { proposal: 7 }, { proposal: 7 }])
  })
})

describe('proposer un proche', () => {
  it('propose un parent, à côté de celui qui est connu ou d’une filiation à part', () => {
    const tree = treeOf({ partners: [1], children: [3], pedigrees: { 3: 'ADOPTED' } })
    const target = { kind: 'parent', of: 3, sex: 'F' } as const
    // La place libre est dans une famille adoptive : la filiation proposée est la même.
    expect(relationOf(contributedRelative(tree, target, { ...answers, familyId: 10 }))).toMatchObject({ kind: 'parent', of: { id: 3 }, with: null, pedigree: 'adopted' })
    expect(relationOf(contributedRelative(tree, target, { ...answers, pedigree: 'uncertain' }))).toMatchObject({ pedigree: 'uncertain' })
    expect(contributedRelative(tree, { kind: 'parent', of: -7000 }, answers)).toMatchObject({ kind: 'person', person: luc, relation: { of: { proposal: 7 } } })
  })

  it('propose un enfant avec son autre parent, ou sans autre parent connu', () => {
    const tree = treeOf({ partners: [1, 2] }, { partners: [1, 4] })
    const target = { kind: 'child', of: 1 } as const
    expect(relationOf(contributedRelative(tree, target, { ...answers, familyId: 11 }))).toMatchObject({ with: { id: 4 } })
    expect(relationOf(contributedRelative(tree, target, { ...answers, familyId: 11 }))).not.toHaveProperty('isAlone')
    expect(relationOf(contributedRelative(tree, target, answers))).toMatchObject({ with: null, isAlone: true })
    expect(relationOf(contributedRelative(treeOf(), target, answers))).not.toHaveProperty('isAlone')
  })

  it('propose un conjoint comme autre parent des enfants', () => {
    const tree = treeOf({ partners: [1], children: [3] }, { partners: [1] })
    const target = { kind: 'partner', of: 1 } as const
    const marriage = { date: '1800', place: 'Testigny' }
    expect(relationOf(contributedRelative(tree, target, { ...answers, familyId: 10, marriage }))).toMatchObject({ kind: 'partner', with: { id: 3 }, marriage })
    expect(relationOf(contributedRelative(tree, target, answers))).toMatchObject({ with: null })
    // Une union vide ne se distingue pas d'une nouvelle dans une proposition : elle n'est pas offerte.
    expect(contributionFamilies(tree, target).choices.map(({ familyId }) => familyId)).toEqual([10, null])
    expect(contributionFamilies(treeOf({ partners: [1] }), target)).toMatchObject({ choices: [{ familyId: null }], initial: null })
  })

  it('ne fait choisir la famille que pour un enfant ou un conjoint', () => {
    const tree = treeOf({ partners: [1], children: [3] })
    expect(contributionFamilies(tree, { kind: 'parent', of: 3, sex: 'F' })).toEqual({ choices: [expect.objectContaining({ familyId: 10 })], initial: 10 })
    expect(contributionFamilies(tree, { kind: 'child', of: 1 }).choices).toHaveLength(1)
  })

  it('relie quelqu’un de l’arbre, et rejoint l’union choisie du parent', () => {
    const tree = treeOf({ partners: [1, 2] })
    const target = { kind: 'parent', of: 3, sex: 'M' } as const
    expect(contributedRelative(tree, target, { ...answers, who: { id: 1 } })).toMatchObject({ kind: 'link', person: { id: 1 }, relation: { kind: 'parent', of: { id: 3 } } })
    expect(contributedRelative(tree, target, { ...answers, who: { id: 1 }, union: 10 })).toMatchObject({ kind: 'link', person: { id: 3 }, relation: { kind: 'child', of: { id: 1 }, with: { id: 2 } } })
  })
})

describe('proposer un événement', () => {
  const event = { tag: 'MARR', type: '', value: '', date: '1800', place: '', cause: '', notes: [] }
  it('dit de quel couple il s’agit', () => {
    const tree = treeOf({ partners: [1, 2] })
    expect(contributedEvent(tree, 1, 10, null, event)).toEqual({ kind: 'event', person: { id: 1 }, isUnion: true, spouse: { id: 2 }, target: null, event })
    expect(contributedEvent(tree, 1, 1, event, event)).toEqual({ kind: 'event', person: { id: 1 }, isUnion: false, spouse: null, target: event, event })
  })
})

describe('ce que la proposition écrirait', () => {
  /** I1 Pierre marié à I2 Anne, I3 enfant de Pierre seul : F1 est 4, F2 est 5. */
  const family = [
    ...person('I1', 'Pierre /Témoin/'), '1 SEX M', '1 FAMS @F1@', '1 FAMS @F2@', ...person('I2', 'Anne /Fictif/'), '1 SEX F', '1 FAMS @F1@', ...person('I3', 'Jean /Témoin/'), '1 SEX M', '1 FAMC @F2@',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '0 @F2@ FAM', '1 HUSB @I1@', '1 CHIL @I3@',
  ]
  const byId = (ref: Ref) => ('id' in ref ? ref.id : undefined)
  const apply = (tree: MemoryTree, content: ProposalContent) => {
    const prepared = prepareProposal(tree.store(), proposal(content), byId)
    tree.write(prepared.records)
    tree.expectSound()
    return prepared
  }
  const membersOf = (tree: MemoryTree, id: number, role: string) => tree.links().filter((one) => one.family === id && one.role === role).map(({ individual }) => individual)

  it('met l’enfant sans autre parent connu avec les siens, jamais dans un couple', () => {
    const tree = new MemoryTree(...family)
    const alone = addPerson('Luc', 'M', ['child', { id: 1 }], {}, { isAlone: true })
    const { madeId } = apply(tree, alone)
    expect(membersOf(tree, 5, 'child')).toEqual([3, madeId])
    const couple = new MemoryTree(...person('I1', 'Pierre /Témoin/'), '1 FAMS @F1@', ...person('I2', 'Anne /Fictif/'), '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@')
    apply(couple, alone)
    expect(membersOf(couple, 3, 'child')).toEqual([])
    expect(couple.links().filter(({ role }) => role === 'child')).toHaveLength(1)
  })

  it('donne aux enfants leur second parent, si la place est libre', () => {
    const tree = new MemoryTree(...family)
    const mother = addPerson('Rose', 'F', ['partner', { id: 1 }], {}, { with: { id: 3 } })
    const { madeId } = apply(tree, mother)
    expect(membersOf(tree, 5, 'partner')).toEqual([1, madeId])
    expect(() => apply(tree, mother)).toThrow('déjà deux parents')
    expect(() => apply(tree, addPerson('Rose', 'F', ['partner', { id: 1 }], {}, { with: { id: 2 } }))).toThrow('n’est pas l’enfant')
  })

  it('se relit telle qu’elle a été envoyée', () => {
    const one = proposal(addLink({ id: 2 }, 'child', { id: 1 }, { isAlone: true }))
    expect(readProposal(JSON.parse(JSON.stringify(one)))).toEqual(one)
    expect(readProposal({ ...one, content: { ...one.content, relation: { ...relationOf(one.content), isAlone: 'oui' } } })).toBeUndefined()
  })
})
