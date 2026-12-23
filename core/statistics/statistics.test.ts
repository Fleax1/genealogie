import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import {
  ageStatistics, binAges, communeOf, crossJobs, groupJobs, jobHandovers, lineage, OTHERS, readFacts, selectPeople, siblingsOf, summarize, UNKNOWN,
  type AgeMeasure, type StatisticsFilter,
} from './statistics.ts'

const one = (id: number, sex: string, more: Partial<CompactPerson> = {}): CompactPerson => ({ id, given: `P${id}`, surname: 'Fictif', sex, ...more })
const live = (id: number, sex: string, born?: string, died?: string, more: Partial<CompactPerson> = {}) =>
  one(id, sex, { ...(born && { birth: { date: born } }), ...(died && { death: { date: died } }), ...more })
const treeOf = (people: CompactPerson[], families: CompactFamily[] = [], places: string[] = []) => indexTree({ importedAt: 1, people, families, places })
const select = (people: CompactPerson[], families: CompactFamily[] = [], filter: Partial<StatisticsFilter> = {}, isKept?: (id: number) => boolean, places: string[] = []) =>
  selectPeople(readFacts(treeOf(people, families, places)), { place: '', ...filter }, isKept)

describe('sélection', () => {
  const people = [
    live(1, 'M', '1780'), live(2, 'F', 'ABT 1805', undefined, { death: { place: 0 } }), live(3, 'X'), live(4, 'F', 'AFT 1820'), live(5, 'F', '1900'),
    { ...live(6, 'F', '1990'), isHidden: true as const },
  ]
  const ids = (filter: Partial<StatisticsFilter>, isKept?: (id: number) => boolean) =>
    select(people, [], filter, isKept, ['Testigny, France']).people.map(({ id }) => id)

  it('ne compte jamais une personne masquée', () => {
    expect(ids({})).toEqual([1, 2, 3, 4, 5])
    expect(select(people).isKept(6)).toBe(false)
  })
  it('combine sexe, siècle, lieu et « Ancêtres directs »', () => {
    expect(ids({ sex: 'F' })).toEqual([2, 4, 5])
    expect(ids({ sex: 'U' })).toEqual([3])
    expect(ids({ century: 19 })).toEqual([2, 5])
    // Une borne basse n'est pas une date.
    expect(ids({ century: 'none' })).toEqual([3, 4])
    expect(ids({ place: 'testi' })).toEqual([2])
    expect(ids({ sex: 'F', century: 19 }, (id) => id === 5)).toEqual([5])
  })
})

describe('commune', () => {
  it.each([
    ['Testigny, 99000, Département-Test, France', 'Testigny'], ['(rue du Four 12) Testigny, France', 'Testigny'], ['99000, Testigny', 'Testigny'], ['99000', ''],
  ])('%s', (place, expected) => expect(communeOf(place)).toBe(expected))
})

describe('métiers', () => {
  const people = [
    live(1, 'M', '1790', '1850', { job: 'Journalier' }), live(2, 'F', '1795', undefined, { job: 'journalière', jobs: [{ text: 'journalière', date: '1820' }, { text: 'journalière', date: '1905' }] }),
    live(3, 'M', undefined, undefined, { job: 'maçon, maire' }), live(4, 'F', '1800', undefined, { job: 'Sans profession' }), live(5, 'F', '1800'),
    { ...live(6, 'F', '1990', undefined, { job: 'journalière' }), isHidden: true as const },
  ]

  it('compte chaque personne une fois par métier et garde les textes d’origine', () => {
    const selection = select(people)
    expect(groupJobs(selection)).toEqual([
      { key: 'journalier', label: 'Journalier', ids: [1, 2], texts: [{ text: 'journalière', count: 2 }, { text: 'Journalier', count: 1 }] },
      { key: 'macon', label: 'Maçon', ids: [3], texts: [{ text: 'maçon', count: 1 }] },
      { key: 'maire', label: 'Maire', ids: [3], texts: [{ text: 'maire', count: 1 }] },
    ])
    expect(selection.people.filter(({ isJobless }) => isJobless).map(({ id }) => id)).toEqual([4])
  })

  it('range par siècle : date du métier, sinon les 30 ans de la personne, sans dépasser son décès', () => {
    const century = (person: CompactPerson, families: CompactFamily[] = []) => select([person], families).people[0]!.jobs[0]!.century
    const job = { job: 'maçon' }
    expect(century(live(1, 'M', '1780', undefined, job))).toBe(19)
    expect(century(live(1, 'M', '1780', '1799', job))).toBe(18)
    expect(century(live(1, 'M', '1780', undefined, { ...job, jobs: [{ text: 'maçon', date: 'FROM 1799' }] }))).toBe(18)
    expect(century(live(1, 'M', undefined, '1910', job), [{ id: 9, partners: [1], children: [], marriage: { date: '1890' } }])).toBe(19)
    expect(century(live(1, 'M', undefined, '1910', job))).toBe(20)
    expect(century(live(1, 'M', 'AFT 1700', undefined, job))).toBeUndefined()
    expect(century(live(1, 'M', '1700', undefined, { ...job, jobs: [{ text: 'maçon', date: 'AFT 1650' }] }))).toBe(18)
  })

  it('croise les métiers et les siècles', () => {
    const selection = select(people)
    const { columns, rows } = crossJobs(selection, groupJobs(selection), 'century', 1, 5)
    expect(columns).toEqual([{ key: '19', ids: [1, 2] }, { key: '20', ids: [2] }, { key: UNKNOWN, ids: [3] }])
    // Deux métiers, une seule personne dans la case.
    expect(rows).toEqual([
      { key: 'journalier', cells: new Map([['19', [1, 2]], ['20', [2]]]) },
      { key: OTHERS, cells: new Map([[UNKNOWN, [3]]]) },
    ])
  })

  it('croise les métiers et les communes : lieu du métier, sinon du décès, sinon de naissance', () => {
    const worker = (id: number, more: Partial<CompactPerson>) => one(id, 'M', { job: 'maçon', ...more })
    const selection = select([
      worker(1, { jobs: [{ text: 'maçon', place: 0 }], death: { place: 2 } }), worker(2, { birth: { place: 2 }, death: { place: 1 } }), worker(3, { birth: { place: 2 } }), worker(4, {}),
    ], [], {}, undefined, ['Testigny, France', 'TESTIGNY', 'Villefictive'])
    const grid = (columns: number) => crossJobs(selection, groupJobs(selection), 'commune', 5, columns).columns
    expect(grid(5)).toEqual([{ key: 'testigny', ids: [1, 2] }, { key: 'villefictive', ids: [3] }, { key: UNKNOWN, ids: [4] }])
    expect(grid(1)).toEqual([{ key: 'testigny', ids: [1, 2] }, { key: OTHERS, ids: [3] }, { key: UNKNOWN, ids: [4] }])
    expect(selection.facts.communes.get('testigny')).toBe('Testigny')
  })

  describe('transmission', () => {
    const family = [
      one(1, 'M', { job: 'tisserand' }), one(2, 'F', { job: 'tisserande' }), one(3, 'M', { job: 'tisserand et maire' }), one(4, 'F', { job: 'fileuse' }), one(5, 'M'), one(6, 'M', { job: 'tisserand' }),
    ]
    const union: CompactFamily = { id: 10, partners: [1, 2], children: [3, 4, 5, 6], pedigrees: { 6: 'ADOPTED' } }

    it('ne compte que les enfants par le sang dont les deux métiers sont connus', () => {
      const { any, ...others } = jobHandovers(select(family, [union]))
      expect(any).toEqual({ known: [3, 4], same: [3] })
      expect(others).toEqual({
        'father-son': { known: [3], same: [3] }, 'father-daughter': { known: [4], same: [] },
        'mother-son': { known: [3], same: [3] }, 'mother-daughter': { known: [4], same: [] },
      })
    })
    it('laisse de côté un parent écarté par le filtre ou masqué', () => {
      expect(jobHandovers(select(family, [union], {}, (id) => id > 2)).any.known).toEqual([])
      const hidden = [{ ...family[0]!, isHidden: true as const }, ...family.slice(2)]
      expect(jobHandovers(select(hidden, [union])).any.known).toEqual([])
    })
    it('garde un parent d’un autre siècle ou d’un autre sexe', () => {
      expect(jobHandovers(select(family, [union], { sex: 'M' })).any).toEqual({ known: [3], same: [3] })
    })
  })

  it('remonte une lignée, et s’arrête à une adoption ou à une boucle', () => {
    const everyone = [1, 2, 3, 4].map((id) => one(id, id === 3 ? 'F' : 'M'))
    const [a, b]: CompactFamily[] = [{ id: 10, partners: [2, 3], children: [1] }, { id: 11, partners: [4], children: [2] }]
    expect(lineage(treeOf(everyone, [a!, b!]), 1, 'father')).toEqual([1, 2, 4])
    expect(lineage(treeOf(everyone, [a!, b!]), 1, 'mother')).toEqual([1, 3])
    expect(lineage(treeOf(everyone, [a!, { ...b!, pedigrees: { 2: 'ADOPTED' } }]), 1, 'father')).toEqual([1, 2])
    expect(lineage(treeOf(everyone, [a!, { ...b!, partners: [1] }]), 1, 'father')).toEqual([1, 2])
  })
})

describe('âges', () => {
  const ages = (measure: AgeMeasure, people: CompactPerson[], families: CompactFamily[] = [], includesVague = false, filter: Partial<StatisticsFilter> = {}) => {
    const { samples, vague, undated, odd } = ageStatistics(select(people, families, filter), measure, includesVague)
    return { years: samples.map(({ years }) => years), vague: vague.length, undated: undated.length, odd: odd.length }
  }
  const nothing = { years: [], vague: 0, undated: 0, odd: 0 }

  it('au décès : années révolues, la veille et le jour de l’anniversaire', () => {
    expect(ages('death', [live(1, 'M', '10 JUN 1800', '9 JUN 1850'), live(2, 'M', '10 JUN 1800', '10 JUN 1850')])).toEqual({ ...nothing, years: [49, 50] })
    expect(ages('death', [live(1, 'M', '10 JUN 1800')])).toEqual(nothing)
  })

  it('compare des calendriers différents', () => {
    expect(ages('death', [live(1, 'M', 'FRENCH_R 1 VEND 1', '22 SEP 1802')]).years).toEqual([10])
  })

  it('écarte et compte les dates imprécises, manquantes ou incohérentes', () => {
    const people = [
      live(1, 'M', '1800', '3 MAR 1850'), live(2, 'M', '3 MAR 1800', 'ABT 1850'), live(3, 'M', 'AFT 1800', '3 MAR 1850'), live(4, 'M', undefined, '1850'),
      live(5, 'M', '1800', undefined, { death: {} }), live(6, 'M', '3 MAR 1850', '3 MAR 1849'), live(7, 'M', '1700', '1850'), live(8, 'M', '1800', undefined, { death: { phrase: 'un soir' } }),
    ]
    expect(ages('death', people)).toEqual({ years: [], vague: 4, undated: 2, odd: 2 })
    // Une borne seule et une date en toutes lettres ne donnent jamais d'âge.
    expect(ages('death', people, [], true)).toEqual({ years: [49, 50], vague: 2, undated: 2, odd: 2 })
  })

  it('une période trop longue ne donne pas d’âge, et un âge estimé n’est jamais négatif', () => {
    expect(ages('death', [live(1, 'M', 'BET 1700 AND 1780', '1790')], [], true)).toEqual({ ...nothing, vague: 1 })
    expect(ages('death', [live(1, 'M', '3 DEC 1802', '1802')], [], true).years).toEqual([0])
  })

  it('accepte le baptême et l’inhumation', () => {
    expect(ages('death', [one(1, 'M', { birth: { tag: 'CHR', date: '3 MAR 1800' }, death: { tag: 'BURI', date: '4 MAR 1860' } })]).years).toEqual([60])
  })

  const parent = live(1, 'F', '1 JAN 1800')
  const wedding = (id: number, date?: string): CompactFamily => ({ id, partners: [1], children: [], marriage: { ...(date && { date }) } })

  it('au premier mariage, une fois par personne', () => {
    expect(ages('marriage', [parent], [wedding(10, '1 JAN 1830'), wedding(11, '1 JAN 1820')])).toEqual({ ...nothing, years: [20] })
    expect(ages('marriage', [parent], [{ id: 10, partners: [1], children: [] }])).toEqual(nothing)
    // Le mariage sans date a pu être le premier.
    expect(ages('marriage', [parent], [wedding(10, '1 JAN 1830'), wedding(11)])).toEqual({ ...nothing, vague: 1 })
    expect(ages('marriage', [parent], [wedding(10, '1 JAN 1830'), wedding(11)], true).years).toEqual([30])
    expect(ages('marriage', [parent], [wedding(10)])).toEqual({ ...nothing, undated: 1 })
  })

  it('à la première naissance, sans les enfants adoptés', () => {
    const children = [live(2, 'M', '5 MAY 1825'), live(3, 'F', '5 MAY 1822'), live(4, 'F', '5 MAY 1815')]
    const family: CompactFamily = { id: 10, partners: [1], children: [2, 3, 4], pedigrees: { 4: 'ADOPTED' } }
    expect(ages('first-birth', [parent, ...children], [family])).toEqual({ ...nothing, years: [22] })
    expect(ages('first-birth', [parent, children[0]!, live(3, 'F')], [family])).toEqual({ ...nothing, vague: 1 })
    expect(ages('first-birth', [parent, children[0]!, live(3, 'F', '1822')], [family])).toEqual({ ...nothing, vague: 1 })
    // L'aîné est sûr même si le cadet n'a que son année.
    expect(ages('first-birth', [parent, live(2, 'M', '1830'), children[1]!], [family]).years).toEqual([22])
    expect(ages('first-birth', [parent, children[2]!], [{ ...family, children: [4] }])).toEqual(nothing)
  })

  describe('écart entre conjoints', () => {
    const couple: CompactFamily = { id: 10, partners: [1, 2], children: [], marriage: { date: '1825' } }
    it('dit lequel est l’aîné et compte un couple une fois', () => {
      const people = [live(1, 'M', '1 JAN 1800'), live(2, 'F', '1 JAN 1797')]
      expect(ageStatistics(select(people, [couple]), 'gap').samples).toEqual([{ ids: [1, 2], years: 3, group: 'F', century: 19 }])
      expect(ageStatistics(select(people.toReversed(), [couple], { sex: 'M' }), 'gap').samples).toHaveLength(1)
    })
    it('laisse de côté un conjoint masqué ou écarté par le filtre', () => {
      const people = [live(1, 'M', '1 JAN 1800'), { ...one(2, 'F'), isHidden: true as const }]
      expect(ages('gap', people, [couple])).toEqual(nothing)
      expect(ageStatistics(select([people[0]!, live(2, 'F', '1 JAN 1797')], [couple], {}, (id) => id === 1), 'gap').samples).toEqual([])
    })
  })

  it('frères et sœurs des ancêtres, sans les adoptés ni les ancêtres eux-mêmes', () => {
    const everyone = [1, 2, 3, 4, 5, 6, 7].map((id) => one(id, id === 2 ? 'F' : 'M'))
    const families: CompactFamily[] = [{ id: 10, partners: [1, 2], children: [3, 4, 5], pedigrees: { 5: 'ADOPTED' } }, { id: 11, partners: [1], children: [6] }, { id: 12, partners: [3], children: [7] }]
    expect([...siblingsOf(treeOf(everyone, families), [1, 2, 3, 7])]).toEqual([4, 6])
    expect([...siblingsOf(treeOf(everyone, families), [5])]).toEqual([])
  })

  it('médiane, moyenne et effectif', () => {
    const of = (...years: number[]) => summarize(years.map((one) => ({ years: one })))
    expect(of()).toBeUndefined()
    expect(of(30, 10, 80)).toEqual({ count: 3, mean: 40, median: 30 })
    expect(of(10, 20)).toEqual({ count: 2, mean: 15, median: 15 })
  })

  it('tranches continues, les vides comprises', () => {
    const samples = [22, 24, 38].map((years) => ({ ids: [years], years, group: 'M' as const }))
    expect(binAges(samples, 5).map(({ from, to, samples: list }) => [from, to, list.length])).toEqual([[20, 24, 2], [25, 29, 0], [30, 34, 0], [35, 39, 1]])
    expect(binAges([], 5)).toEqual([])
  })
})
