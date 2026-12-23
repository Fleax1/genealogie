import { describe, expect, it } from 'vitest'
import { ancestorsOf, type AncestorFilter } from '../tree/ancestors.ts'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import type { Located } from './gazetteer.ts'
import { ancestorMoves, curveBetween, flowsOf, homeOf, summarizeMoves } from './map-moves.ts'
import { coupleTrips, parentTrips } from '../statistics/place-statistics.ts'
import { readFacts, selectPeople } from '../statistics/statistics.ts'

/** Un degré de latitude fait 111 km. */
const town = (latitude: number): Located => ({ at: [latitude, 0], level: 'town', name: `Ville ${latitude}` })
const located: (Located | undefined)[] = [town(45), town(46), town(48), { at: [5, 20], level: 'zone', name: 'Afrique' }, undefined]
const placeOf = (place: number) => located[place]

/** Chaque personne porte son numéro Sosa. La valeur est son lieu de naissance. */
function family(birthplaces: Record<number, number | undefined>, change: Record<number, Partial<CompactPerson>> = {}, families?: CompactFamily[]) {
  const ids = Object.keys(birthplaces).map(Number)
  const people = ids.map((id): CompactPerson => ({ id, given: `P${id}`, surname: 'Fictif', sex: id % 2 ? 'F' : 'M', ...(birthplaces[id] !== undefined && { birth: { place: birthplaces[id] } }), ...change[id] }))
  const own = ids.filter((id) => ids.includes(2 * id) || ids.includes(2 * id + 1))
    .map((id): CompactFamily => ({ id: 100 + id, partners: [2 * id, 2 * id + 1].filter((one) => ids.includes(one)), children: [id] }))
  return indexTree({ importedAt: 1, people, families: families ?? own, places: located.map((_, rank) => `L${rank}`) })
}
const journey = (tree: ReturnType<typeof family>, filter?: AncestorFilter) => ancestorMoves(tree, ancestorsOf(tree, 1), placeOf, filter)
const brief = ({ moves }: ReturnType<typeof journey>) => moves.map(({ from, to, generation, branch, skipped, km }) =>
  `${generation} ${from.id}→${to.id} ${branch}${skipped ? ` saute ${skipped}` : ''} ${km === undefined ? '?' : Math.round(km)}`)

describe('déplacements de l’ascendance', () => {
  it('relie chaque ancêtre à son enfant, avec sa génération, sa branche et sa distance', () => {
    expect(brief(journey(family({ 1: 0, 2: 1, 3: 0, 4: 2, 5: 1, 6: 3 })))).toEqual([
      '2 2→1 father-father 111', '2 3→1 mother-father 0', '3 4→2 father-father 222', '3 5→2 father-mother 0', '3 6→3 mother-father ?',
    ])
  })

  it('enjambe un ancêtre dont le lieu est inconnu', () => {
    const { moves, lost, homes } = journey(family({ 1: 0, 2: undefined, 4: 2, 8: 4, 16: 1 }))
    expect(brief({ moves, lost, homes })).toEqual(['3 4→1 father-father saute 1 334', '5 16→4 father-father saute 1 222'])
    expect(lost).toEqual([2, 8])
    expect([...homes].map(([generation, list]) => [generation, list.map(({ id }) => id)])).toEqual([[1, [1]], [3, [4]], [5, [16]]])
  })

  it('prend un mariage, puis un décès, quand la naissance n’est pas située', () => {
    const tree = family({ 1: 0, 2: undefined, 3: undefined }, { 3: { death: { place: 2 } }, 2: { death: { place: 2 } } })
    const wed = { ...tree, unions: new Map([[2, [{ id: 101, partners: [2, 3], children: [1], marriage: { place: 1 } }]]]) }
    expect(homeOf(wed, 2, placeOf)).toMatchObject({ place: 1, via: 'marriage' })
    expect(homeOf(wed, 3, placeOf)).toMatchObject({ place: 2, via: 'death' })
    expect(homeOf(wed, 1, placeOf)).toMatchObject({ place: 0, via: 'birth' })
  })

  it('suit le filtre « Ancêtres directs » et laisse les personnes masquées dehors', () => {
    const tree = family({ 1: 0, 2: 1, 3: 2, 4: 2, 6: 1 })
    expect(brief(journey(tree, { side: 'maternal' }))).toEqual(['2 3→1 mother-father 334', '3 6→3 mother-father 222'])
    expect(brief(journey(tree, { to: 2 }))).toEqual(['2 2→1 father-father 111', '2 3→1 mother-father 334'])
    const hidden = family({ 1: 0, 2: 1, 4: 2 }, { 2: { isHidden: true } })
    expect(brief(journey(hidden))).toEqual(['3 4→1 father-father saute 1 334'])
  })

  it('compte une fois par branche un ancêtre commun à deux lignées', () => {
    // 4 est le père des deux parents de la racine.
    const tree = family({ 1: 0, 2: 1, 3: 1, 4: 2 }, {}, [{ id: 100, partners: [2, 3], children: [1] }, { id: 101, partners: [4], children: [2, 3] }])
    const { moves } = journey(tree)
    expect(moves.filter(({ from }) => from.id === 4).map(({ branch }) => branch)).toEqual(['father-father', 'mother-father'])
    expect(summarizeMoves(moves)).toMatchObject({ people: 3 })
  })

  it('résume : restés sur place, distance du milieu, plus long trajet', () => {
    const summary = summarizeMoves(journey(family({ 1: 0, 2: 1, 3: 0, 4: 2, 6: 3 })).moves)
    expect(summary).toMatchObject({ people: 4, measured: 3, settled: 1, longest: { from: { id: 4 } } })
    expect(Math.round(summary.median!)).toBe(111)
    expect(summarizeMoves([])).toEqual({ people: 0, measured: 0, settled: 0, median: undefined, longest: undefined })
  })
})

describe('traits de la carte', () => {
  it('réunit les ancêtres qui suivent le même trajet, et ne trace rien sur place', () => {
    const flows = flowsOf(journey(family({ 1: 0, 2: 0, 4: 1, 5: 1, 8: 2, 9: 2, 3: 3 })).moves)
    expect(flows.map(({ generation, branch, moves, isApproximate }) => [generation, branch, moves.length, isApproximate])).toEqual([
      [2, 'mother-father', 1, true], [3, 'father-father', 1, false], [3, 'father-mother', 1, false], [4, 'father-father', 2, false],
    ])
  })

  it('courbe le trait de son départ à son arrivée, par le plus court', () => {
    const curve = curveBetween([45, 0], [46, 2], 4)
    expect(curve).toHaveLength(5)
    expect([curve[0], curve[4]]).toEqual([[45, 0], [46, 2]])
    expect(curve[2]).not.toEqual(curveBetween([46, 2], [45, 0], 4)[2])
    expect(curveBetween([0, 170], [0, -170], 1)[1]).toEqual([0, 190])
  })
})

describe('distances en kilomètres', () => {
  const tree = family({ 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 2, 7: 2 })
  const selection = selectPeople(readFacts(tree), { place: '' })

  it('mesure les couples, et met à part les lieux vagues ou inconnus', () => {
    const { trips, rough, unknown } = coupleTrips(selection, placeOf)
    expect(trips.map(({ ids, km }) => [ids, Math.round(km)])).toEqual([[[2, 3], 222], [[6, 7], 0]])
    expect([rough, unknown]).toEqual([[], [[4, 5]]])
  })
  it('compare une naissance à celle du parent le plus proche', () => {
    const { trips, rough } = parentTrips(selection, placeOf)
    expect(trips.map(({ ids, km }) => [ids[0], Math.round(km)])).toEqual([[1, 111], [3, 0]])
    expect(rough).toEqual([[2]])
  })
})
