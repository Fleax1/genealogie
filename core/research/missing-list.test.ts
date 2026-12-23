import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactPerson } from '../tree/compact.ts'
import { assess } from './missing.ts'
import { countStates, listMissing, markable, missingCsv, type MissingFilter, type MissingSort } from './missing-list.ts'
import { searchPeriods } from '../tree/periods.ts'
import { buildSearchIndex } from '../tree/search.ts'

const people: CompactPerson[] = [
  { id: 1, given: 'Jean', surname: 'Témoin', birth: { date: '12 MAR 1802', place: 0 }, death: { date: '1850', place: 1 }, job: 'fileur; tisserand' },
  { id: 2, given: 'Anne', surname: 'Fictif', birth: { date: 'ABT 1775', place: 1 } },
  { id: 3, given: 'Zoé', surname: 'Modèle', birth: { date: '3 MAY 1700', place: 2 } },
  { id: 4, given: 'Rose', surname: 'Gabarit' },
]
const tree = indexTree({
  importedAt: 1, people, places: ['Villefictive, France', 'Saint-Exemple', 'Bourg Villefictive'],
  families: [{ id: 9, partners: [1, 2], children: [], marriage: { date: '1825', place: 2 } }],
})
const index = buildSearchIndex(people)
const statusesOf = assess(tree, gregorianToJdn(2026, 12, 22))
const list = (filter: Partial<MissingFilter> = {}, sort?: MissingSort, isKept?: (id: number) => boolean) =>
  listMissing({ tree, index, statusesOf, isKept }, { name: '', place: '', event: 'any', states: {}, ...filter }, sort)

describe('listMissing', () => {
  it('range par nom, sans filtre', () => expect(list()).toEqual([2, 4, 3, 1]))

  it('combine les colonnes : l’une et l’autre, un état ou un autre', () => {
    expect(list({ states: { death: ['missing'] } })).toEqual([2, 4, 3])
    expect(list({ states: { death: ['missing'], birth: ['vague', 'complete'] } })).toEqual([2, 3])
    expect(list({ states: { death: [] } })).toHaveLength(4)
  })
  it('cherche une commune par ses mots, pour un événement ou pour tous', () => {
    expect(list({ place: 'villefic' })).toEqual([2, 3, 1])
    expect(list({ place: 'villefic', event: 'birth' })).toEqual([3, 1])
    expect(list({ place: 'saint exemple', event: 'death' })).toEqual([1])
    expect(list({ place: 'saint exemple', event: 'birth' })).toEqual([2])
    expect(list({ place: 'bourg', event: 'marriage' })).toEqual([2, 1])
    expect(list({ place: 'fictive' })).toEqual([])
  })
  it('combine le nom, la commune, un état et les ancêtres directs', () => {
    expect(list({ name: 'temoin' })).toEqual([1])
    const filter = { states: { death: ['missing' as const] }, place: 'villefictive', event: 'birth' as const }
    expect(list(filter)).toEqual([3])
    expect(list(filter, undefined, (id) => id !== 3)).toEqual([])
    expect(list({}, undefined, (id) => id < 3)).toEqual([2, 1])
  })
  it('trie par état, puis par date, puis par nom, « sans objet » toujours à la fin', () => {
    expect(list({}, { by: 'birth' })).toEqual([4, 2, 3, 1])
    expect(list({}, { by: 'birth', isReversed: true })).toEqual([1, 3, 2, 4])
    expect(list({}, { by: 'marriage' })).toEqual([2, 1, 4, 3])
    expect(list({}, { by: 'marriage', isReversed: true })).toEqual([2, 1, 4, 3])
    expect(list({}, { by: 'name', isReversed: true })).toEqual([1, 3, 4, 2])
  })
})

describe('informations ignorées', () => {
  const ignoring = assess({ ...tree, marks: { 2: ['birth'], 4: ['birth'] } }, gregorianToJdn(2026, 12, 22))
  const listed = (filter: Partial<MissingFilter>, sort?: MissingSort) => listMissing({ tree, index, statusesOf: ignoring }, { name: '', place: '', event: 'any', states: {}, ...filter }, sort)

  it('se retrouvent par leur filtre et se rangent après les autres, dans les deux sens', () => {
    expect(listed({ states: { birth: ['ignored'] } })).toEqual([2, 4])
    expect(listed({ states: { birth: ['missing', 'vague'] } })).toEqual([])
    expect(listed({}, { by: 'birth' })).toEqual([3, 1, 2, 4])
    expect(listed({}, { by: 'birth', isReversed: true })).toEqual([1, 3, 4, 2])
  })
  it('sont comptées à part et dites dans le CSV', () => {
    expect(countStates([1, 2, 3, 4], ignoring).birth).toEqual({ missing: 0, vague: 0, complete: 2, ignored: 2, none: 0 })
    expect(missingCsv([people[1]!], { fields: ['birth'], statusesOf: ignoring, sosaOf: () => undefined })).toContain('Fictif;Anne;;vers 1775;Ignoré')
  })
  it('désigne les personnes d’un choix à qui une action s’applique', () => {
    expect(markable([1, 2, 3, 4], 'birth', ignoring, true)).toEqual([])
    expect(markable([1, 2, 3, 4], 'birth', ignoring, false)).toEqual([2, 4])
    expect(markable([1, 2, 3, 4], 'death', ignoring, true)).toEqual([1, 2, 3, 4])
  })
})

describe('missingCsv', () => {
  const csv = (ids: number[], fields: Parameters<typeof missingCsv>[1]['fields']) =>
    missingCsv(ids.map((id) => tree.personOf.get(id)!), { fields, statusesOf, sosaOf: (id) => (id === 1 ? [1n, 12n] : undefined) })

  it('s’ouvre avec ses accents dans un tableur français', () => {
    const text = csv([1, 4], ['birth', 'job'])
    expect(text.startsWith('\uFEFFNom;Prénoms;Sosa;Naissance;Naissance : état;Métier;Métier : état\r\n')).toBe(true)
    expect(text.split('\r\n').slice(1)).toEqual([
      'Témoin;Jean;1, 12;12 mars 1802;Complet;"fileur; tisserand";Complet', 'Gabarit;Rose;;;Manquant;;Manquant', '',
    ])
  })
  it('donne l’explication de l’état', () => {
    expect(csv([4], ['marriage'])).toContain('Sans objet (aucune union connue)')
  })
  it('ajoute les périodes probables à la fin, si on les demande', () => {
    const search = searchPeriods(tree, gregorianToJdn(2026, 12, 22))
    const text = missingCsv([people[1]!, people[3]!], { fields: ['death', 'job'], statusesOf, sosaOf: () => undefined, periodsOf: (id) => search(id, statusesOf(id)) })
    expect(text.split('\r\n')).toEqual([
      '\uFEFFNom;Prénoms;Sosa;Décès;Décès : état;Métier;Métier : état;Décès : période probable',
      'Fictif;Anne;;;Manquant;;Manquant;entre 1825 et 1880', 'Gabarit;Rose;;;Manquant;;Manquant;', '',
    ])
  })
  it('protège les guillemets, les retours à la ligne et les formules', () => {
    const row = missingCsv([{ id: 5, given: '=1+1', surname: 'Dit "Le\nGrand"' }], { fields: [], statusesOf, sosaOf: () => undefined })
    expect(row.split('\r\n')[1]).toBe('"Dit ""Le\nGrand""";\'=1+1;')
  })
})

describe('countStates', () => {
  it('compte chaque état, colonne par colonne', () => {
    const counts = countStates([1, 2, 3, 4], statusesOf)
    expect(counts.death).toEqual({ missing: 3, vague: 1, complete: 0, ignored: 0, none: 0 })
    expect(counts.marriage).toEqual({ missing: 0, vague: 2, complete: 0, ignored: 0, none: 2 })
  })
})
