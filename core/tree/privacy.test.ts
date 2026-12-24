import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson, type CompactTree } from './compact.ts'
import { HIDDEN_NAME } from '../text/names.ts'
import { hideLiving, livingPeople } from './privacy.ts'

const today = gregorianToJdn(2026, 12, 22)
const one = (id: number, more: Partial<CompactPerson> = {}): CompactPerson => ({ id, given: `Prénom${id}`, surname: 'Fictif', ...more })
const born = (id: number, date: string, more: Partial<CompactPerson> = {}) => one(id, { birth: { date }, ...more })
const tree = (people: CompactPerson[], families: CompactFamily[] = [], places: string[] = []): CompactTree => ({ importedAt: 1, people, families, places })
const living = (...args: Parameters<typeof tree>) => [...livingPeople(indexTree(tree(...args)), today)]

describe('personnes présumées vivantes', () => {
  it.each([
    ['née hier', '21 DEC 2026', true],
    ['99 ans', '23 DEC 1926', true],
    ['101 ans', '1925', false],
    ['née dans l’année des 100 ans', '1926', true],
    ['née avant une date récente', 'BEF 1950', true],
    ['née avant 1900', 'BEF 1900', false],
    ['née après 1850, borne basse seulement', 'AFT 1850', true],
    ['période à cheval', 'BET 1910 AND 1940', true],
    ['date illisible', 'vers la guerre', true],
  ])('%s', (_, date, expected) => expect(living([born(1, date)])).toEqual(expected ? [1] : []))

  it('un décès connu suffit, même sans date', () => {
    expect(living([born(1, '1980', { death: {} }), one(2, { death: { date: 'AFT 2000' } })])).toEqual([])
  })

  it('sans aucune date, la personne est présumée vivante', () => expect(living([one(1)])).toEqual([1]))

  it('un mariage de plus de 100 ans prouve l’ancienneté, un mariage récent non', () => {
    const couple = (date: string) => living([one(1), one(2)], [{ id: 10, partners: [1, 2], children: [], marriage: { date } }])
    expect(couple('1890')).toEqual([])
    expect(couple('1990')).toEqual([1, 2])
    expect(couple('AFT 1890')).toEqual([1, 2])
  })

  it('un descendant ancien date ses ascendants sans date, sur plusieurs générations', () => {
    const people = [one(1), one(2), born(3, '1850')]
    const families = [{ id: 10, partners: [1], children: [2] }, { id: 11, partners: [2], children: [3] }]
    expect(living(people, families)).toEqual([])
  })

  it('un ascendant ancien ne dit rien de ses descendants sans date', () => {
    expect(living([born(1, '1900'), one(2)], [{ id: 10, partners: [1], children: [2] }])).toEqual([2])
  })

  it('un lien d’adoption ne prouve rien', () => {
    const adopted: CompactFamily = { id: 10, partners: [1], children: [2], pedigrees: { 2: 'ADOPTED' } }
    expect(living([one(1), born(2, '1900')], [adopted])).toEqual([1])
  })

  it('la naissance récente de la fiche l’emporte sur des proches incohérents', () => {
    expect(living([born(1, '1990'), born(2, '1850')], [{ id: 10, partners: [1], children: [2] }])).toEqual([1])
  })

  it('une boucle dans les filiations ne bloque pas', () => {
    expect(living([one(1), one(2)], [{ id: 10, partners: [1], children: [2] }, { id: 11, partners: [2], children: [1] }])).toEqual([1, 2])
  })
})

describe('arbre masqué', () => {
  // 1 et 2, anciens, sont les parents de 3, vivant ; 3 et 4, vivants, ont 5. 6 est ancien et sans lien.
  const people = [
    born(1, '1900', { sex: 'M', birth: { date: '1900', place: 0 }, job: 'fermier' }),
    born(2, '1905', { sex: 'F', death: { date: '1990', place: 1 } }),
    born(3, '1950', { sex: 'M', life: '1950', birth: { date: '1950', place: 2 }, job: 'secret', otherNames: ['Surnom'], isNeverMarried: true }),
    born(4, '1955', { sex: 'F' }),
    born(5, '1980', { sex: 'F' }),
  ]
  const families: CompactFamily[] = [
    { id: 10, partners: [1, 2], children: [3], pedigrees: { 3: 'BIRTH' }, married: '1925', marriage: { date: '1925', place: 1 } },
    { id: 11, partners: [3, 4], children: [5], married: '1978', marriage: { date: '1978', place: 3 } },
    { id: 12, partners: [4], children: [5], pedigrees: { 5: 'ADOPTED' } },
  ]
  const whole: CompactTree = { ...tree(people, families, ['Vieuxbourg', 'Testigny', 'Lieu secret', 'Mairie secrète']), marks: { 1: ['job'], 3: ['death'] } }
  const hidden = hideLiving(whole, new Set([3, 4, 5]))

  it('ne laisse d’une personne vivante que sa place dans l’arbre', () => {
    expect(hidden.people.slice(2)).toEqual([
      { id: 3, given: HIDDEN_NAME, surname: '', sex: 'M', isHidden: true },
      { id: 4, given: HIDDEN_NAME, surname: '', sex: 'F', isHidden: true },
      { id: 5, given: HIDDEN_NAME, surname: '', isHidden: true },
    ])
  })

  it('garde les filiations, sans le mariage d’une personne vivante ni une adoption', () => {
    expect(hidden.families).toEqual([
      { id: 10, partners: [1, 2], children: [3], married: '1925', marriage: { date: '1925', place: 1 } },
      { id: 11, partners: [3, 4], children: [5] },
      { id: 12, partners: [4], children: [] },
    ])
  })

  it('ne dit pas qui adopte si l’un d’eux est masqué', () => {
    const adopting = (childId: number, adopters: number[]): CompactFamily => ({ id: 13, partners: [1, 2], children: [childId], pedigrees: { [childId]: 'ADOPTED' }, adopters: { [childId]: adopters } })
    const shown = (family: CompactFamily, masked: number[]) => hideLiving(tree(people, [family], []), new Set(masked)).families[0]
    expect(shown(adopting(5, [1]), [3])).toHaveProperty('adopters', { 5: [1] })
    expect(shown(adopting(5, [1]), [1])).not.toHaveProperty('adopters')
    expect(shown(adopting(5, [1]), [5])).not.toHaveProperty('adopters')
  })

  it('retire les lieux et les marques qui ne servent qu’aux personnes masquées', () => {
    expect(hidden.places).toEqual(['Vieuxbourg', 'Testigny'])
    expect(hidden.marks).toEqual({ 1: ['job'] })
    expect(JSON.stringify(hidden)).not.toMatch(/secr|1950|1955|1978|1980|Prénom[345]|Surnom/)
  })

  it('laisse les défunts intacts', () => expect(hidden.people.slice(0, 2)).toEqual(people.slice(0, 2)))

  it('retire un métier ou une date en toutes lettres qui nomme quelqu’un', () => {
    const talking = tree([one(1, { job: 'nourrice de Léa', death: { phrase: 'après Léa' } })])
    expect(hideLiving(talking, new Set(), (text) => text.includes('Léa')).people).toEqual([one(1, { death: {} })])
  })

  it('ne garde des métiers que ceux qui ne nomment personne, avec leurs seuls lieux', () => {
    const jobs = [{ text: 'employé de Léa', date: '1920', place: 1 }, { text: 'maçon', date: '1930', place: 2 }]
    const working = tree([one(1, { job: jobs[0]!.text, jobs }), one(2, { job: 'nourrice', jobs: [{ text: 'nourrice', place: 0 }] })], [], ['Lieu secret', 'Chez Léa', 'Testigny'])
    const result = hideLiving(working, new Set([2]), (text) => text.includes('Léa'))
    expect(result.people[0]).toEqual(one(1, { job: 'maçon', jobs: [{ text: 'maçon', date: '1930', place: 0 }] }))
    expect(result.places).toEqual(['Testigny'])
    expect(JSON.stringify(result)).not.toMatch(/nourrice|secret|Léa/)
  })

  it('ne dit pas qu’un défunt était témoin d’une personne masquée, ni quand', () => {
    const own = { tag: 'RESI', date: '1931' }
    const signs = [own, { tag: 'MARR', date: '1978', role: 'WITN', of: 11 }, { tag: 'BIRT', date: '1950', role: 'GODP', of: 3 }, { tag: 'MARR', date: '1925', role: 'WITN', of: 10 }]
    const seen = hideLiving({ ...whole, people: [...people, born(6, '1890', { signs }), born(7, '1890', { signs: signs.slice(1, 3) })] }, new Set([3, 4, 5]))
    expect(seen.people.slice(-2)).toEqual([born(6, '1890', { signs: [own, signs[3]!] }), born(7, '1890')])
  })

  it('ne change rien à l’arbre reçu', () => {
    expect(whole.people[2]!.given).toBe('Prénom3')
    expect(whole.places).toHaveLength(4)
  })
})

describe('décès cité dans un acte', () => {
  const deathSigns = [{ tag: 'MARR', date: '1990', role: 'FATH', of: 2 }]
  it('suffit pour ne plus être présumé vivant', () => expect(living([born(1, '1950', { deathSigns })])).toEqual([]))
  it('ne montre pas l’acte d’une personne masquée', () => {
    const shown = hideLiving(tree([born(1, '1950', { deathSigns }), born(2, '1970')]), new Set([2]), () => false)
    expect(shown.people[0]).toEqual(born(1, '1950'))
  })
})
