import { describe, expect, it } from 'vitest'
import { indexTree, type CompactTree } from '../tree/compact.ts'
import type { Located } from './gazetteer.ts'
import { filterEvents, lifePath, mapEvents, spotsOf, yearsOf, type MapEvent } from './map-events.ts'

const PLACES = ['Rouen, Seine-Maritime', 'Rouen, 76, France', 'Dieppe', 'Afrique', 'Nullepart']
const compact: CompactTree = {
  importedAt: 1, places: PLACES,
  people: [
    { id: 1, given: 'Jean', surname: 'Fictif', birth: { tag: 'BAPM', date: '12 MAR 1802', place: 0 }, death: { date: 'AFT 1860', place: 2 },
      jobs: [{ text: 'marin', date: 'FROM 1825', place: 2 }, { text: 'journalier' }], signs: [{ tag: 'CENS', date: '1836', place: 1 }, { tag: 'BIRT', date: '1840', role: 'GODP', of: 3 }] },
    { id: 2, given: 'Rose', surname: 'Test', birth: { place: 3 }, death: { date: '1870', place: 4 } },
    { id: 3, given: 'Luc', surname: 'Fictif', birth: { date: '1830', place: 2 } },
    { id: 4, given: 'Personne vivante', surname: '', isHidden: true, birth: { date: '1990', place: 0 } },
  ],
  families: [{ id: 10, partners: [1, 2], children: [3], marriage: { date: '1828', place: 0 } }, { id: 11, partners: [3, 4], children: [], marriage: { date: '2015', place: 0 } }],
}
const tree = indexTree(compact)
const brief = (events: readonly MapEvent[]) => events.map(({ tag, ids, place }) => `${tag} ${ids.join('+')} @${place}`)

const town = (latitude: number, name: string): Located => ({ at: [latitude, 1], level: 'town', name })
const located: (Located | undefined)[] = [town(49.44, 'Rouen'), town(49.44, 'Rouen'), town(49.92, 'Dieppe'), { at: [5, 20], level: 'zone', name: 'Afrique' }, undefined]
const placeOf = (place: number) => located[place]

describe('événements de la carte', () => {
  it('réunit naissance, métier, recensement, mariage et décès situés, chacun une fois', () => {
    expect(brief(mapEvents(tree))).toEqual([
      'BAPM 1 @0', 'MARR 1+2 @0', 'OCCU 1 @2', 'CENS 1 @1', 'DEAT 1 @2', 'BIRT 2 @3', 'DEAT 2 @4', 'BIRT 3 @2', 'MARR 3 @0',
    ])
  })

  it('ne montre jamais une personne masquée ni une personne écartée par le filtre', () => {
    expect(mapEvents(tree).some(({ ids }) => ids.includes(4))).toBe(false)
    expect(brief(mapEvents(tree, (id) => id === 2 || id === 4))).toEqual(['BIRT 2 @3', 'MARR 2 @0', 'DEAT 2 @4'])
  })

  it('filtre par sorte et par période, et compte à part ce qui n’a pas de date utilisable', () => {
    const events = mapEvents(tree)
    const all = ['birth', 'marriage', 'death', 'job', 'other'] as const
    expect(yearsOf(events)).toEqual([1802, 2015])
    expect(yearsOf([])).toBeUndefined()
    expect(filterEvents(events, { kinds: all })).toEqual({ shown: events, undated: 0 })
    const { shown, undated } = filterEvents(events, { kinds: all, years: [1825, 1835] })
    expect(brief(shown)).toEqual(['MARR 1+2 @0', 'OCCU 1 @2', 'BIRT 3 @2'])
    // « Après 1860 » n'est pas 1860, et la naissance de Rose n'est pas datée.
    expect(undated).toBe(2)
    expect(brief(filterEvents(events, { kinds: ['death'], years: [1860, 1860] }).shown)).toEqual([])
    expect(brief(filterEvents(events, { kinds: ['job'] }).shown)).toEqual(['OCCU 1 @2'])
  })

  it('garde une date approximative dans toutes les années possibles', () => {
    const [event] = mapEvents(indexTree({ importedAt: 1, places: ['X'], families: [], people: [{ id: 1, given: 'A', surname: 'B', birth: { date: 'ABT 1820', place: 0 } }] }))
    const isIn = (year: number) => filterEvents([event!], { kinds: ['birth'], years: [year, year] }).shown.length === 1
    expect([1810, 1816, 1820, 1824, 1830].map(isIn)).toEqual([false, true, true, true, false])
  })

  it('réunit les écritures d’un même endroit, et met de côté les lieux non placés', () => {
    const { spots, unplaced } = spotsOf(mapEvents(tree), placeOf)
    expect(spots.map(({ name, places, events, isApproximate }) => [name, places, events.length, isApproximate])).toEqual([
      ['Rouen', [0, 1], 4, false], ['Dieppe', [2], 3, false], ['Afrique', [3], 1, true],
    ])
    expect(brief(unplaced)).toEqual(['DEAT 2 @4'])
  })
})

describe('parcours d’une personne', () => {
  it('suit ses événements et la naissance de ses enfants, dans l’ordre', () => {
    const steps = lifePath(tree, 1)
    expect(brief(steps)).toEqual(['BAPM 1 @0', 'OCCU 1 @2', 'MARR 1+2 @0', 'BIRT 3 @2', 'CENS 1 @1', 'DEAT 1 @2'])
    expect(steps.map(({ childId }) => childId)).toEqual([undefined, undefined, undefined, 3, undefined, undefined])
  })
  it('ouvre par la naissance et ferme par le décès, même sans date', () => {
    expect(brief(lifePath(tree, 2))).toEqual(['BIRT 2 @3', 'MARR 1+2 @0', 'BIRT 3 @2', 'DEAT 2 @4'])
    expect(lifePath(tree, 4)).toEqual([])
    expect(lifePath(tree, 99)).toEqual([])
  })
})
