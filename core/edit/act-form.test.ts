import { describe, expect, it } from 'vitest'
import { citedFrom, onlyPartner, parentRows, planChoices, splitName, unionOf } from './act-form.ts'
import { indexTree } from '../tree/compact.ts'

const person = (id: number, sex?: string) => ({ id, given: `P${id}`, surname: 'Fictif', ...(sex && { sex }) })
const tree = indexTree({
  importedAt: 1, people: [person(1, 'M'), person(2, 'F'), person(3), person(4), person(5, 'F')],
  families: [{ id: 10, partners: [2, 1], children: [3] }, { id: 11, partners: [3, 5], children: [] }, { id: 12, partners: [4], children: [5] }],
})
let last = 0
const rows = (id?: number) => parentRows(tree, id, 0, () => ++last)

describe('parents à chercher dans l’acte', () => {
  it('viennent de l’arbre, sans être cités d’avance', () => {
    expect(rows(3)).toMatchObject([{ role: 'father', who: { id: 1 }, state: 'absent' }, { role: 'mother', who: { id: 2 }, state: 'absent' }])
    expect(rows(5)).toMatchObject([{ role: 'father', who: { id: 4 } }, { role: 'mother' }])
    expect(rows(1).map(({ who }) => who)).toEqual([undefined, undefined])
    expect(rows().map(({ role }) => role)).toEqual(['father', 'mother'])
  })
  it('ne partent que s’ils sont cités et nommés', () => {
    const [father, mother] = rows(3)
    expect(citedFrom([father!, { ...mother!, state: 'dead', job: 'fileuse' }, { ...father!, who: undefined, state: 'alive' }])).toEqual([
      { who: { id: 2 }, role: 'mother', of: 0, life: 'dead', job: 'fileuse', words: '' },
    ])
    expect(citedFrom([{ ...father!, state: 'cited' }])[0]!.life).toBe('')
  })
})

it('retrouve l’union de deux époux, et le conjoint unique', () => {
  expect([unionOf(tree, [1, 2]), unionOf(tree, [1, 5]), unionOf(tree, [1])]).toEqual([10, null, null])
  expect([onlyPartner(tree, 1, 'MARR'), onlyPartner(tree, 1, 'BIRT'), onlyPartner(tree, 4, 'MARR')]).toEqual([2, undefined, undefined])
})

it('propose d’abord le bon choix pour un fait connu', () => {
  const known = [{ at: 4, input: { tag: 'BIRT', type: '', date: '1802', place: 'Testigny' } }]
  const choices = (date: string) => planChoices(known, { tag: 'BIRT', type: '', date }).map(({ plan }) => plan)
  expect(planChoices(known, { tag: 'DEAT', type: '', date: '' })).toEqual([])
  expect(choices('12 mars 1802')[0]).toEqual({ at: 4, mode: 'correct' })
  expect(choices('1803')[0]).toEqual({ at: null, mode: 'cite' })
  expect(choices('1802')).toHaveLength(3)
  expect(planChoices(known, { tag: 'BIRT', type: '', date: '1802' })[0]!.label).toBe('Garder « 1802, Testigny », et citer l’acte')
})

it('sépare prénoms et nom', () => {
  expect(splitName('Jean Paul Témoin')).toEqual({ given: 'Jean Paul', surname: 'Témoin' })
  expect(splitName('DE LA TOUR Jean')).toEqual({ given: 'Jean', surname: 'DE LA TOUR' })
  expect(splitName('Rose')).toEqual({ given: 'Rose', surname: '' })
  expect(splitName('  ')).toEqual({ given: '', surname: '' })
})
