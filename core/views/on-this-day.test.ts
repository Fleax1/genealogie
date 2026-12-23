import { describe, expect, it } from 'vitest'
import { ancestorsOf } from '../tree/ancestors.ts'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import { onThisDay } from './on-this-day.ts'

const TODAY = gregorianToJdn(2026, 12, 23)
const one = (id: number, rest: Partial<CompactPerson> = {}): CompactPerson => ({ id, given: `P${id}`, surname: 'Témoin', sex: id % 2 ? 'F' : 'M', ...rest })
/** 1 est la racine, 2 et 3 ses parents, 4 le père de 2, 9 une sœur de 1. */
const treeOf = (people: Partial<Record<number, Partial<CompactPerson>>>, marriage: CompactFamily['marriage'] = undefined, others: CompactFamily[] = []) => indexTree({
  importedAt: 1,
  people: [1, 2, 3, 4, 9].map((id) => one(id, people[id])),
  families: [{ id: 10, partners: [2, 3], children: [1, 9], ...(marriage && { marriage }) }, { id: 11, partners: [4], children: [2] }, ...others],
})
const found = (tree: ReturnType<typeof treeOf>, today = TODAY) => onThisDay(tree, ancestorsOf(tree, 1), today)
const birthOn = (date: string, today = TODAY) => found(treeOf({ 2: { birth: { date } } }), today)

describe('onThisDay', () => {
  it('trouve la naissance, le mariage et le décès, du plus proche ancêtre au plus lointain', () => {
    const tree = treeOf({ 4: { birth: { date: '23 DEC 1802' } }, 3: { death: { date: '23 DEC 1901' } } }, { date: '23 DEC 1850' })
    expect(found(tree)).toEqual([
      { tag: 'MARR', personIds: [2, 3], year: 1850, years: 176 },
      { tag: 'DEAT', personIds: [3], year: 1901, years: 125 },
      { tag: 'BIRT', personIds: [4], year: 1802, years: 224 },
    ])
  })

  it('laisse de côté la racine et ceux qui ne sont pas des ancêtres', () => {
    expect(found(treeOf({ 1: { birth: { date: '23 DEC 1990' } }, 9: { birth: { date: '23 DEC 1992' } } }))).toEqual([])
  })

  it('ne garde que les dates sûres au jour près', () => {
    for (const date of ['1802', 'DEC 1802', 'ABT 23 DEC 1802', 'BEF 23 DEC 1802', 'AFT 23 DEC 1802', 'BET 23 DEC 1802 AND 24 DEC 1802', 'FROM 23 DEC 1802', 'vers Noël']) expect(birthOn(date), date).toEqual([])
    expect(birthOn('22 DEC 1802')).toEqual([])
    expect(birthOn('23 NOV 1802')).toEqual([])
  })

  it('lit une date républicaine d’après son jour grégorien', () => {
    expect(birthOn('FRENCH_R 2 NIVO 11')).toMatchObject([{ year: 1802, years: 224 }])
  })

  it('attend le premier anniversaire', () => {
    expect(birthOn('23 DEC 2026')).toEqual([])
    expect(birthOn('23 DEC 2030')).toEqual([])
    expect(birthOn('23 DEC 2025')).toMatchObject([{ years: 1 }])
  })

  it('montre un 29 février le 28, les années qui n’en ont pas', () => {
    expect(birthOn('29 FEB 1804', gregorianToJdn(2027, 2, 28))).toMatchObject([{ year: 1804, isLeapDay: true }])
    expect(birthOn('29 FEB 1804', gregorianToJdn(2027, 3, 1))).toEqual([])
    expect(birthOn('29 FEB 1804', gregorianToJdn(2028, 2, 28))).toEqual([])
    expect(birthOn('29 FEB 1804', gregorianToJdn(2028, 2, 29))).toEqual([{ tag: 'BIRT', personIds: [2], year: 1804, years: 224 }])
    expect(birthOn('28 FEB 1804', gregorianToJdn(2027, 2, 28))).toEqual([{ tag: 'BIRT', personIds: [2], year: 1804, years: 223 }])
  })

  it('nomme un baptême ou une inhumation pour ce qu’ils sont', () => {
    expect(found(treeOf({ 2: { birth: { tag: 'CHR', date: '23 DEC 1802' }, death: { tag: 'BURI', date: '23 DEC 1860' } } })).map(({ tag }) => tag)).toEqual(['CHR', 'BURI'])
  })

  it('donne aussi le mariage d’un ancêtre avec un autre conjoint, l’ancêtre en premier', () => {
    const tree = treeOf({}, undefined, [{ id: 12, partners: [9, 4], children: [], marriage: { date: '23 DEC 1820' } }])
    expect(found(tree)).toEqual([{ tag: 'MARR', personIds: [4, 9], year: 1820, years: 206 }])
  })

  it('ne dit rien d’une personne masquée, même comme conjoint', () => {
    const tree = treeOf({ 2: { isHidden: true, birth: { date: '23 DEC 1950' } } }, { date: '23 DEC 1980' })
    expect(found(tree)).toEqual([])
  })
})
