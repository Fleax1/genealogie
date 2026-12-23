import { describe, expect, it } from 'vitest'
import { ancestorsOf } from '../tree/ancestors.ts'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson, type Marks } from '../tree/compact.ts'
import { blankReading, checkJournal, type Reading } from './journal.ts'
import { assess } from './missing.ts'
import { emptyActFilter, filterActs, groupActs, missingActs, type ActFilter } from './missing-acts.ts'
import { searchPeriods } from '../tree/periods.ts'

const TODAY = gregorianToJdn(2026, 12, 23)
type Someone = Partial<CompactPerson> & { id: number }
const family = (id: number, partners: number[], children: number[], more: Partial<CompactFamily> = {}): CompactFamily => ({ id, partners, children, ...more })

function read(list: Someone[], families: CompactFamily[] = [], { marks = {}, readings = [] }: { marks?: Marks; readings?: Partial<Reading>[] } = {}) {
  const tree = indexTree({ importedAt: 1, people: list.map((one) => ({ given: `P${one.id}`, surname: 'Fictif', ...one })), families, places: ['Villefictive, France', 'Testigny'], marks })
  const statusesOf = assess(tree, TODAY)
  const periods = searchPeriods(tree, TODAY)
  const journal = checkJournal(readings.map((one, id) => ({ ...blankReading('2026-12-01'), id, ...one })))
  const rows = missingActs({ tree, statusesOf, periodsOf: (id) => periods(id, statusesOf(id)), today: TODAY, checkJournal: journal }, list.map(({ id }) => id))
  return { tree, rows, keys: rows.map(({ key }) => key) }
}
const proven = (date: string, place = 0) => ({ date, place, hasProof: true as const })

describe('actes manquants de tout l’arbre', () => {
  it('ne donne un mariage qu’une fois, et compte aussi les collatéraux', () => {
    const { keys, rows } = read(
      [{ id: 1, birth: proven('4 MAY 1804'), death: proven('1 JAN 1870') }, { id: 2, birth: proven('1 JAN 1775') }, { id: 3, birth: proven('1 JAN 1776'), death: proven('1 JAN 1850') }, { id: 5, birth: { date: '1806' }, death: proven('1 JAN 1860') }],
      [family(90, [2, 3], [1, 5], { marriage: { date: '1800', place: 1 } })],
    )
    expect(keys.toSorted()).toEqual(['birth.5', 'death.2', 'marriage.90'])
    expect(rows.find(({ key }) => key === 'marriage.90')?.personIds).toEqual([2, 3])
  })

  it('ne réclame rien pour un enfant vivant de moins de 15 ans, une personne masquée ou sans nom', () => {
    expect(read([{ id: 1, birth: { date: '4 MAY 2015', place: 0 } }]).keys).toEqual([])
    expect(read([{ id: 1, isHidden: true }, { id: 2, given: '', surname: '' }]).keys).toEqual([])
    // Mort enfant : ses actes existent.
    expect(read([{ id: 1, birth: { date: '4 MAY 1810' }, death: { date: '1812' } }]).keys).toEqual(['birth.1', 'death.1'])
  })

  it('ne réclame pas ce qui est ignoré', () => {
    const someone = { id: 1, birth: { date: '1770' }, death: { date: '1840' } }
    expect(read([someone], [], { marks: { 1: ['birth'] } }).keys).toEqual(['death.1'])
    expect(read([someone], [], { marks: { 1: ['record'] } }).keys).toEqual([])
  })

  it('garde un acte déjà cherché, à part', () => {
    const { rows } = read([{ id: 1, birth: { date: '1810', place: 1 }, death: { date: '1870' } }], [], { readings: [{ kinds: ['birth'], place: 'Testigny', from: 1810, to: 1810, personIds: [1] }] })
    expect(rows.map(({ key, isSearched }) => [key, isSearched])).toEqual([['death.1', false], ['birth.1', true]])
  })
})

describe('filtres et classement', () => {
  const { tree, rows } = read([
    { id: 1, birth: proven('4 MAY 1830'), death: proven('1 JAN 1880') },
    { id: 2, sex: 'M', given: 'Étienne', birth: { date: '1800', place: 0 }, death: { date: 'BET 1860 AND 1869', place: 1 } },
    { id: 3, sex: 'F', given: 'Rose', surname: 'Modèle', birth: { date: '1805', place: 1 }, death: { date: '1871', place: 1 } },
    { id: 4, sex: 'M', birth: { date: '1770', place: 0 }, death: proven('1 JAN 1820') },
  ], [family(90, [2, 3], [1], { marriage: proven('1 JAN 1829') }), family(91, [4], [2], { isUnmarried: true })])
  const ancestors = ancestorsOf(tree, 1)
  const found = (more: Partial<ActFilter>) => filterActs(rows, tree, { ...emptyActFilter(), ...more }, ancestors).map(({ key }) => key).toSorted()

  it('par nom ou commune', () => {
    expect(found({ text: 'etienne' })).toEqual(['birth.2', 'death.2'])
    expect(found({ text: 'testi' })).toEqual(['birth.3', 'death.2', 'death.3'])
  })

  it('par sorte, par branche et par années', () => {
    expect(found({ field: 'birth' })).toEqual(['birth.2', 'birth.3', 'birth.4'])
    expect(found({ branch: 'father-father' })).toEqual(['birth.2', 'birth.4', 'death.2'])
    expect(found({ from: 1865, to: 1870 })).toEqual(['death.2'])
    expect(found({ from: 1870 })).toEqual(['death.3'])
    expect(found({ to: 1800 })).toEqual(['birth.2', 'birth.4'])
  })

  it('un acte sans date possible ne passe pas un filtre d’années', () => {
    const alone = read([{ id: 1 }])
    expect(filterActs(alone.rows, alone.tree, { ...emptyActFilter(), from: 1800 })).toEqual([])
  })

  it('par commune, la plus chargée d’abord, puis comme dans les registres', () => {
    expect(groupActs(rows, 'commune').map(({ title, rows: own }) => [title, own.map(({ key }) => key)])).toEqual([
      ['Testigny', ['birth.3', 'death.2', 'death.3']], ['Villefictive', ['birth.4', 'birth.2']],
    ])
  })

  it('par dizaine d’années, les dates inconnues à la fin', () => {
    const alone = read([{ id: 9 }]).rows
    expect(groupActs([...alone, ...rows], 'date').map(({ title }) => title)).toEqual(['1770 à 1779', '1800 à 1809', '1860 à 1869', '1870 à 1879', ''])
    expect(groupActs([], 'name')).toEqual([])
  })
})
