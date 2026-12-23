import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from '../dates/calendars.ts'
import { DEFAULT_LIMITS, findIssues, type CheckException } from '../research/checks.ts'
import { duplicateList, issueList, personReview, witnessList } from './claude-review.ts'
import { openForClaude } from './claude.ts'
import type { CompactFamily, CompactPerson } from '../tree/compact.ts'
import { findDuplicates } from '../merge/duplicates.ts'
import type { CitedPerson } from '../research/recurring.ts'

const TODAY = gregorianToJdn(2026, 12, 23)
const open = (people: (Partial<CompactPerson> & { id: number })[], families: CompactFamily[] = [], rootId: number | null = null) =>
  openForClaude({ importedAt: 1, people: people.map((one) => ({ given: `P${one.id}`, surname: 'Fictif', ...one })), families, places: ['Testigny'] }, rootId, TODAY)
type Source = ReturnType<typeof open>
const issuesOf = ({ tree, today }: Source) => findIssues(tree, today, DEFAULT_LIMITS)
const exceptionOf = ({ rule, personIds, print }: CheckException): CheckException => ({ rule, personIds, print })

describe('incohérences', () => {
  // 2, père de 1, est mort avant sa naissance. 3 a vécu 110 ans. 4 est mort avant d'être né.
  const source = open([
    { id: 1, birth: { date: '1830' } }, { id: 2, sex: 'M', birth: { date: '1800' }, death: { date: '1820' } },
    { id: 3, birth: { date: '1700' }, death: { date: '1810' } }, { id: 4, birth: { date: '1850' }, death: { date: '1840' } },
  ], [{ id: 90, partners: [2], children: [1] }], 1)
  const found = issuesOf(source)

  it('donne les points impossibles d’abord, les plus proches de la racine en tête, avec les dates qui se contredisent', () => {
    const list = issueList(source, found, [])
    expect(list).toMatchObject({ impossible: 2, rare: 1, total: 3 })
    expect(list.issues.map(({ problem, level, people }) => [problem, level, people.map(({ id }) => id)])).toEqual([
      ['Fait daté après le décès', 'impossible', [2]], ['Décès avant la naissance', 'impossible', [4]], ['Vie très longue', 'rare', [3]],
    ])
    expect(list.issues[0]!.facts).toEqual([
      { fact: 'Son décès', date: '1820' }, { fact: expect.stringMatching(/^Naissance de/), people: [{ id: 1, name: 'P1 Fictif' }], date: '1830', note: expect.stringContaining('après son décès') },
    ])
    expect(list.issues[0]!.likelyCause).toContain('homonyme')
  })

  it('se limite à une personne, aux ancêtres directs, à un niveau ou à une page', () => {
    const ids = (query: Parameters<typeof issueList>[3]) => issueList(source, found, [], query).issues.map(({ people }) => people[0]!.id)
    // Une personne seulement citée par un point est concernée aussi.
    expect(ids({ personId: 1 })).toEqual([2])
    expect(ids({ directAncestors: true })).toEqual([2])
    expect(ids({ level: 'rare' })).toEqual([3])
    expect(issueList(source, found, [], { limit: 1 })).toMatchObject({ total: 3, nextOffset: 1, issues: [{}] })
  })

  it('tait ce que l’utilisateur a jugé normal, et le rappelle si les dates ont changé', () => {
    const old = found.find(({ rule }) => rule === 'long-life')!
    expect(issueList(source, found, [exceptionOf(old)])).toMatchObject({ rare: 0, judgedNormal: 1 })
    const changed = issueList(source, found, [{ ...exceptionOf(old), print: '0'.repeat(16) }], { level: 'rare' })
    expect(changed.issues).toMatchObject([{ note: expect.stringContaining('jugé normal') }])
    expect(changed).not.toHaveProperty('judgedNormal')
  })

  it('ne dit rien d’une personne masquée, dont les dates manquent forcément', () => {
    const masked = open([{ id: 1, birth: { date: '1830' } }, { id: 2, isHidden: true, given: 'Personne vivante', surname: '' }])
    const point = { ...found[0]!, personIds: [1, 2] }
    expect(issueList(masked, [point], [])).toMatchObject({ impossible: 0, total: 0, issues: [] })
  })
})

describe('doublons', () => {
  const twin = { given: 'Luc', surname: 'Témoin', birth: { date: '12 MAR 1802', place: 0 } }
  const source = open([{ id: 1, ...twin }, { id: 2, ...twin, job: 'fileur' }, { id: 3 }, { id: 4, ...twin, birth: { date: '1700' } }])
  const found = findDuplicates(source.tree)

  it('donne chaque paire avec ce qui rapproche et ce qui sépare les deux fiches', () => {
    expect(duplicateList(source, found, [])).toMatchObject({
      total: 1, pairs: [{ level: 'probable', people: [{ id: 1, birth: '12 mars 1802, Testigny' }, { id: 2, job: 'fileur' }], inCommon: expect.arrayContaining(['Même nom', 'Nés le même jour']) }],
    })
    expect(duplicateList(source, found, []).pairs[0]).not.toHaveProperty('differences')
  })
  it('tait une paire que l’utilisateur a jugée différente, et se limite à une personne', () => {
    expect(duplicateList(source, found, [[1, 2]])).toEqual({ judgedDifferent: 1, total: 0, offset: 0, pairs: [] })
    expect(duplicateList(source, found, [], { personId: 2 }).total).toBe(1)
    expect(duplicateList(source, found, [], { personId: 3 }).total).toBe(0)
    expect(duplicateList(source, found, [], { directAncestors: true }).total).toBe(0)
  })
  it('rappelle sur une fiche ses incohérences et ses doublons, ou rien', () => {
    const review = { issues: issuesOf(source), exceptions: [], duplicates: found, distinct: [] }
    expect(personReview(source, 1, review)).toEqual({ possibleDuplicates: [{ level: 'probable', with: [{ id: 2, name: 'Luc Témoin' }], inCommon: expect.any(Array) }] })
    expect(personReview(source, 3, review)).toEqual({})
    expect(personReview(source, 1, { ...review, distinct: [[1, 2]] })).toEqual({})
  })
})

describe('témoins et parrains qui reviennent', () => {
  const source = open([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 7, given: 'Luc', surname: 'Témoin' }], [{ id: 90, partners: [1, 2], children: [3] }])
  const cited = (hostId: number, personId: number, more: Partial<CitedPerson> = {}): CitedPerson => ({ hostId, at: 0, tag: 'BIRT', role: 'Témoin', personId, ...more })

  it('donne les actes, avec leurs personnes, autour de quelqu’un', () => {
    expect(witnessList(source, [cited(3, 7, { date: '1802', place: 'Testigny' }), cited(90, 7, { tag: 'MARR' })], { personIds: [3] })).toEqual({
      total: 1, offset: 0,
      witnesses: [{ id: 7, name: 'Luc Témoin', acts: [
        { role: 'Témoin', event: 'Naissance', of: [{ id: 3, name: 'P3 Fictif' }], date: '1802', place: 'Testigny' },
        { role: 'Témoin', event: 'Mariage', of: [{ id: 1, name: 'P1 Fictif' }, { id: 2, name: 'P2 Fictif' }] },
      ] }],
    })
  })
  it('sans personne, cherche dans tout l’arbre', () => {
    const list = [cited(3, 7), cited(1, 7, { at: 1 }), cited(1, 2)]
    expect(witnessList(source, list)).toMatchObject({ total: 1, witnesses: [{ id: 7, acts: [{}, {}] }] })
  })
  it('garde un nom sans fiche, et coupe une liste d’actes trop longue', () => {
    const list = Array.from({ length: 14 }, (_, at): CitedPerson => ({ hostId: 3, at, tag: 'BIRT', role: 'Témoin', name: 'Marc Fictif' }))
    const [marc] = witnessList(source, list, { personIds: [3] }).witnesses
    expect(marc).toMatchObject({ name: 'Marc Fictif', sameSurname: true, moreActs: 4 })
    expect(marc!.acts).toHaveLength(10)
    expect(marc).not.toHaveProperty('id')
  })
})
