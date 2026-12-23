import { describe, expect, it } from 'vitest'
import { ancestorsOf, parentageOf } from './ancestors.ts'
import { layoutAscent } from '../views/ascent-view.ts'
import { indexTree, type CompactFamily, type CompactPerson } from './compact.ts'
import { descendantsOf } from './descendants.ts'
import { layoutDescent } from '../views/descent-view.ts'
import { draftFamily, draftPerson, isDraftLink, proposalsAbout, waitingOn, withDrafts, type DraftTree } from './drafts.ts'
import { layoutFamily } from '../views/family-view.ts'
import { layoutAlliance, layoutBlood } from '../views/link-view.ts'
import { relationshipBetween, relationshipWithDrafts } from './relationship.ts'
import { layoutWheel } from '../views/wheel-view.ts'
import { parse } from '../../tests/support/gedcom.ts'

const someone = (id: number, sex = id % 2 === 0 ? 'M' : 'F'): CompactPerson => ({ id, given: `P${id}`, surname: 'Témoin', sex })
const treeOf = (count: number, ...families: CompactFamily[]) => indexTree({ importedAt: 1, people: Array.from({ length: count }, (_, rank) => someone(rank + 1)), families })
const draftOf = (people: CompactPerson[], ...families: CompactFamily[]): DraftTree => ({ version: '1.0', people, families, proposals: [] })
const couple = (id: number, partners: number[], children: number[], more: Partial<CompactFamily> = {}): CompactFamily => ({ id, partners, children, ...more })
const options = { up: 3, down: 2, hasCollaterals: true }

describe('fiches d’un brouillon', () => {
  it('garde de quoi dessiner une personne et sa famille', () => {
    const [marc, home] = parse('7.0', '0 @I1@ INDI', '1 NAME Marc /Témoin/', '1 SEX M', '1 BIRT', '2 DATE ABT 1740', '1 DEAT', '2 PLAC Testigny', '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@', '1 MARR', '2 DATE 1765').records.filter(({ tag }) => tag === 'INDI' || tag === 'FAM')
    expect(draftPerson(-1001, marc!)).toEqual({ id: -1001, given: 'Marc', surname: 'Témoin', sex: 'M', life: '° vers 1740', birth: { date: 'ABT 1740' }, death: {} })
    expect(draftFamily(-1002, home!, [{ id: -1001, role: 'partner' }, { id: 2, role: 'child' }], (id) => (id === 2 ? 'ADOPTED' : undefined)))
      .toEqual({ id: -1002, partners: [-1001], children: [2], pedigrees: { 2: 'ADOPTED' }, married: '1765', marriage: { date: '1765' } })
  })
})

describe('arbre avec ses brouillons', () => {
  const official = treeOf(4, couple(50, [3], [2], { married: '1800' }), couple(51, [2, 1], [4]))
  const drafted = withDrafts(official, draftOf([someone(-1000), someone(-2001)], couple(50, [-1000, 3], [2, -2001], { pedigrees: { [-2001]: 'ADOPTED' } })))

  it('complète une famille sans toucher à l’arbre officiel', () => {
    expect(official.personOf.has(-1000)).toBe(false)
    expect(official.parentFamilies.get(2)![0]!.partners).toEqual([3])
    expect(drafted.parentFamilies.get(2)).toEqual([couple(50, [-1000, 3], [2, -2001], { married: '1800', pedigrees: { [-2001]: 'ADOPTED' } })])
    expect(drafted.unions.get(3)).toBe(drafted.unions.get(3))
    expect(drafted.unions.get(3)![0]).toBe(drafted.parentFamilies.get(2)![0])
    expect(drafted.unions.get(-1000)![0]).toBe(drafted.parentFamilies.get(-2001)![0])
    expect(drafted.people).toBe(official.people)
  })

  it('distingue les liens proposés des liens officiels', () => {
    expect([isDraftLink(drafted, 50, -1000), isDraftLink(drafted, 50, 3), isDraftLink(drafted, 50, 2), isDraftLink(official, 50, 3)]).toEqual([true, false, false, false])
  })

  it('laisse de côté un lien vers une personne absente', () => {
    const partial = withDrafts(official, draftOf([], couple(-1001, [-1000, 99], [1]), couple(-2002, [-9], [])))
    expect(partial.parentFamilies.get(1)).toEqual([couple(-1001, [], [1])])
    expect(partial.unions.has(99)).toBe(false)
  })

  it('un brouillon ne prend jamais la place d’une filiation officielle', () => {
    const adopted = treeOf(4, couple(50, [2, 3], [1], { pedigrees: { 1: 'ADOPTED' } }))
    const next = withDrafts(adopted, draftOf([someone(-1000)], couple(-1001, [-1000], [1], { pedigrees: { 1: 'BIRTH' } })))
    expect(parentageOf(next, 1)).toMatchObject({ father: 2, mother: 3, isAdoptive: true })
  })
})

describe('dessins', () => {
  // 1 n'a que sa mère, 3. Claude propose le père de 1, puis le père de celui-ci.
  const official = treeOf(5, couple(50, [3], [1]))
  const drafted = withDrafts(official, draftOf([someone(-1000), someone(-2000)], couple(50, [-1000, 3], [1]), couple(-2001, [-2000], [-1000])))
  const ids = (nodes: readonly { id?: number; isDraft?: boolean }[]) => nodes.flatMap(({ id, isDraft }) => (isDraft ? [id] : [])).toSorted((a, b) => a! - b!)

  it('vue famille : les ancêtres proposés à leur place, et leurs traits', () => {
    const { nodes, lines } = layoutFamily(drafted, 1, options)
    expect(ids(nodes)).toEqual([-2000, -1000])
    expect(nodes.find(({ id }) => id === -1000)).toMatchObject({ relation: 'Père', branch: 'father-father' })
    // Deux traits proposés : du père au couple, et du grand-père au père. Celui qui descend vers 1 reste officiel.
    expect(lines.filter(({ isDraft }) => isDraft)).toHaveLength(2 + 1)
    expect(layoutFamily(official, 1, options).lines.some(({ isDraft }) => isDraft)).toBe(false)
  })

  it('n’offre pas d’ajouter quelqu’un autour d’une personne qui n’est pas dans l’arbre', () => {
    const next = withDrafts(treeOf(2), draftOf([someone(-1000)], couple(-1001, [-1000], [1])))
    const unknown = layoutFamily(next, 1, options).nodes.filter(({ id }) => id === undefined)
    // La mère de 1 se saisit dans une famille à créer ; les parents du père proposé, non.
    expect(unknown.map(({ relation, missing }) => [relation, missing])).toEqual(expect.arrayContaining([
      ['Mère inconnue', { kind: 'parent', of: 1, familyId: null, sex: 'F' }], ['Père inconnu', undefined],
    ]))
  })

  it('vue famille : conjoint, enfant et fratrie', () => {
    const base = treeOf(6, couple(50, [2, 3], [1, 4]), couple(51, [6, 1], []))
    const next = withDrafts(base, draftOf([someone(-1000), someone(-2000), someone(-3000)], couple(50, [2, 3], [1, 4, -1000]), couple(51, [6, 1], [-2000]), couple(-3001, [-3000, 4], [])))
    const { nodes, lines } = layoutFamily(next, 1, options)
    expect(ids(nodes)).toEqual([-2000, -1000])
    expect(lines.filter(({ isDraft }) => isDraft)).toHaveLength(2)
    const union = layoutFamily(next, 4, options)
    expect(ids(union.nodes)).toEqual([-3000, -1000])
  })

  it('ascendance et roue', () => {
    const ancestors = ancestorsOf(drafted, 1)
    const ascent = layoutAscent(drafted, ancestors, { generations: 4 })
    expect(ids(ascent.nodes)).toEqual([-2000, -1000])
    expect(ascent.lines.filter(({ isDraft }) => isDraft)).toHaveLength(2)
    expect(ids(layoutWheel(drafted, 1, { generations: 4 }).sectors)).toEqual([-2000, -1000])
  })

  it('roue : une personne de l’arbre que Claude propose de relier est en pointillés aussi', () => {
    const next = withDrafts(official, draftOf([], couple(50, [2, 3], [1])))
    expect(ids(layoutWheel(next, 1, { generations: 3 }).sectors)).toEqual([2])
    expect(ids(layoutFamily(next, 1, options).nodes)).toEqual([])
  })

  it('descendance : un enfant proposé ne décale pas les numéros des autres', () => {
    const base = indexTree({ importedAt: 1, families: [couple(50, [2], [3, 4])], people: [someone(2), { ...someone(3), birth: { date: '1800' } }, { ...someone(4), birth: { date: '1810' } }] })
    const next = withDrafts(base, draftOf([{ ...someone(-1000), birth: { date: '1805' } }, someone(-2000)], couple(50, [2], [3, 4, -1000]), couple(-2001, [-1000], [-2000])))
    const descent = descendantsOf(next, 2)!
    expect(descent.places.map(({ id, number }) => [id, number])).toEqual([[2, '1'], [3, '1.1'], [-1000, '1.A'], [4, '1.2'], [-2000, '1.A.A']])
    const { nodes, lines } = layoutDescent(next, descent, { generations: 4 })
    expect(ids(nodes)).toEqual([-2000, -1000])
    expect(lines.filter(({ isDraft }) => isDraft)).toHaveLength(3)
  })
})

describe('lien de parenté par un brouillon', () => {
  // 1 et 5 : aucun lien connu. Claude propose un même père.
  const official = treeOf(6, couple(50, [2], [1]), couple(51, [6], [5]))
  const siblings = withDrafts(official, draftOf([someone(-1000)], couple(-1001, [-1000], [2, 6])))

  it('se montre et se dit, avec la réponse de l’arbre officiel', () => {
    const found = relationshipWithDrafts(official, siblings, 1, 5)
    expect(found.official).toEqual({ type: 'none' })
    expect(found.relationship).toMatchObject({ type: 'blood', links: [{ ancestors: [-1000] }] })
    if (found.relationship.type !== 'blood') throw new Error('attendu')
    const [link] = found.relationship.links
    expect(found.isDraft(link)).toBe(true)
    const layout = layoutBlood(siblings, 1, 5, link)
    expect(layout.nodes.filter(({ isDraft }) => isDraft).map(({ id }) => id)).toEqual([-1000])
    expect(layout.lines.filter(({ isDraft }) => isDraft)).toHaveLength(2)
  })

  it('ne passe jamais devant un lien officiel', () => {
    const cousins = treeOf(8, couple(50, [2], [1]), couple(51, [6], [5]), couple(52, [8], [2, 6]))
    const next = withDrafts(cousins, draftOf([], couple(50, [2], [1, 5])))
    const { relationship, official: other, isDraft } = relationshipWithDrafts(cousins, next, 1, 5)
    if (relationship.type !== 'blood') throw new Error('attendu')
    expect(other).toBeUndefined()
    expect(relationship.links.map(isDraft)).toEqual([false, ...relationship.links.slice(1).map(() => true)])
    expect(relationship.links.length).toBeGreaterThan(1)
  })

  it('garde la réponse officielle quand aucun brouillon ne compte', () => {
    const { relationship, official: other } = relationshipWithDrafts(official, siblings, 1, 2)
    expect(relationship).toEqual(relationshipBetween(official, 1, 2))
    expect(other).toBeUndefined()
  })

  it('par alliance aussi', () => {
    const next = withDrafts(official, draftOf([], couple(-1001, [2, 5], [])))
    const { relationship, official: other, isDraft } = relationshipWithDrafts(official, next, 2, 5)
    if (relationship.type !== 'alliance') throw new Error('attendu')
    expect([other?.type, isDraft(relationship.link)]).toEqual(['none', true])
    expect(layoutAlliance(next, 2, 5, relationship.link).lines.map(({ isDraft: own }) => own)).toEqual([true])
  })
})

describe('propositions d’une personne', () => {
  const draft: DraftTree = {
    version: '1.0', people: [], families: [],
    proposals: [{ id: 1, title: 'Marc, père de Pierre', personIds: [-1000, 4], adds: -1000 }, { id: 2, title: 'Décès de Pierre', personIds: [4] }, { id: 3, title: 'Note sur Marc', personIds: [-1000] }],
  }
  it('liste ce qui la concerne, et compte ce que le dessin ne montre pas', () => {
    expect(proposalsAbout(draft, 4).map(({ id }) => id)).toEqual([1, 2])
    expect(proposalsAbout(draft, -1000).map(({ id }) => id)).toEqual([1, 3])
    expect([waitingOn(draft, 4), waitingOn(draft, 5)].map((list) => list.map(({ id }) => id))).toEqual([[2], []])
  })
})
