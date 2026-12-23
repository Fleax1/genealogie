import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson, type Marks } from '../tree/compact.ts'
import { MISSING_FIELDS } from '../research/missing.ts'
import { prepareMissing } from './print-missing.ts'
import type { MissingSubject, PrintContent } from './print.ts'

const people: CompactPerson[] = [
  { id: 1, given: 'Jean', surname: 'Témoin', sex: 'M', life: '1802 – 1850', birth: { date: '3 MAR 1802', place: 0, hasProof: true }, death: { date: '1 MAY 1850', place: 0, hasProof: true }, job: 'meunier' },
  { id: 2, given: 'Pierre', surname: 'Témoin', sex: 'M', birth: { date: 'ABT 1770', place: 0 } },
  { id: 3, given: 'Anne', surname: 'Fictif', sex: 'F' },
  { id: 4, given: 'Personne vivante', surname: '', isHidden: true },
]
const families: CompactFamily[] = [{ id: 20, partners: [2, 3], children: [1, 4], marriage: { date: '1801' } }]
const print = (more: Partial<MissingSubject> = {}, { marks = {}, contents = ['sosa'], max, rootId = 1 }: { marks?: Marks; contents?: PrintContent[]; max?: number; rootId?: number | null } = {}) => {
  const tree = indexTree({ importedAt: 1, people, families, places: ['Testigny, France'], marks })
  const document = prepareMissing({ tree, rootId, contents }, { kind: 'missing', filter: { name: '', place: '', event: 'any', states: {} }, sort: { by: 'name' }, fields: MISSING_FIELDS, ...more }, { today: gregorianToJdn(2026, 5, 1), name: 'Famille : Témoin' }, max)
  if (document.kind !== 'missing') throw new Error('Mauvais document')
  return document
}

describe('PDF des informations manquantes', () => {
  it('donne une ligne par personne et une case par information', () => {
    const { title, subtitle, details, columns, rows } = print()
    expect([title, subtitle, details]).toEqual(['Informations manquantes', 'Famille : Témoin', ['3 personnes, tout l’arbre.']])
    // Une personne masquée n'est pas dans la liste, comme à l'écran.
    expect(rows.map(({ name }) => name).toSorted()).toEqual(['Anne Fictif', 'Jean Témoin', 'Pierre Témoin'])
    const jean = rows.find(({ name }) => name === 'Jean Témoin')!
    expect(jean).toMatchObject({ life: '1802 – 1850', sosa: 'Sosa 1' })
    expect(jean.cells[0]).toEqual({ state: 'complete', text: '3 mars 1802' })
    const pierre = rows.find(({ name }) => name === 'Pierre Témoin')!
    expect(pierre.cells[0]).toMatchObject({ state: 'vague', text: 'vers 1770' })
    expect(pierre.cells[2]).toMatchObject({ state: 'missing' })
    expect(pierre.cells[2]!.period).toMatch(/18/)
    // Le nombre à chercher suit les lignes imprimées.
    expect(columns[0]).toEqual({ label: 'Naissance', count: 2 })
    expect(print({}, { contents: [] }).rows.some(({ sosa }) => sosa)).toBe(false)
  })

  it('peut se limiter à ce qui reste à chercher, dans les colonnes choisies', () => {
    const names = (more: Partial<MissingSubject>, marks: Marks = {}) => print({ isSought: true, ...more }, { marks }).rows.map(({ name }) => name)
    expect(names({ fields: ['birth'] })).toEqual(['Anne Fictif', 'Pierre Témoin'])
    // Une information ignorée n'est plus à chercher, mais reste écrite comme telle.
    expect(names({ fields: ['birth'] }, { 3: ['birth'] })).toEqual(['Pierre Témoin'])
    const anne = print({ fields: ['birth'] }, { marks: { 3: ['birth'] } }).rows.find(({ name }) => name === 'Anne Fictif')!
    expect(anne.cells).toEqual([{ state: 'ignored' }])
    expect(print({ fields: ['birth'], isSought: true }).details[1]).toBe('Seulement les personnes à qui il manque quelque chose dans ces colonnes.')
  })

  it('suit les filtres et le tri de l’écran, et les dit', () => {
    const { rows, details } = print({ filter: { name: 'temoin', place: 'Testigny', event: 'birth', states: { birth: ['vague', 'missing'] } }, sort: { by: 'birth' }, kept: { side: 'paternal' } })
    expect(rows.map(({ name }) => name)).toEqual(['Pierre Témoin'])
    expect(details[0]).toBe('1 personne : ancêtres directs, côté paternel, nom « temoin », né à « Testigny », naissance : manquant ou imprécis.')
    expect(print({ sort: { by: 'name', isReversed: true } }).rows[0]!.name).not.toBe('Anne Fictif')
  })

  it('refuse une liste vide ou démesurée', () => {
    expect(() => print({ filter: { name: 'zzz', place: '', event: 'any', states: {} } })).toThrow('Personne ne correspond')
    expect(() => print({ fields: ['father'], isSought: true, filter: { name: 'jean', place: '', event: 'any', states: {} } })).toThrow('Rien ne manque')
    expect(() => print({}, { max: 2 })).toThrow('3 lignes')
  })
})
