import { describe, expect, it } from 'vitest'
import { adoption } from '../../tests/support/adoption.ts'
import { person, family } from '../../tests/support/family.ts'
import { MemoryTree } from '../../tests/support/memory-tree.ts'
import { addEvent, addLink, addPerson, eventInput, proposal } from '../../tests/support/proposals.ts'
import { blankAct } from '../edit/acts.ts'
import { blankCase, type CaseInput } from '../research/cases.ts'
import { EditError, readEditable, type EventInput } from '../edit/edit.ts'
import {
  correctProposal, inOrder, layerOver, lineageOf, needsOf, nextToReview, prepareLead, prepareProposal, proposalTitle, readProposal, readyAmong, replacePerson, reviewOrder, StaleError, type Proposal, type ProposalContent, type ProposalView, type Ref,
} from './proposals.ts'
import { LoopError } from '../edit/relatives.ts'

const byId: (ref: Ref) => number | undefined = (ref) => ('id' in ref ? ref.id : undefined)
/** Prépare, puis écrit dans l'arbre en mémoire. */
function apply(tree: MemoryTree, one: Proposal, resolve = byId) {
  const prepared = prepareProposal(tree.store(), one, resolve)
  tree.write(prepared.records)
  tree.expectSound()
  return prepared
}
const print = (tree: MemoryTree, content: ProposalContent) => prepareProposal(tree.store(), proposal(content), byId).print
const refused = (tree: MemoryTree, content: ProposalContent) => () => prepareProposal(tree.store(), proposal(content), byId)
const eventsOf = (tree: MemoryTree, id: number) => readEditable(tree.records.get(id)!).events.map(({ input }) => input)
const source = ['0 @S1@ SOUR', '1 TITL Registre fictif']
/** I1 Pierre, I2 Anne, I3 Jean, F1 : 4. */
const sexed = [...person('I1', 'Pierre /Témoin/', '1770'), '1 SEX M', '1 FAMS @F1@', ...person('I2', 'Anne /Fictif/', '1775'), '1 SEX F', '1 FAMS @F1@', ...person('I3', 'Jean /Témoin/', '12 MAR 1802'), '1 SEX M', '1 FAMC @F1@', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@']

describe('ajouter une personne', () => {
  it('crée un père, puis place la mère à côté de lui', () => {
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/'), '1 SEX M')
    const { madeId } = apply(tree, proposal(addPerson('Paul', 'M', ['parent', { id: 1 }], { birth: { date: '1770', place: 'Testigny' } })))
    expect(tree.lines(madeId!)).toEqual(expect.arrayContaining(['1 NAME Paul /Témoin/', '2 DATE 1770']))
    apply(tree, proposal(addPerson('Rose', 'F', ['parent', { id: 1 }])))
    expect(tree.links().filter(({ role }) => role === 'child')).toHaveLength(1)
    expect(tree.links().filter(({ role }) => role === 'partner')).toHaveLength(2)
  })

  it('ne prend pas la place d’un parent connu, sauf filiation incertaine à part', () => {
    const tree = new MemoryTree(...sexed)
    expect(refused(tree, addPerson('Paul', 'M', ['parent', { id: 3 }]))).toThrow('déjà prise')
    apply(tree, proposal(addPerson('Paul', 'M', ['parent', { id: 3 }], {}, { pedigree: 'uncertain' })))
    expect(tree.links().filter(({ role, individual }) => role === 'child' && individual === 3)).toHaveLength(2)
    expect(tree.lines(3).filter((line) => line.includes('CHALLENGED'))).toHaveLength(1)
  })

  it('ajoute un enfant à la bonne union, et demande laquelle s’il y en a plusieurs', () => {
    const tree = new MemoryTree(...sexed)
    apply(tree, proposal(addPerson('Luc', 'M', ['child', { id: 1 }])))
    expect(tree.links().filter(({ family: own, role }) => own === 4 && role === 'child')).toHaveLength(2)
    apply(tree, proposal(addPerson('Rose', 'F', ['partner', { id: 1 }], {}, { marriage: { date: '1810', place: '' } })))
    expect(refused(tree, addPerson('Zoé', 'F', ['child', { id: 1 }]))).toThrow('plusieurs unions')
    apply(tree, proposal(addPerson('Zoé', 'F', ['child', { id: 1 }], {}, { with: { id: 2 } })))
    expect(tree.links().filter(({ family: own, role }) => own === 4 && role === 'child')).toHaveLength(3)
  })

  it('ajoute un frère, et une personne sans lien', () => {
    const tree = new MemoryTree(...sexed)
    apply(tree, proposal(addPerson('Luc', 'M', ['sibling', { id: 3 }])))
    expect(tree.links().filter(({ family: own, role }) => own === 4 && role === 'child')).toHaveLength(2)
    const { madeId } = apply(tree, proposal(addPerson('Seul', 'M', null)))
    expect(tree.links().some(({ individual }) => individual === madeId)).toBe(false)
  })

  it('cite sa source sur la fiche, ses dates et le mariage', () => {
    const tree = new MemoryTree(...sexed, ...source)
    const { madeId, records } = apply(tree, proposal(
      addPerson('Rose', 'F', ['partner', { id: 3 }], { birth: { date: '1805', place: '' } }, { marriage: { date: '1825', place: 'Testigny' } }), { source: { id: 5 }, page: 'vue 3', quality: '3' },
    ))
    expect(tree.lines(madeId!)).toEqual(expect.arrayContaining(['1 SOUR @S1@', '2 SOUR @S1@', '3 PAGE vue 3', '3 QUAY 3']))
    const couple = records.find(({ after }) => after?.tag === 'FAM')!
    expect(tree.lines(couple.recordId)).toEqual(expect.arrayContaining(['1 MARR', '2 SOUR @S1@']))
  })
})

describe('adoption et autre nom', () => {
  /** I1 Luc, I2 Anne, I3 Paul, I4 Jean, I5 Rose, I6 Zoé, F1 : 7, F2 : 8. */
  const [anne, paul, jean] = [{ id: 2 }, { id: 3 }, { id: 4 }]
  const before = () => new MemoryTree(...adoption('before'))
  const adopt = (adopters: Ref[], change: Partial<EventInput> = {}): ProposalContent => ({ ...(addEvent(jean, eventInput('ADOP', change)) as Extract<ProposalContent, { kind: 'event' }>), adopters })

  it('ajoute l’adoption et son lien, sans toucher aux parents de naissance', () => {
    const tree = before()
    const { records } = apply(tree, proposal(adopt([paul], { type: 'simple' }), { source: { id: 9 } }))
    expect(records).toHaveLength(3)
    const lines = tree.lines(4)
    expect(lines.slice(lines.indexOf('1 ADOP Y'))).toEqual(['1 ADOP Y', '2 TYPE simple', '2 FAMC @NF101@', '3 ADOP HUSB', '2 SOUR @S1@', '3 QUAY 2'])
    expect(lines).toEqual(expect.arrayContaining(['1 FAMC @F1@', '2 PEDI BIRTH', '1 FAMC @NF101@', '2 PEDI ADOPTED']))
    expect(tree.lines(101)).toEqual(['0 @NF101@ FAM', '1 HUSB @I3@', '1 CHIL @I4@'])
  })

  it('retrouve un lien déjà connu, et l’union de deux adoptants', () => {
    const known = new MemoryTree(...adoption('couple').filter((line) => !/^2 FAMC|^3 ADOP/.test(line)))
    const { input: target } = readEditable(known.records.get(4)!).events.find(({ input }) => input.tag === 'ADOP')!
    expect(apply(known, proposal({ ...(adopt([paul]) as object), target, event: target } as ProposalContent)).records).toHaveLength(1)
    expect(known.lines(4)).toEqual(expect.arrayContaining(['2 FAMC @F2@', '3 ADOP HUSB']))

    // Zoé n'est l'enfant de personne : Luc et Anne, un couple, l'adoptent.
    const tree = new MemoryTree(...adoption('before').filter((line, at, all) => line !== '1 CHIL @I6@' && !(line === '1 FAMC @F2@' && all.slice(0, at).includes('0 @I6@ INDI'))))
    apply(tree, proposal({ ...(adopt([{ id: 1 }, anne]) as object), person: { id: 6 } } as ProposalContent))
    expect(tree.lines(6)).toEqual(expect.arrayContaining(['2 FAMC @F1@', '3 ADOP BOTH', '1 FAMC @F1@', '2 PEDI ADOPTED']))
  })

  it('ne fait jamais d’un parent de naissance un parent adoptif', () => {
    expect(refused(before(), adopt([anne]))).toThrow('déjà son parent')
    expect(refused(before(), adopt([paul, anne]))).toThrow('déjà son parent')
    expect(refused(before(), adopt([jean]))).toThrow('elle-même')
  })

  it('une correction qui ne parle pas d’adoption garde qui adopte', () => {
    const tree = new MemoryTree(...adoption('couple'))
    const { input: target } = readEditable(tree.records.get(4)!).events.find(({ input }) => input.tag === 'ADOP')!
    const old = { ...target }
    delete old.adoption
    // Une proposition d'avant cette version n'a pas ce champ : elle reste valable.
    apply(tree, proposal(addEvent(jean, { ...old, type: 'plénière' }, old)))
    expect(tree.lines(4)).toEqual(expect.arrayContaining(['2 TYPE plénière', '2 FAMC @F2@', '3 ADOP HUSB']))
  })

  it('ajoute un nom d’adoption après le nom de naissance', () => {
    const tree = before()
    const content: ProposalContent = { kind: 'name', person: jean, given: 'Jean', surname: 'Adoptant', type: 'ADOPTION' }
    expect(proposalTitle(content, () => ({ name: 'Jean Naissant', sex: 'M' }))).toBe('Nom d’adoption de Jean Naissant : Jean Adoptant')
    apply(tree, proposal(content, { source: { id: 9 } }))
    expect(tree.lines(4).slice(1, 11)).toEqual(['1 NAME Jean /Naissant/', '2 GIVN Jean', '2 SURN Naissant', '1 NAME Jean /Adoptant/', '2 GIVN Jean', '2 SURN Adoptant', '2 TYPE OTHER', '3 PHRASE Nom d’adoption', '2 SOUR @S1@', '3 QUAY 2'])
    expect(refused(tree, content)).toThrow('déjà dans la fiche')
  })

  it('se lit d’une demande, et suit une personne réunie avec une autre', () => {
    const one = proposal(adopt([paul, { proposal: 12 }]))
    expect(readProposal(JSON.parse(JSON.stringify(one)))).toEqual(one)
    expect(needsOf(one)).toEqual([12])
    expect(replacePerson(one, 3, 33).content).toMatchObject({ adopters: [{ id: 33 }, { proposal: 12 }] })
    expect(correctProposal(one, { ...one, content: { ...one.content, adopters: undefined, event: eventInput('ADOP', { type: 'plénière' }) } })!.content).toMatchObject({ adopters: [paul, { proposal: 12 }], event: { type: 'plénière' } })
    for (const adopters of [[], [paul, paul], [paul, anne, jean], 'Paul', [{ id: 'x' }]]) expect(readProposal({ ...one, content: { ...one.content, adopters } })).toBeUndefined()
    expect(readProposal(proposal({ ...(addEvent(jean, eventInput('BIRT')) as object), adopters: [paul] } as ProposalContent))).toBeUndefined()
    const name = proposal({ kind: 'name', person: jean, given: 'Jean', surname: 'Adoptant', type: 'ADOPTION' })
    expect(readProposal(JSON.parse(JSON.stringify(name)))).toEqual(name)
    expect(readProposal({ ...name, content: { ...name.content, type: 'AUTRE' } })).toBeUndefined()
  })
})

describe('relier deux personnes', () => {
  it('relie un parent déjà dans l’arbre et met la source sur la fiche de l’enfant', () => {
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Paul /Témoin/'), '1 SEX M', ...source)
    apply(tree, proposal(addLink({ id: 2 }, 'parent', { id: 1 }), { source: { id: 3 } }))
    expect(tree.links()).toEqual(expect.arrayContaining([expect.objectContaining({ individual: 2, role: 'partner' }), expect.objectContaining({ individual: 1, role: 'child' })]))
    expect(tree.lines(1)).toContain('1 SOUR @S1@')
    expect(tree.lines(2)).not.toContain('1 SOUR @S1@')
  })

  it('corrige la nature d’une filiation connue, et refuse de ne rien changer', () => {
    const tree = new MemoryTree(...sexed)
    expect(refused(tree, addLink({ id: 1 }, 'parent', { id: 3 }))).toThrow('déjà la même chose')
    apply(tree, proposal(addLink({ id: 1 }, 'parent', { id: 3 }, { pedigree: 'adopted' })))
    expect(tree.lines(3)).toContain('2 PEDI ADOPTED')
    expect(refused(tree, addLink({ id: 3 }, 'child', { id: 1 }, { pedigree: 'adopted' }))).toThrow('déjà la même chose')
  })

  it('refuse une boucle, sans nommer personne dans le message court', () => {
    const tree = new MemoryTree(...sexed)
    let error: unknown
    try {
      refused(tree, addLink({ id: 3 }, 'parent', { id: 1 }))()
    } catch (cause) {
      error = cause
    }
    expect(error).toBeInstanceOf(LoopError)
    expect((error as LoopError).message).toContain('Témoin')
    expect((error as LoopError).plain).not.toContain('Témoin')
  })

  it('refuse un couple déjà formé, ou un lien avec soi-même', () => {
    const tree = new MemoryTree(...sexed)
    expect(refused(tree, addLink({ id: 1 }, 'partner', { id: 2 }))).toThrow('déjà en couple')
    expect(refused(tree, addLink({ id: 1 }, 'sibling', { id: 1 }))).toThrow('son propre proche')
  })
})

describe('événements, noms, notes et sources', () => {

  it('ajoute un événement avec sa source, sans toucher au reste', () => {
    const tree = new MemoryTree(...sexed, ...source)
    apply(tree, proposal(addEvent({ id: 1 }, eventInput('DEAT', { date: '3 mai 1840', place: 'Testigny' })), { source: { id: 5 } }))
    expect(tree.lines(1).slice(-5)).toEqual(['1 DEAT', '2 DATE 3 MAY 1840', '2 PLAC Testigny', '2 SOUR @S1@', '3 QUAY 2'])
  })

  it('corrige l’événement visé, même si la fiche a bougé autour, et le dit périmé s’il a changé', () => {
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/', '1802'), '2 NOTE Vu', '1 OCCU fileur')
    const [target] = eventsOf(tree, 1)
    const content = addEvent({ id: 1 }, { ...target!, date: '12 mars 1802', notes: [...target!.notes, { at: null, text: 'Relu' }] }, target)
    apply(tree, proposal(addEvent({ id: 1 }, eventInput('OCCU', { value: 'maire' }))))
    apply(tree, proposal(content))
    expect(tree.lines(1)).toEqual(expect.arrayContaining(['2 DATE 12 MAR 1802', '2 NOTE Vu', '2 NOTE Relu']))
    expect(refused(tree, content)).toThrow(StaleError)
  })

  it('note le mariage du couple', () => {
    const tree = new MemoryTree(...sexed)
    const wedding = (spouse: Ref | null): ProposalContent => ({ kind: 'event', person: { id: 1 }, isUnion: true, spouse, target: null, event: eventInput('MARR', { date: '1800' }) })
    apply(tree, proposal(wedding({ id: 2 })))
    expect(tree.lines(4)).toContain('2 DATE 1800')
    expect(refused(tree, { ...wedding({ id: 3 }) } as ProposalContent)).toThrow('n’ont pas d’union')
    expect(refused(tree, { kind: 'event', person: { id: 3 }, isUnion: true, spouse: null, target: null, event: eventInput('MARR') })).toThrow('pas d’union')
  })

  it('corrige un nom, ajoute une note, crée et complète une source', () => {
    const tree = new MemoryTree(...sexed, ...source)
    apply(tree, proposal({ kind: 'identity', person: { id: 3 }, given: 'Jean Baptiste', surname: 'Témoin', nickname: '', sex: 'M' }, { source: { id: 5 } }))
    expect(tree.lines(3)).toEqual(expect.arrayContaining(['1 NAME Jean Baptiste /Témoin/', '2 SOUR @S1@']))
    apply(tree, proposal({ kind: 'note', person: { id: 3 }, text: 'Parti en 1830.' }, { source: { id: 5 } }))
    expect(tree.lines(3)).toContain('1 NOTE Parti en 1830.')
    apply(tree, proposal({ kind: 'act', act: 5, fields: { ...blankAct(), title: 'Registre fictif', transcription: 'Ce jour…' } }))
    expect(tree.lines(5)).toEqual(['0 @S1@ SOUR', '1 TITL Registre fictif', '1 TEXT Ce jour…'])
    const { madeId } = apply(tree, proposal({ kind: 'act', act: null, fields: { ...blankAct(), title: 'Autre registre', repository: 'Archives fictives' } }))
    expect(tree.lines(madeId!)).toContain('1 TITL Autre registre')
    expect(refused(tree, { kind: 'act', act: null, fields: blankAct() })).toThrow(EditError)
  })
})

describe('retirer une note', () => {
  const noted = [
    ...person('I1', 'Pierre /Témoin/', '1770'), '2 NOTE Vu', '2 NOTE Relu', '1 SEX M', '1 FAMS @F1@', '1 NOTE Une note', '1 NOTE En double', '1 NOTE En double', '2 SOUR @S1@', '1 NOTE <p>Mise en <b>forme</b></p>', '2 MIME text/html',
    '1 SNOTE @N1@', '1 SNOTE @N2@', '1 OCCU fileur', '2 NOTE Vu', '1 OCCU maire', '2 NOTE Vu',
    ...person('I2', 'Anne /Fictif/', '1775'), '1 SEX F', '1 FAMS @F1@', '1 SNOTE @N2@',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 NOTE Sur l’union', '1 MARR', '2 DATE 1800', '2 NOTE Aux bans',
    '0 @N1@ SNOTE Pour lui seul', '0 @N2@ SNOTE Pour les deux', '0 @S1@ SOUR', '1 TITL Registre fictif',
  ]
  const remove = (text: string, change: Partial<Extract<ProposalContent, { kind: 'remove-note' }>> = {}): ProposalContent =>
    ({ kind: 'remove-note', person: { id: 1 }, isUnion: false, spouse: null, event: null, text, copy: 0, ...change })

  it('retire la seule note visée, même mise en forme ou en double', () => {
    const tree = new MemoryTree(...noted)
    const before = tree.lines(1)
    apply(tree, proposal(remove('Une note')))
    expect(tree.lines(1)).toEqual(before.filter((line) => line !== '1 NOTE Une note'))
    apply(tree, proposal(remove('Mise en forme')))
    expect(tree.lines(1).join()).not.toContain('text/html')
    // La seconde des deux, avec sa source : la première reste.
    apply(tree, proposal(remove('En double', { copy: 1 })))
    expect(tree.lines(1).filter((line) => line.includes('En double') || line.includes('@S1@'))).toEqual(['1 NOTE En double'])
    // Elle reste retirable si l'autre est partie avant elle.
    apply(tree, proposal(remove('En double', { copy: 1 })))
    expect(tree.lines(1).join()).not.toContain('En double')
  })

  it('retire une note d’un événement, de la personne ou du couple, sans toucher aux autres', () => {
    const tree = new MemoryTree(...noted)
    const [birth, spinner] = eventsOf(tree, 1)
    apply(tree, proposal(remove('Vu', { event: spinner! })))
    expect(tree.lines(1).filter((line) => line === '2 NOTE Vu')).toHaveLength(2)
    // Une autre note du même événement partie avant, ou sa date corrigée : celle-ci se retire encore.
    apply(tree, proposal(remove('Vu', { event: birth! })))
    apply(tree, proposal(addEvent({ id: 1 }, { ...eventsOf(tree, 1)[0]!, date: '1771' }, eventsOf(tree, 1)[0])))
    apply(tree, proposal(remove('Relu', { event: birth! })))
    expect(tree.lines(1).slice(0, 6).join()).not.toContain('NOTE')
    const wedding = readEditable(tree.records.get(3)!).events[0]!.input
    apply(tree, proposal(remove('Aux bans', { isUnion: true, spouse: { id: 2 }, event: wedding })))
    apply(tree, proposal(remove('Sur l’union', { isUnion: true, spouse: { id: 2 } })))
    expect(tree.lines(3)).toEqual(['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1800'])
  })

  it('une note partagée quitte cette fiche seule, et l’arbre quand plus personne ne la cite', () => {
    const tree = new MemoryTree(...noted)
    apply(tree, proposal(remove('Pour les deux')))
    expect([tree.lines(1).includes('1 SNOTE @N2@'), tree.lines(2).includes('1 SNOTE @N2@'), tree.records.has(5)]).toEqual([false, true, true])
    apply(tree, proposal(remove('Pour les deux', { person: { id: 2 } })))
    apply(tree, proposal(remove('Pour lui seul')))
    expect([tree.records.has(4), tree.records.has(5)]).toEqual([false, false])
  })

  it('est périmée si la note a changé ou n’est plus là', () => {
    const tree = new MemoryTree(...noted)
    apply(tree, proposal(remove('Une note')))
    for (const gone of [remove('Une note'), remove('Autre'), remove('Vu'), remove('Aux bans', { isUnion: true, spouse: { id: 2 } })]) expect(refused(tree, gone)).toThrow(StaleError)
    // Deux événements semblables, et aucun n'est celui qui a été montré : rien n'est choisi au hasard.
    expect(refused(tree, remove('Vu', { event: eventInput('OCCU', { value: 'meunier' }) }))).toThrow(StaleError)
  })

  it('ne périme pas la correction de son événement, et n’y revient pas', () => {
    const tree = new MemoryTree(...noted)
    const [birth] = eventsOf(tree, 1)
    const correction = addEvent({ id: 1 }, { ...birth!, place: 'Testigny' }, birth)
    apply(tree, proposal(remove('Vu', { event: birth! })))
    apply(tree, proposal(correction))
    expect(tree.lines(1).slice(2, 6)).toEqual(['1 BIRT', '2 DATE 1770', '2 NOTE Relu', '2 PLAC Testigny'])
  })

  it('se nomme, se lit, et ne change pas de cible', () => {
    const personOf = () => ({ name: 'Anne Fictif', sex: 'F' })
    expect(proposalTitle(remove('a'), personOf)).toBe('Note sur Anne Fictif, à retirer')
    expect(proposalTitle(remove('a', { event: eventInput('BIRT') }), personOf)).toBe('Note à retirer : naissance d’Anne Fictif')
    expect(proposalTitle(remove('a', { isUnion: true, spouse: { id: 2 } }), personOf)).toBe('Note à retirer : union d’Anne Fictif et d’Anne Fictif')
    const good = proposal(remove('Vu', { event: eventInput('BIRT'), copy: 1 }))
    expect(readProposal(JSON.parse(JSON.stringify(good)))).toEqual(good)
    expect(correctProposal(good, proposal(remove('Autre', { person: { id: 2 } })))?.content).toEqual(good.content)
    for (const bad of [remove(''), remove('a', { copy: -1 }), remove('a', { person: { proposal: 3 } }), remove('a', { spouse: { id: 2 } })]) expect(readProposal(proposal(bad))).toBeUndefined()
    expect(readProposal(proposal(remove('a'), { source: { id: 5 } }))).toBeUndefined()
  })
})

describe('empreinte de ce qui est en jeu', () => {
  it('change avec l’information visée, pas avec le reste de la fiche', () => {
    const tree = new MemoryTree(...sexed)
    const birth = addEvent({ id: 3 }, eventInput('BIRT', { date: '1801' }))
    const death = addEvent({ id: 3 }, eventInput('DEAT', { date: '1870' }))
    const [first, last] = [print(tree, birth), print(tree, death)]
    apply(tree, proposal(birth))
    expect(print(tree, death)).toBe(last)
    expect(print(tree, birth)).not.toBe(first)
  })

  it('ne change pas entre père et mère, mais avec un autre père ou un enfant du même prénom', () => {
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/'), '1 SEX M')
    const [father, mother] = [addPerson('Paul', 'M', ['parent', { id: 1 }], {}, { pedigree: 'uncertain' }), addPerson('Rose', 'F', ['parent', { id: 1 }], {}, { pedigree: 'uncertain' })]
    const before = [print(tree, father), print(tree, mother)]
    apply(tree, proposal(father))
    expect(print(tree, mother)).toBe(before[1])
    expect(print(tree, father)).not.toBe(before[0])
    const child = addPerson('Luc', 'M', ['child', { id: 1 }])
    apply(tree, proposal(addPerson('Zoé', 'F', ['child', { id: 1 }])))
    const free = print(tree, child)
    apply(tree, proposal(addPerson('Luc Marie', 'M', ['child', { id: 1 }])))
    expect(print(tree, child)).not.toBe(free)
  })
})

describe('propositions enchaînées', () => {
  it('se préparent les unes sur les autres comme si les premières étaient dans l’arbre', () => {
    const chain = [
      proposal({ kind: 'act', act: null, fields: { ...blankAct(), title: 'Registre fictif' } }),
      proposal(addPerson('Paul', 'M', ['parent', { id: 1 }]), { source: { proposal: 0 } }),
      proposal(addPerson('Rose', 'F', ['parent', { id: 1 }])),
      proposal(addPerson('Marc', 'M', ['parent', { proposal: 1 }])),
      proposal(addEvent({ proposal: 3 }, eventInput('DEAT', { date: '1790' }))),
      proposal({ kind: 'event', person: { proposal: 1 }, isUnion: true, spouse: { proposal: 2 }, target: null, event: eventInput('MARR', { date: '1800' }) }),
    ]
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/'))
    const made: (number | null)[] = []
    const resolve = (ref: Ref) => ('id' in ref ? ref.id : (made[ref.proposal] ?? undefined))
    const layer = layerOver(tree.store())
    const drafted = chain.map((one) => {
      const prepared = prepareProposal(layer.store, one, resolve)
      layer.add(prepared.records)
      made.push(prepared.madeId)
      return prepared
    })
    expect(tree.records.size).toBe(1)

    made.length = 0
    const real = chain.map((one) => {
      const prepared = apply(tree, one, resolve)
      made.push(prepared.madeId)
      return prepared
    })
    expect(real.map((one) => one.print)).toEqual(drafted.map((one) => one.print))
    expect([...layer.drafts.values()].map((one) => one?.tag).sort()).toEqual([...tree.records.values()].map((one) => one.tag).sort())
    expect(tree.links()).toHaveLength(5)
  })

  it('refuse une proposition dont la base manque', () => {
    expect(refused(new MemoryTree(...family), addPerson('Marc', 'M', ['parent', { proposal: 9 }]))).toThrow('s’appuie sur une proposition')
  })

  it('dit ce qu’il faut valider avant, dans l’ordre, même en boucle', () => {
    expect(needsOf(proposal(addPerson('Marc', 'M', ['parent', { proposal: 4 }], {}, { with: { proposal: 4 } }), { source: { proposal: 2 } }))).toEqual([4, 2])
    const needs: Record<number, number[]> = { 1: [], 2: [5], 3: [2, 1], 5: [], 7: [8], 8: [7] }
    expect(inOrder([3, 5], (id) => needs[id]!)).toEqual([5, 2, 1, 3])
    expect(inOrder([7], (id) => needs[id]!)).toEqual([8, 7])
  })
})

describe('valider une lignée', () => {
  const view = (id: number, needs: number[], change: Partial<ProposalView> = {}) => ({ id, needs: needs.map((need) => ({ id: need, title: '', revision: `r${need}` })), revision: `r${id}`, isStale: false, problem: '', ...change }) as ProposalView
  const list = [view(1, []), view(2, [1]), view(3, [1, 2]), view(4, []), view(5, [1], { isStale: true }), view(6, [9])]
  it('prend ce qui s’appuie sur elle, et laisse ce qui n’est pas prêt', () => {
    expect(lineageOf(list, 1).map(({ id }) => id)).toEqual([1, 2, 3, 5])
    expect(readyAmong(lineageOf(list, 1)).map(({ id }) => id)).toEqual([1, 2, 3])
    expect(readyAmong([list[2]!, list[5]!]).map(({ id }) => id)).toEqual([1, 2, 3, 9, 6])
  })
})

describe('titre et lecture', () => {
  it('nomme la proposition', () => {
    const personOf = () => ({ name: 'Anne Fictif', sex: 'F' })
    expect(proposalTitle(addPerson('Paul', 'M', ['parent', { id: 1 }]), personOf)).toBe('Paul Témoin, père d’Anne Fictif')
    expect(proposalTitle(addLink({ id: 1 }, 'child', { id: 2 }), personOf)).toBe('Lien : Anne Fictif, fille d’Anne Fictif')
    expect(proposalTitle(addEvent({ id: 1 }, eventInput('DEAT')), personOf)).toBe('Décès d’Anne Fictif')
  })

  it('refuse ce qui n’a pas la bonne forme', () => {
    const good = proposal(addPerson('Paul', 'M', ['parent', { id: 1 }]))
    expect(readProposal(JSON.parse(JSON.stringify(good)))).toEqual(good)
    for (const bad of [
      null, {}, { ...good, quality: '7' }, { ...good, source: { id: 1, proposal: 2 } }, { ...good, content: { ...good.content, relation: { kind: 'cousin' } } },
      proposal(addEvent({ id: 1 }, eventInput('MARR'))), proposal(addEvent({ id: 1 }, eventInput('BIRT'), eventInput('DEAT'))),
      proposal({ kind: 'act', act: null, fields: blankAct() }, { source: { id: 2 } }),
    ]) expect(readProposal(bad)).toBeUndefined()
  })

  it('une correction garde ce que la proposition vise', () => {
    const before = proposal(addPerson('Paul', 'M', ['parent', { id: 1 }]), { source: { id: 5 } })
    const after = correctProposal(before, proposal(addPerson('Paul Marie', 'M', ['child', { id: 2 }], {}, { pedigree: 'adopted' }), { source: null, quality: '1', reason: 'Autre' }))
    expect(after).toEqual({ ...before, quality: '1', content: addPerson('Paul Marie', 'M', ['parent', { id: 1 }], {}, { pedigree: 'adopted' }) })
    const target = eventInput('BIRT', { date: '1802' })
    expect(correctProposal(proposal(addEvent({ id: 1 }, { ...target, date: '1803' }, target)), proposal(addEvent({ id: 9 }, { ...target, date: '1804' }, { ...target, date: '1' })))?.content)
      .toEqual(addEvent({ id: 1 }, { ...target, date: '1804' }, target))
    expect(correctProposal(before, proposal(addEvent({ id: 1 }, target)))).toBeUndefined()
  })
})

describe('pistes d’un dossier d’énigme', () => {
  const hypothesis = (more = {}): ProposalContent => ({ kind: 'hypothesis', caseId: 3, text: 'Marc serait son père', person: null, ...more })
  const clue = (more = {}): ProposalContent => ({ kind: 'clue', caseId: 3, text: 'Parrain en 1802', reference: 'Baptêmes, vue 12', link: '', weights: [], ...more })
  const dossier: CaseInput = { ...blankCase(), question: 'Qui est son père ?', hypotheses: [{ id: 1, text: 'Paul', personId: null, verdict: 'open' }] }

  it('un indice s’appuie sur une hypothèse encore proposée, et la retrouve', () => {
    const next = prepareLead(proposal(hypothesis()), 12, dossier, byId).dossier!.next
    const second = proposal(clue({ weights: [{ hypothesis: { proposal: 12 }, side: 'for' }, { hypothesis: { id: 1 }, side: 'against' }] }), { source: { id: 8 } })
    expect(needsOf(second)).toEqual([12])
    expect(prepareLead(second, 13, next, byId)).toMatchObject({ records: [], madeId: null, dossier: { id: 3, next: { clues: [{ id: -13, actId: 8, weights: [{ hypothesisId: -12, side: 'for' }, { hypothesisId: 1, side: 'against' }] }] } } })
    // Validée, elle se cite aussi par son numéro dans le dossier.
    const twice = proposal(clue({ weights: [{ hypothesis: { proposal: 12 }, side: 'for' }, { hypothesis: { id: -12 }, side: 'against' }] }))
    expect(prepareLead(twice, 13, next, byId).dossier!.next.clues[0]!.weights).toEqual([{ hypothesisId: -12, side: 'for' }])
  })

  it('refuse un dossier supprimé ou une hypothèse absente', () => {
    expect(() => prepareLead(proposal(hypothesis()), 1, undefined, byId)).toThrow('Ce dossier n’existe plus.')
    expect(() => prepareLead(proposal(clue({ weights: [{ hypothesis: { id: 9 }, side: 'for' }] })), 1, dossier, byId)).toThrow(/n’est plus dans ce dossier/)
  })

  it('se lit, se nomme et se corrige sans changer ce qu’elle vise', () => {
    const good = proposal(clue({ weights: [{ hypothesis: { id: -4 }, side: 'for' }] }), { source: { id: 8 } })
    expect(readProposal(JSON.parse(JSON.stringify(good)))).toEqual(good)
    for (const bad of [hypothesis({ text: ' ' }), hypothesis({ caseId: '3' }), clue({ text: '' }), clue({ link: 'javascript:alert(1)' }), clue({ weights: [{ hypothesis: { id: 0 }, side: 'for' }] }), clue({ weights: [{ hypothesis: { id: 1 }, side: 'x' }] })]) {
      expect(readProposal(proposal(bad))).toBeUndefined()
    }
    expect(readProposal(proposal(hypothesis(), { source: { id: 8 } }))).toBeUndefined()
    expect(proposalTitle(hypothesis(), () => ({ name: '', sex: '' }))).toBe('Hypothèse : Marc serait son père')
    expect(proposalTitle(hypothesis({ text: '', person: { id: 1 } }), () => ({ name: 'Marc Témoin', sex: 'M' }))).toBe('Hypothèse : Marc Témoin')
    expect(correctProposal(good, proposal(clue({ caseId: 9, text: 'Parrain, 1803' })))).toEqual({ ...good, content: { ...good.content, text: 'Parrain, 1803' } })
    expect(correctProposal(proposal(hypothesis({ person: { id: 1 } })), proposal(hypothesis({ caseId: 9, text: 'Autre' })))?.content).toEqual(hypothesis({ person: { id: 1 }, text: 'Autre' }))
  })
})

describe('relire une par une', () => {
  const one = (id: number, ...needs: number[]) => ({ id, needs: needs.map((need) => ({ id: need, title: '', revision: '' })) })

  it('lit une source, puis aussitôt ce qu’elle prouve', () => {
    expect(reviewOrder([one(1), one(2), one(3, 1), one(4, 2), one(5, 1, 3), one(6)])).toEqual([1, 3, 5, 2, 4, 6])
  })
  it('attend tout ce dont une proposition dépend, même rangé après elle', () => {
    expect(reviewOrder([one(5, 1, 2), one(1), one(2)])).toEqual([1, 2, 5])
    // Ce qui n'est pas dans la liste n'empêche pas de la lire.
    expect(reviewOrder([one(5, 9)])).toEqual([5])
  })
  it('avance, saute ce qui part, et revient au début après la dernière', () => {
    expect(nextToReview([1, 2, 3], 1, new Set([1]))).toBe(2)
    expect(nextToReview([1, 2, 3], 1, new Set([1, 2]))).toBe(3)
    expect(nextToReview([1, 2, 3], 3, new Set([3]))).toBe(1)
    expect(nextToReview([1, 2, 3], undefined, new Set())).toBe(1)
    expect(nextToReview([1], 1, new Set([1]))).toBeUndefined()
  })
})
