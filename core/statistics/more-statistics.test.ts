import { describe, expect, it } from 'vitest'
import { ancestorsOf } from '../tree/ancestors.ts'
import { seasonOf } from './calendar-statistics.ts'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import { completenessByGeneration, provenFacts } from '../research/completeness.ts'
import { birthIntervals, childrenStatistics, couplesOf, fateOf, unionStatistics } from './family-statistics.ts'
import { assess } from '../research/missing.ts'
import { crossFirstNames, firstNameOf, groupFirstNames, groupSurnames, namesakes } from './name-statistics.ts'
import { birthplaces, coupleDistances, distanceBetween, isCountry, parentDistances } from './place-statistics.ts'
import { readFacts, selectPeople, type StatisticsFilter } from './statistics.ts'

const TODAY = gregorianToJdn(2026, 6, 1)
const live = (id: number, sex: string, born?: string, died?: string, more: Partial<CompactPerson> = {}): CompactPerson =>
  ({ id, given: `P${id}`, surname: 'Fictif', sex, ...(born && { birth: { date: born } }), ...(died && { death: { date: died } }), ...more })
const born = (id: number, place: number, sex = 'M'): CompactPerson => live(id, sex, undefined, undefined, { birth: { place } })
const named = (id: number, sex: string, given: string, surname = 'Fictif', more: Partial<CompactPerson> = {}) => live(id, sex, undefined, undefined, { given, surname, ...more })
const family = (id: number, partners: number[], children: number[] = [], married?: string, more: Partial<CompactFamily> = {}): CompactFamily =>
  ({ id, partners, children, ...(married && { marriage: { date: married } }), ...more })
const hidden = (id: number, sex = 'M') => live(id, sex, undefined, undefined, { isHidden: true })
const select = (people: CompactPerson[], families: CompactFamily[] = [], places: string[] = [], filter: Partial<StatisticsFilter> = {}, isKept?: (id: number) => boolean) =>
  selectPeople(readFacts(indexTree({ importedAt: 1, people, families, places })), { place: '', ...filter }, isKept)

describe('familles', () => {
  const parents = [live(1, 'M'), live(2, 'F')]

  it('compte chaque couple une fois, sans les adoptions, et met à part ceux sans enfant connu', () => {
    const selection = select([...parents, live(3, 'M', '1820'), live(4, 'F'), live(5, 'F'), live(6, 'M')], [
      family(10, [1, 2], [3, 4, 5], undefined, { pedigrees: { 5: 'ADOPTED' } }), family(11, [6, 4]), family(12, [6]),
    ])
    const { parents: withChildren, childless } = childrenStatistics(couplesOf(selection))
    expect(withChildren.map(({ ids, children, century }) => ({ ids, children, century }))).toEqual([{ ids: [1, 2], children: [3, 4], century: 19 }])
    expect(childless.map(({ ids }) => ids)).toEqual([[6, 4]])
  })

  it('ne dit rien d’une famille dont un enfant est masqué, ni d’un conjoint écarté', () => {
    const selection = select([...parents, live(3, 'M', '1 JAN 1960'), live(4, 'M', '1 JAN 1963'), hidden(5)], [family(10, [1, 2], [3, 4, 5])], [], {}, (id) => id !== 2)
    const [couple] = couplesOf(selection)
    expect(couple).toMatchObject({ ids: [1], children: [3, 4], hasHiddenChild: true })
    expect(childrenStatistics([couple!])).toEqual({ parents: [], childless: [] })
    expect(birthIntervals(selection.facts, [couple!])).toEqual({ samples: [], vague: [], odd: [] })
  })

  describe('intervalle entre naissances', () => {
    const intervals = (...dates: (string | undefined)[]) => {
      const children = dates.map((date, rank) => live(rank + 3, 'M', date))
      const selection = select([...parents, ...children], [family(10, [1, 2], children.map(({ id }) => id))])
      const { samples, vague, odd } = birthIntervals(selection.facts, couplesOf(selection))
      return { months: samples.map(({ months }) => months), vague: vague.length, odd: odd.length }
    }
    it('en mois révolus, dans l’ordre des naissances et non du fichier', () => {
      expect(intervals('10 MAR 1804', '10 JAN 1800', '9 JAN 1802')).toEqual({ months: [23, 26], vague: 0, odd: 0 })
    })
    it('des jumeaux comptent pour une naissance', () => {
      expect(intervals('10 JAN 1800', '11 JAN 1800', '10 JAN 1802').months).toEqual([23])
    })
    it('écarte un intervalle qu’un enfant mal daté peut couper, et garde les autres', () => {
      expect(intervals('10 JAN 1800', '10 JAN 1802', '10 JAN 1804', '1801')).toEqual({ months: [24], vague: 1, odd: 0 })
      expect(intervals('10 JAN 1800', '10 JAN 1802', undefined)).toEqual({ months: [], vague: 1, odd: 0 })
      expect(intervals('10 JAN 1800', '1802')).toEqual({ months: [], vague: 1, odd: 0 })
    })
    it('signale deux naissances trop proches', () => {
      expect(intervals('10 JAN 1800', '10 APR 1800')).toEqual({ months: [], vague: 0, odd: 1 })
    })
  })

  it('dit à quel âge un enfant est mort, seulement si c’est sûr', () => {
    const fate = (person: CompactPerson, families: CompactFamily[] = []) => fateOf(select([person, live(9, 'F')], families).facts, 1, TODAY)
    expect(fate(live(1, 'M', '3 MAR 1800', '2 MAR 1801'))).toBe('infant')
    expect(fate(live(1, 'M', '3 MAR 1800', '3 MAR 1801'))).toBe('child')
    expect(fate(live(1, 'M', '1800', '1810'))).toBe('youth')
    expect(fate(live(1, 'M', '3 MAR 1800', '3 MAR 1815'))).toBe('adult')
    expect(fate(live(1, 'M', '3 MAR 1800', '3 MAR 1800'))).toBe('infant')
    // 1800 et 1801 : de 0 à 1 an.
    expect(fate(live(1, 'M', '1800', '1801'))).toBeUndefined()
    expect(fate(live(1, 'M', '1800', '1801'), [family(10, [1, 9])])).toBe('adult')
    expect(fate(live(1, 'M', '1800'))).toBeUndefined()
    expect(fate(live(1, 'M', '1800', '1790'))).toBeUndefined()
    // Sans décès connu : présumé vivant.
    expect(fate(live(1, 'M', '1980'))).toBe('adult')
    expect(fate(live(1, 'M', '2015'))).toBeUndefined()
  })

  describe('veuvages et remariages', () => {
    const unions = (people: CompactPerson[], families: CompactFamily[], isKept?: (id: number) => boolean) => unionStatistics(select(people, families, [], {}, isKept))
    it('reconnaît qui survit, et le délai avant un nouveau mariage', () => {
      const people = [live(1, 'M', undefined, '1 JAN 1860'), live(2, 'F', undefined, '1 JAN 1830'), live(3, 'F', undefined, '1 JAN 1870')]
      expect(unions(people, [family(10, [1, 2], [], '1 JAN 1820'), family(11, [1, 3], [], '1 JUN 1832')])).toEqual({
        widowed: [{ id: 1, sex: 'M', remarried: 'yes', delay: 2 }, { id: 3, sex: 'F', remarried: 'no' }], several: [{ id: 1, count: 2 }],
      })
    })
    it('une union sans date ne prouve pas un remariage, une année suffit à prouver un veuvage', () => {
      const people = [live(1, 'M', undefined, '1860'), live(2, 'F', undefined, '1830'), live(3, 'F')]
      expect(unions(people, [family(10, [1, 2]), family(11, [1, 3])]).widowed).toEqual([{ id: 1, sex: 'M', remarried: 'unsure' }])
      expect(unions([live(1, 'M', undefined, '1830'), people[1]!], [family(10, [1, 2])]).widowed).toEqual([])
    })
    it('ignore un conjoint masqué, écarté ou une union sans mariage', () => {
      const people = [live(1, 'M', undefined, '1860'), live(2, 'F', undefined, '1830')]
      expect(unions(people, [family(10, [1, 2])], (id) => id === 1).widowed).toEqual([])
      expect(unions(people, [family(10, [1, 2], [], undefined, { isUnmarried: true })]).widowed).toEqual([])
      expect(unions([people[0]!, hidden(2, 'F')], [family(10, [1, 2])]).widowed).toEqual([])
    })
  })
})

describe('lieux', () => {
  it.each([
    ['Testigny, Eure, Normandie, France', 'TESTIGNY, 27000, Eure', 'commune'], ['Testigny, Eure, France', 'Villefictive, Eure, France', 'region'],
    ['Testigny, Eure, Normandie, France', 'Villefictive, Orne, Normandie, France', 'region'], ['Testigny, Eure, France', 'Villefictive, Orne, France', 'far'],
    ['Testigny, Eure', 'Villefictive, Orne', 'far'], ['Testigny, Eure, France', 'Villefictive, Hainaut, Belgique', 'abroad'], ['Testigny, France', 'Italie', 'abroad'],
    ['Testigny, La Réunion, France', 'Villefictive, La Réunion, France', 'region'], ['Testigny, La Réunion', 'Villefictive, Eure, France', 'far'], ['Testigny', 'Villefictive', undefined], ['Testigny, France', 'Villefictive, France', undefined], ['France', 'France', undefined],
  ])('%s et %s : %s', (one, other, expected) => {
    expect(distanceBetween(one, other)).toBe(expected)
    expect(distanceBetween(other, one)).toBe(expected)
  })
  it('reconnaît les pays dans plusieurs langues', () => {
    expect(['France', 'ITALIA', 'États-Unis', 'Angleterre', 'Deutschland'].every(isCountry)).toBe(true)
    expect(['Eure', 'Testigny', ''].some(isCountry)).toBe(false)
  })

  const places = ['Testigny, Eure, France', '(rue du Four) Testigny, Eure, France', 'Villefictive, Eure, France', 'Italie', 'Bourg-Modèle, Orne, France']
  it('compte les naissances par commune, sans les pays seuls', () => {
    expect(birthplaces(select([born(1, 0), born(2, 1), born(3, 2), born(4, 3), live(5, 'M')], [], places)).map(({ label, ids }) => [label, ids])).toEqual([['Testigny', [1, 2]], ['Villefictive', [3]]])
  })
  it('compare les naissances des conjoints', () => {
    const people = [born(1, 0), born(2, 1, 'F'), born(3, 4, 'F'), live(4, 'F')]
    const families = [family(10, [1, 2], [], '1820'), family(11, [1, 3]), family(12, [1, 4])]
    expect(coupleDistances(select(people, families, places))).toEqual([{ ids: [1, 2], distance: 'commune', period: 19 }, { ids: [1, 3], distance: 'far', period: undefined }])
    expect(coupleDistances(select(people, families, places, {}, (id) => id !== 2 && id !== 3))).toEqual([])
  })
  it('compare une naissance à celle du parent le plus proche, par génération', () => {
    const people = [born(1, 0), born(2, 4), born(3, 2, 'F'), born(4, 0), born(5, 0)]
    const families = [family(10, [2, 3], [1, 5], undefined, { pedigrees: { 5: 'ADOPTED' } }), family(11, [4], [2])]
    const selection = select(people, families, places)
    expect(parentDistances(selection, ancestorsOf(selection.facts.tree, 1))).toEqual([{ ids: [1], distance: 'region', period: 1 }, { ids: [2], distance: 'far', period: 2 }])
    expect(parentDistances(selection, undefined)[0]!.period).toBeUndefined()
  })
})

describe('noms', () => {
  it('lit le premier prénom', () => {
    expect(['Jean-Baptiste Louis', ' Anne, Marie', '?', 'Inconnu', ''].map(firstNameOf)).toEqual(['Jean-Baptiste', 'Anne', '', '', ''])
  })
  it('regroupe accents et majuscules, pas les orthographes', () => {
    const selection = select([named(1, 'M', 'Zoé', 'TÉMOIN'), named(2, 'F', 'ZOE Anne', 'Témoin'), named(3, 'F', 'Zoé', 'Témoin'), named(4, 'F', '', 'Tesmoin'), named(5, 'F', '', ''), { ...hidden(6), surname: 'Témoin' }])
    expect(groupSurnames(selection).map(({ label, ids }) => [label, ids])).toEqual([['Témoin', [1, 2, 3]], ['Tesmoin', [4]]])
    expect(groupFirstNames(selection)).toEqual([{ key: 'zoe', label: 'Zoé', ids: [1, 2, 3], texts: [{ text: 'Zoé', count: 2 }, { text: 'ZOE', count: 1 }] }])
  })
  it('croise les prénoms et les siècles', () => {
    const selection = select([named(1, 'M', 'Jean', '', { birth: { date: '1790' } }), named(2, 'M', 'Jean', '', { birth: { date: '1810' } }), named(3, 'F', 'Anne')])
    expect(crossFirstNames(selection, groupFirstNames(selection), 1)).toEqual({
      columns: [{ key: '18', ids: [1] }, { key: '19', ids: [2] }, { key: '?', ids: [3] }],
      rows: [{ key: 'jean', cells: new Map([['18', [1]], ['19', [2]]]) }, { key: '*', cells: new Map([['?', [3]]]) }],
    })
  })
  it('suit un prénom du père ou d’un grand-père, par le sang', () => {
    const people = [named(1, 'M', 'Jean Louis'), named(2, 'M', 'Paul'), named(3, 'F', 'Anne'), named(4, 'M', 'Jean'), named(5, 'M', 'JEAN'), named(6, 'F', 'Rose')]
    const families = [family(10, [1], [2]), family(11, [2, 3], [4, 5, 6], undefined, { pedigrees: { 5: 'ADOPTED' } })]
    expect(namesakes(select(people, families))).toEqual({
      father: { known: [2, 4], same: [] }, mother: { known: [6], same: [] }, grandfather: { known: [4], same: [4] }, grandmother: { known: [], same: [] },
    })
    expect(namesakes(select(people, families, [], {}, (id) => id !== 1)).grandfather.known).toEqual([])
  })
})

describe('calendrier', () => {
  it('range par mois, si le mois est sûr', () => {
    const people = [live(1, 'M', '3 MAR 1800'), live(2, 'F', 'MAR 1802'), live(3, 'M', '1803'), live(4, 'M', 'FRENCH_R 1 VEND 1'), live(5, 'M', 'FRENCH_R VEND 1'), live(6, 'M'), live(7, 'M', 'AFT 3 MAR 1800')]
    const { months, vague } = seasonOf(select(people), 'birth')
    expect(months.map((list) => list.flat())).toEqual([[], [], [1, 2], [], [], [], [], [], [4], [], [], []])
    expect(vague.flat()).toEqual([3, 5, 7])
  })
  it('compte un mariage une fois', () => {
    const { months } = seasonOf(select([live(1, 'M'), live(2, 'F')], [family(10, [1, 2], [], '9 FEB 1820')]), 'marriage')
    expect(months[1]).toEqual([[1, 2]])
  })
})

describe('avancement des recherches', () => {
  const people = [live(1, 'M', '3 MAR 1850', '1 JAN 1910'), live(2, 'M', '1820'), live(3, 'F'), live(4, 'F', '5 MAY 1852', undefined, { birth: { date: '5 MAY 1852', hasProof: true } })]
  const families = [family(10, [2, 3], [1, 4], '3 MAR 1845')]
  const selection = select(people, families)
  const { tree } = selection.facts
  const ancestors = ancestorsOf(tree, 1)
  const statusesOf = assess(tree, TODAY)

  it('compte les ancêtres trouvés et les informations complètes par génération', () => {
    const rows = completenessByGeneration(selection, ancestors, statusesOf)
    expect(rows.map(({ generation, ids, places }) => ({ generation, ids, places }))).toEqual([
      { generation: 1, ids: [1], places: { found: 1, expected: 1 } }, { generation: 2, ids: [2, 3], places: { found: 2, expected: 2 } }, { generation: undefined, ids: [4], places: undefined },
    ])
    expect(rows[1]!.fields.birth).toEqual({ missing: [3], vague: [2], complete: [] })
    // Aucune union connue : le mariage est sans objet.
    expect(rows[0]!.fields.marriage).toEqual({ missing: [], vague: [], complete: [] })
  })
  it('ne compte pas une information ignorée', () => {
    const rows = completenessByGeneration(selection, ancestors, assess({ ...tree, marks: { 3: ['birth'] } }, TODAY))
    expect(rows[1]!.fields.birth).toEqual({ missing: [], vague: [2], complete: [] })
  })
  it('suit le côté choisi, et se passe d’une racine', () => {
    expect(completenessByGeneration(select(people, families, [], {}, (id) => id < 3), ancestors, statusesOf, 'paternal')[1]!.places).toEqual({ found: 1, expected: 1 })
    expect(completenessByGeneration(selection, undefined, statusesOf).map(({ ids }) => ids)).toEqual([[1, 2, 3, 4]])
  })
  it('compte les faits appuyés d’une source', () => {
    expect(provenFacts(selection)).toEqual({ birth: { known: [[1], [2], [4]], same: [[4]] }, death: { known: [[1]], same: [] }, marriage: { known: [[2, 3]], same: [] } })
  })
})
