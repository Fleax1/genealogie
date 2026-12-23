import { describe, expect, it } from 'vitest'
import { indexTree, type CompactPerson } from './compact.ts'
import { citedActs, lifeLine } from './life-line.ts'
import type { Attachments, Citation, EventDetails, PersonDetails } from './person-details.ts'

const child = (id: number, given: string, birth?: CompactPerson['birth']): CompactPerson => ({ id, given, surname: 'Témoin', ...(birth && { birth }) })
const treeOf = (...children: CompactPerson[]) =>
  indexTree({ importedAt: 1, people: [child(1, 'Jean'), ...children], families: [{ id: 9, partners: [1], children: children.map(({ id }) => id) }], places: ['Testigny'] })
const nothing: Attachments = { notes: [], citations: [], media: [] }
const event = (tag: string, date?: string, more: Partial<EventDetails> = {}): EventDetails => ({ tag, label: tag, ...(date && { date }), associates: [], ...nothing, ...more })
const read = (tree: ReturnType<typeof treeOf>, events: EventDetails[]) =>
  lifeLine(tree, 1, events).map((one) => (one.kind === 'event' ? one.event.tag : one.title))

describe('lifeLine', () => {
  it('place la naissance des enfants entre les événements', () => {
    const tree = treeOf(child(2, 'Anne', { date: '4 MAY 1830' }), child(3, 'Luc Marie', { date: 'ABT 1828', place: 0 }))
    expect(read(tree, [event('BIRT', '1802'), event('MARR', '1827'), event('OCCU', '1829'), event('DEAT', '1860')])).toEqual([
      'BIRT', 'MARR', 'Naissance de Luc', 'OCCU', 'Naissance d’Anne', 'DEAT',
    ])
    expect(lifeLine(tree, 1, []).find((one) => one.kind === 'child')).toMatchObject({ personId: 3, date: 'ABT 1828', place: 'Testigny' })
  })

  it('garde l’ordre des événements sans date, après la naissance des enfants', () => {
    const tree = treeOf(child(2, 'Anne', { date: '1830' }))
    expect(read(tree, [event('BIRT'), event('MARR', '1827'), event('OCCU'), event('DEAT')])).toEqual(['BIRT', 'MARR', 'Naissance d’Anne', 'OCCU', 'DEAT'])
  })

  it('un enfant né après le décès vient après lui', () => {
    const tree = treeOf(child(2, 'Anne', { date: '1831' }))
    expect(read(tree, [event('DEAT', '1830')])).toEqual(['DEAT', 'Naissance d’Anne'])
  })

  it('tait un enfant sans date, et dit un baptême pour ce qu’il est', () => {
    const tree = treeOf(child(2, 'Anne'), child(3, 'Luc', { tag: 'CHR', date: '1831' }), child(4, 'Zoé', { phrase: 'un jour' }))
    expect(read(tree, [])).toEqual(['Baptême de Luc'])
  })

  it('ne répète pas un enfant présent dans deux familles', () => {
    const tree = indexTree({ importedAt: 1, people: [child(1, 'Jean'), child(2, 'Anne', { date: '1831' })], families: [{ id: 8, partners: [1], children: [2] }, { id: 9, partners: [1], children: [2] }] })
    expect(read(tree, [])).toEqual(['Naissance d’Anne'])
  })
})

describe('citedActs', () => {
  const citation = (actId: number | undefined, title: string, page?: string): Citation => ({ ...(actId !== undefined && { actId }), title, ...(page && { page }), notes: [], media: [] })
  const details = (part: Partial<PersonDetails>): PersonDetails => ({ id: 1, names: [], events: [], about: nothing, unions: [], associates: [], appearances: [], ...part })

  it('dit une fois chaque acte, avec ce qu’il prouve et ses pages', () => {
    const found = citedActs(details({
      names: [{ text: 'Jean', ...nothing, citations: [citation(5, 'Registre', 'vue 2')] }],
      events: [
        event('BIRT', '1802', { label: 'Naissance', citations: [citation(5, 'Registre', 'vue 2'), citation(6, 'Autre')] }),
        event('MARR', '1827', { label: 'Mariage', citations: [citation(5, 'Registre', 'vue 9')], notes: [{ text: 'Vu', citations: [citation(6, 'Autre')] }] }),
      ],
      about: { ...nothing, citations: [citation(7, 'Livret')] },
    }))
    expect(found).toEqual([
      { actId: 5, title: 'Registre', pages: ['vue 2', 'vue 9'], uses: ['Nom', 'Naissance', 'Mariage'] },
      { actId: 6, title: 'Autre', pages: [], uses: ['Naissance', 'Mariage'] },
      { actId: 7, title: 'Livret', pages: [], uses: ['Fiche entière'] },
    ])
  })

  it('distingue deux sources absentes du fichier par leur titre', () => {
    expect(citedActs(details({ about: { ...nothing, citations: [citation(undefined, 'A'), citation(undefined, 'B'), citation(undefined, 'A')] } })).map(({ title }) => title)).toEqual(['A', 'B'])
  })
})
