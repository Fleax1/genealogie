import { describe, expect, it } from 'vitest'
import { adoption } from '../../tests/support/adoption.ts'
import { parse, toLines } from '../../tests/support/gedcom.ts'
import type { GedcomStructure } from '../gedcom/model.ts'
import { adoptersIn, adoptionChoices, type AdoptionInput } from './adoption.ts'
import { describeChange } from './changes.ts'
import { applyEdit, readEdit, readEditable, type EventInput } from './edit.ts'

const recordsOf = (kind: Parameters<typeof adoption>[0]) => parse('7.0', ...adoption(kind)).records
const jeanIn = (kind: Parameters<typeof adoption>[0]) => recordsOf(kind).find(({ xref }) => xref === '@I4@')!
const linesOf = (one: GedcomStructure) => toLines([one])
const fresh = (change: Partial<EventInput> = {}): EventInput => ({ tag: 'ADOP', type: '', value: '', date: '', place: '', cause: '', notes: [], ...change })
const adop = (one: GedcomStructure) => readEditable(one).events.find(({ input }) => input.tag === 'ADOP')!
/** Lignes de l'événement, une fois modifié par le navigateur. */
function eventLines(before: GedcomStructure, at: number | null, event: EventInput) {
  const lines = linesOf(applyEdit(before, readEdit(JSON.parse(JSON.stringify({ kind: 'event', at, event })))!))
  const from = lines.findIndex((line) => line.startsWith('1 ADOP'))
  const to = lines.findIndex((line, rank) => rank > from && line.startsWith('1 '))
  return lines.slice(from, to < 0 ? undefined : to)
}

describe('événement d’adoption', () => {
  it('se saisit sans date, sans lieu, sans source et sans dire qui adopte', () => {
    expect(eventLines(jeanIn('before'), null, fresh())).toEqual(['1 ADOP Y'])
    expect(eventLines(jeanIn('before'), null, fresh({ type: 'plénière', adoption: { family: '', by: '' } }))).toEqual(['1 ADOP Y', '2 TYPE plénière'])
  })

  it('dit quelle famille adopte, et qui', () => {
    const jean = jeanIn('couple')
    const { at, input } = adop(jean)
    expect(input).toMatchObject({ type: 'simple', adoption: { family: '@F2@', by: 'HUSB' } })
    expect(applyEdit(jean, { kind: 'event', at, event: input })).toBe(jean)
    const set = (adoption: AdoptionInput) => eventLines(jean, at, { ...input, adoption }).filter((line) => /FAMC|3 ADOP/.test(line))
    expect(set({ family: '@F2@', by: 'BOTH' })).toEqual(['2 FAMC @F2@', '3 ADOP BOTH'])
    expect(set({ family: '@F2@', by: '' })).toEqual(['2 FAMC @F2@'])
    expect(set({ family: '', by: '' })).toEqual([])
    expect(eventLines(jean, null, fresh({ date: '1836', adoption: { family: '@F2@', by: 'WIFE' } })).slice(0, 2)).toEqual(['1 ADOP', '2 TYPE simple'])
    // Le reste de l'événement ne bouge pas.
    expect(eventLines(jean, at, { ...input, adoption: { family: '@F2@', by: 'BOTH' } })).toEqual(['1 ADOP', '2 TYPE simple', '2 DATE 3 MAY 1835', '2 PLAC Testigny', '2 FAMC @F2@', '3 ADOP BOTH', '2 SOUR @S1@', '3 QUAY 3', '2 NOTE Jugement fictif'])
  })

  it('une demande qui n’en parle pas garde ce que dit la fiche', () => {
    const jean = jeanIn('couple')
    const { at, input } = adop(jean)
    delete input.adoption
    expect(eventLines(jean, at, { ...input, date: '1836' })).toEqual(expect.arrayContaining(['2 DATE 1836', '2 FAMC @F2@', '3 ADOP HUSB']))
  })

  it('refuse une famille qui n’est pas celle de la personne, ou une demande mal formée', () => {
    expect(() => eventLines(jeanIn('before'), null, fresh({ adoption: { family: '@F2@', by: 'HUSB' } }))).toThrow('famille adoptive')
    expect(readEdit({ kind: 'event', at: null, event: { ...fresh(), adoption: { family: '@F2@', by: 'CHIL' } } })).toBeUndefined()
    expect(readEdit({ kind: 'event', at: null, event: { ...fresh(), adoption: 'Paul' } })).toBeUndefined()
    expect(readEdit({ kind: 'event', at: null, event: { ...fresh({ tag: 'BIRT' }), adoption: { family: '@F2@', by: 'HUSB' } } })).toMatchObject({ event: { tag: 'BIRT' } })
    expect(readEdit({ kind: 'event', at: null, event: { ...fresh({ tag: 'BIRT' }), adoption: { family: '@F2@', by: 'HUSB' } } })).not.toHaveProperty('event.adoption')
  })

  it('se lit dans l’historique', () => {
    const jean = jeanIn('couple')
    const { at, input } = adop(jean)
    expect(describeChange(jean, applyEdit(jean, { kind: 'event', at, event: { ...input, adoption: { family: '@F2@', by: 'BOTH' } } })))
      .toEqual([{ label: 'Adoption (simple)', before: '3 mai 1835, Testigny, par le père adoptif', after: '3 mai 1835, Testigny, par les deux parents adoptifs' }])
  })
})

describe('qui adopte', () => {
  const find = (kind: Parameters<typeof adoption>[0]) => {
    const list = recordsOf(kind)
    return (xref: string) => {
      const id = list.findIndex((one) => one.xref === xref)
      return id < 0 ? undefined : { id, structure: list[id]! }
    }
  }
  it.each(['couple', 'alone'] as const)('se lit dans l’événement (%s)', (kind) => {
    const event = jeanIn(kind).children.find(({ tag }) => tag === 'ADOP')!
    expect(adoptersIn(event, find(kind))).toEqual([find(kind)('@I3@')!.id])
    expect(adoptersIn({ ...event, children: [] }, find(kind))).toEqual([])
  })

  it('se choisit parmi les parents adoptifs', () => {
    const nameOf = (id: number) => ({ 1: 'Luc', 2: 'Anne', 3: 'Paul' })[id]!
    const origins = [
      { family: '@F1@', pedigree: 'BIRTH', partners: [{ id: 1, side: 'HUSB' as const }, { id: 2, side: 'WIFE' as const }] },
      { family: '@F2@', pedigree: 'ADOPTED', partners: [{ id: 3, side: 'HUSB' as const }, { id: 2, side: 'WIFE' as const }] },
    ]
    expect(adoptionChoices(origins, undefined, nameOf).map(({ label, by }) => [label, by])).toEqual([['Paul', 'HUSB'], ['Anne', 'WIFE'], ['Paul et Anne', 'BOTH']])
    expect(adoptionChoices(origins, { family: '@F2@', by: '' }, nameOf).at(-1)).toMatchObject({ by: '', label: 'Famille de Paul et Anne, sans précision' })
    expect(adoptionChoices(origins.slice(0, 1), undefined, nameOf)).toEqual([])
  })
})
