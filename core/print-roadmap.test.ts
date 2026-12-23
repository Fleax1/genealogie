import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from './calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson } from './compact.ts'
import type { Gazetteer } from './gazetteer.ts'
import { indexCountry } from './gazetteer.ts'
import { blankReading, type Reading } from './journal.ts'
import { prepareRoadmap, readRoadmapRequest, type RoadmapSubject, type RoadmapTree } from './print-roadmap.ts'

const gazetteer: Gazetteer = {
  world: { countries: { FR: [46, 2] }, cities: [] },
  countries: new Map([['FR', indexCountry('FR', { areas: [['', '', 0, 0], ['76', 'Seine-Maritime', 49.6, 1], ['27', 'Eure', 49.1, 1]], places: 'Testigny\t1\t49.5\t1\nBourg-Modèle\t2\t49\t1' })]]),
}
const people: CompactPerson[] = [
  { id: 1, given: 'Jean', surname: 'Témoin', sex: 'M', life: '1802', birth: { date: '1802', place: 0 }, death: { date: '1 MAY 1850', place: 0, hasProof: true } },
  { id: 2, given: 'Pierre', surname: 'Témoin', sex: 'M', birth: { date: '1 MAY 1770', place: 0, hasProof: true }, death: { date: '1 MAY 1840', place: 0, hasProof: true } },
  { id: 3, given: 'Anne', surname: 'Fictif', sex: 'F', birth: { date: '1 MAY 1775', place: 0, hasProof: true }, death: { date: '1841', place: 1 } },
]
const families: CompactFamily[] = [{ id: 20, partners: [2, 3], children: [1], marriage: { date: '1801', place: 0 } }]
const tree = (treeId: number, name: string, readings: Partial<Reading>[] = [], rootId: number | null = 1): RoadmapTree => ({
  treeId, name, rootId, tree: indexTree({ importedAt: 1, people, families, places: ['Testigny, Seine-Maritime', 'Bourg-Modèle, Eure'], marks: {} }),
  readings: readings.map((one, id) => ({ ...blankReading('2026-12-01'), id, ...one })),
})
const print = (trees: RoadmapTree[], more: Partial<RoadmapSubject> = {}, max?: number) => {
  const document = prepareRoadmap(trees, { treeIds: trees.map(({ treeId }) => treeId), text: '', field: 'all', ...more }, { today: gregorianToJdn(2026, 5, 1), gazetteer }, max)
  if (document.kind !== 'roadmap') throw new Error('Mauvais document')
  return document
}

describe('PDF de la feuille de route', () => {
  it('range les actes par dépôt et par commune, avec de quoi reconnaître chaque personne', () => {
    const { title, details, hasTrees, stops } = print([tree(1, 'Arbre A')])
    expect([title, details, hasTrees]).toEqual(['Feuille de route', ['3 actes, 2 dépôts.', 'Arbre : Arbre A.'], false])
    expect(stops.map(({ title: name, count }) => [name, count])).toEqual([['Archives départementales de la Seine-Maritime', '2 actes'], ['Archives départementales de l’Eure', '1 acte']])
    const [birth, wedding] = stops[0]!.communes[0]!.rows
    expect(birth).toMatchObject({ act: 'Acte de naissance', people: [{ name: 'Jean Témoin', life: '1802' }], lines: ['Enfant de Pierre Témoin et Anne Fictif'] })
    expect(birth!.when).toContain('1802')
    expect(wedding!.people.map(({ name }) => name)).toEqual(['Pierre Témoin', 'Anne Fictif'])
  })

  it('dit de quel arbre vient chaque acte quand il y en a plusieurs', () => {
    const { hasTrees, details, stops } = print([tree(1, 'Arbre A'), tree(2, 'Arbre B')])
    expect([hasTrees, details[1]]).toEqual([true, 'Arbres : Arbre A, Arbre B.'])
    expect(stops[1]!.communes[0]!.rows.map((row) => row.tree)).toEqual(['Arbre A', 'Arbre B'])
  })

  it('se limite à un dépôt, une sorte d’acte, un nom ou aux ancêtres directs, et le dit', () => {
    const one = print([tree(1, 'Arbre A')], { repository: 'FR-27' })
    expect([one.title, one.stops.length]).toEqual(['Archives départementales de l’Eure', 1])
    expect(print([tree(1, 'Arbre A')], { field: 'death', text: 'anne', isDirect: true }).details[0]).toBe('1 acte, 1 dépôt : ancêtres directs, décès et sépultures, « anne ».')
    // Sans racine, un arbre n'a pas d'ancêtres directs.
    expect(() => print([tree(1, 'Arbre A', [], null)], { isDirect: true })).toThrow('Aucun acte')
    expect(() => print([tree(1, 'Arbre A')], { repository: 'FR-14' })).toThrow('Aucun acte')
    expect(() => print([tree(1, 'Arbre A')], {}, 2)).toThrow('3 actes')
  })

  it('rappelle où reprendre un registre, et oublie ceux qui sont finis', () => {
    const reading = { kinds: ['marriage' as const], place: 'Testigny', from: 1801, to: 1801, personIds: [2] }
    const rows = (result: Reading['result']) => print([tree(1, 'Arbre A', [{ ...reading, result, callNumber: '3 E 12', views: '1 à 45' }])]).stops[0]!.communes[0]!.rows
    expect(rows('partial')[1]!.lines).toEqual(['À finir : mariages, 1801, 3 E 12, vues 1 à 45'])
    expect(rows('nothing')).toHaveLength(1)
  })
})

describe('demande d’impression', () => {
  const valid = { subject: { treeIds: [1, 2, 1], text: '', field: 'all' }, paper: 'a4', theme: 'sober', textSize: 'normal' }
  it('garde ce qui est compris et refuse le reste', () => {
    expect(readRoadmapRequest(valid)?.subject).toEqual({ treeIds: [1, 2], text: '', field: 'all' })
    expect(readRoadmapRequest({ ...valid, subject: { ...valid.subject, repository: 'FR-2A', isDirect: true } })?.subject).toMatchObject({ repository: 'FR-2A', isDirect: true })
    for (const subject of [{}, { ...valid.subject, treeIds: [] }, { ...valid.subject, treeIds: ['1'] }, { ...valid.subject, field: 'autre' }, { ...valid.subject, text: 'a'.repeat(300) }, { ...valid.subject, repository: 4 }]) {
      expect(readRoadmapRequest({ ...valid, subject })).toBeUndefined()
    }
    expect(readRoadmapRequest({ ...valid, paper: 'a0' })).toBeUndefined()
    expect(readRoadmapRequest(null)).toBeUndefined()
  })
})
