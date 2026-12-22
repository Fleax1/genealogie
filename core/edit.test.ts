import { describe, expect, it } from 'vitest'
import { parse, toLines } from '../tests/support/gedcom.ts'
import { describeChange } from './changes.ts'
import { applyEdit, readEdit, readEditable, type EventInput, type NameInput, type RecordEdit } from './edit.ts'
import type { GedcomStructure } from './gedcom/model.ts'

const record = (...lines: string[]): GedcomStructure => parse('7.0', ...lines).records.find(({ tag }) => tag !== 'HEAD')!
/** Sans la première ligne, celle de l'enregistrement. */
const linesOf = (one: GedcomStructure) => toLines([one]).slice(1)
const jean = record(
  '0 @I1@ INDI', '1 NAME Dr Jean /de la Tour/ fils', '2 GIVN Jean', '2 SPFX de la', '2 SURN Tour', '2 SOUR @S1@', '1 NAME Petit-Jean', '2 TYPE AKA',
  '1 SEX M', '1 BIRT', '2 DATE 12 MAR 1802', '3 TIME 10:00', '3 PHRASE le jour des Cendres', '2 SDATE 13 MAR 1802', '2 PLAC Testigny, France', '3 MAP', '4 LATI N1', '4 LONG E1', '3 NOTE Au moulin',
  '2 ASSO @I4@', '3 ROLE GODP', '2 SOUR @S1@', '2 NOTE Vu', '3 SOUR @S1@', '2 _PERSO garde-moi', '1 OCCU meunier', '1 _INCONNU x', '1 NO MARR', '1 NOTE Première', '1 NOTE <p>Riche</p>', '2 MIME text/html', '1 FAMS @F1@',
)
const editable = readEditable(jean)
const birth = editable.events[0]!
const editEvent = (one: { at: number | null; input: EventInput }, change: Partial<EventInput>, from = jean) =>
  applyEdit(from, { kind: 'event', at: one.at, event: { ...one.input, ...change } })
const fresh = (tag: string, change: Partial<EventInput> = {}): EventInput => ({ tag, type: '', value: '', date: '', place: '', cause: '', notes: [], ...change })
const add = (event: EventInput, from = jean) => applyEdit(from, { kind: 'event', at: null, event })
/** Lignes ajoutées et retirées. */
const diff = (after: GedcomStructure, before = jean) => {
  const [old, next] = [linesOf(before), linesOf(after)]
  return { removed: old.filter((line) => !next.includes(line)), added: next.filter((line) => !old.includes(line)) }
}

describe('applyEdit', () => {
  it('ne change rien si rien n’est changé dans le formulaire', () => {
    const edits: RecordEdit[] = [
      { kind: 'identity', names: editable.names, sex: editable.sex }, { kind: 'notes', notes: editable.notes },
      ...editable.events.map(({ at, input }) => ({ kind: 'event' as const, at, event: input })),
    ]
    expect(edits).toHaveLength(4)
    for (const edit of edits) {
      expect(applyEdit(jean, edit)).toBe(jean)
      // Le trajet par le navigateur ne change rien non plus.
      expect(applyEdit(jean, readEdit(JSON.parse(JSON.stringify(edit)))!)).toBe(jean)
    }
  })

  it('une date corrigée garde le reste de l’événement', () => {
    expect(birth.input).toMatchObject({ date: '12 mars 1802', place: 'Testigny, France', notes: [{ text: 'Vu' }] })
    const { removed, added } = diff(editEvent(birth, { date: 'vers mars 1803' }))
    expect(removed).toEqual(['2 DATE 12 MAR 1802', '3 TIME 10:00', '2 SDATE 13 MAR 1802'])
    expect(added).toEqual(['2 DATE ABT MAR 1803'])
  })

  it('une date non comprise est gardée en toutes lettres, et se relit', () => {
    const next = editEvent(birth, { date: 'à la Saint-Jean' })
    expect(linesOf(next)).toContain('3 PHRASE à la Saint-Jean')
    expect(readEditable(next).events[0]!.input.date).toBe('à la Saint-Jean')
  })

  it('un lieu corrigé perd ses anciennes coordonnées, pas sa note', () => {
    const { removed, added } = diff(editEvent(birth, { place: 'Villefictive' }))
    expect(removed).toEqual(['2 PLAC Testigny, France', '3 MAP', '4 LATI N1', '4 LONG E1'])
    expect(added).toEqual(['2 PLAC Villefictive'])
  })

  it('un événement sans date ni lieu garde l’affirmation qu’il a eu lieu', () => {
    expect(linesOf(editEvent(birth, { date: '', place: '' }))).toContain('1 BIRT Y')
    expect(diff(add(fresh('DEAT'))).added).toEqual(['1 DEAT Y'])
    expect(diff(add(fresh('DEAT', { date: '1850', cause: 'fièvre' }))).added).toEqual(['1 DEAT', '2 DATE 1850', '2 CAUS fièvre'])
  })

  it('une simple note de recherche ne devient pas un événement affirmé', () => {
    const person = record('0 @I1@ INDI', '1 DEAT', '2 NOTE Rien trouvé')
    const [death] = readEditable(person).events
    const next = editEvent(death!, { notes: [{ at: 0, text: 'Rien trouvé à Testigny' }] }, person)
    expect(linesOf(next)).toEqual(['1 DEAT', '2 NOTE Rien trouvé à Testigny'])
  })

  it('un ajout suit les événements de même sorte : le premier reste le préféré', () => {
    const next = add(fresh('OCCU', { value: 'laboureur', date: '1830' }))
    const lines = linesOf(next)
    expect(lines.slice(lines.indexOf('1 OCCU meunier'), lines.indexOf('1 _INCONNU x'))).toEqual(['1 OCCU meunier', '1 OCCU laboureur', '2 DATE 1830'])
  })

  it('refuse un ajout vide, sans nom ou déplacé', () => {
    expect(() => add(fresh('OCCU'))).toThrow('vide')
    expect(() => add(fresh('EVEN', { date: '1850' }))).toThrow('nom')
    expect(() => add(fresh('MARR'))).toThrow('n’existe pas ici')
    expect(() => editEvent({ ...birth, at: 0 }, { date: '1850' })).toThrow('n’existe plus')
    expect(diff(add(fresh('MARR', { place: 'Testigny' }), record('0 @F1@ FAM')), record('0 @F1@ FAM')).added).toEqual(['1 MARR', '2 PLAC Testigny'])
  })

  it('supprime un événement ou un « n’a pas eu lieu », et rien d’autre', () => {
    const lines = linesOf(jean)
    const [start, end] = [lines.indexOf('1 BIRT'), lines.indexOf('1 OCCU meunier')]
    expect(linesOf(applyEdit(jean, { kind: 'delete-event', at: birth.at }))).toEqual(lines.toSpliced(start, end - start))
    const denial = jean.children.findIndex(({ tag }) => tag === 'NO')
    expect(diff(applyEdit(jean, { kind: 'delete-event', at: denial })).removed).toEqual(['1 NO MARR'])
    expect(() => applyEdit(jean, { kind: 'delete-event', at: 0 })).toThrow()
    expect(() => applyEdit(jean, { kind: 'delete-event', at: 99 })).toThrow()
  })

  it('un nom corrigé garde titre, particule, suffixe et source', () => {
    const [main, other] = editable.names as [NameInput, NameInput]
    expect(main).toMatchObject({ given: 'Jean', surname: 'Tour' })
    const names = [{ ...main, given: 'Jean $& Marie', surname: 'Tours' }, other]
    const { removed, added } = diff(applyEdit(jean, { kind: 'identity', names, sex: 'M' }))
    expect(removed).toEqual(['1 NAME Dr Jean /de la Tour/ fils', '2 GIVN Jean', '2 SURN Tour'])
    expect(added).toEqual(['1 NAME Dr Jean $& Marie /de la Tours/ fils', '2 GIVN Jean $& Marie', '2 SURN Tours'])
  })

  it('ajoute, retire et vide des noms et le sexe', () => {
    const [main] = editable.names as [NameInput]
    const married = { at: null, given: 'Jean', surname: 'Témoin', nickname: 'Jeannot', type: 'MARRIED' }
    const next = applyEdit(jean, { kind: 'identity', names: [{ ...main, surname: '' }, married], sex: '' })
    expect(linesOf(next).filter((line) => /NAME|SURN|SEX|NICK|TYPE/.test(line))).toEqual([
      '1 NAME Dr Jean fils', '1 NAME Jean /Témoin/', '2 SURN Témoin', '2 NICK Jeannot', '2 TYPE MARRIED',
    ])
    expect(() => applyEdit(jean, { kind: 'identity', names: [{ ...main, given: '', surname: '' }], sex: '' })).toThrow('au moins')
    expect(() => applyEdit(jean, { kind: 'identity', names: [{ ...main, given: 'a/b' }], sex: '' })).toThrow('barre')
    expect(() => applyEdit(jean, { kind: 'identity', names: [main], sex: 'Z' })).toThrow('sexe')
  })

  it('une personne sans nom peut recevoir un sexe, puis un nom', () => {
    const unnamed = record('0 @I1@ INDI')
    const blank = { at: null, given: '', surname: '', nickname: '', type: '' }
    expect(linesOf(applyEdit(unnamed, { kind: 'identity', names: [blank], sex: 'F' }))).toEqual(['1 SEX F'])
    expect(linesOf(applyEdit(unnamed, { kind: 'identity', names: [{ ...blank, surname: 'Témoin' }], sex: '' }))).toEqual(['1 NAME /Témoin/', '2 SURN Témoin'])
  })

  it('les notes en HTML restent en place', () => {
    expect(editable.notes.map(({ text }) => text)).toEqual(['Première'])
    const next = applyEdit(jean, { kind: 'notes', notes: [{ at: null, text: ' Seconde\nligne ' }] })
    expect(diff(next)).toEqual({ removed: ['1 NOTE Première'], added: ['1 NOTE Seconde⏎ligne'] })
  })
})

describe('readEdit', () => {
  it('nettoie les textes', () => {
    const edit = readEdit({ kind: 'event', at: null, event: { ...fresh('OCCU'), value: ' meunier\u0000 ', date: ' 12\nmars 1802 ' } })
    expect(edit).toMatchObject({ event: { value: 'meunier', date: '12 mars 1802' } })
  })
  it.each([
    null, [], {}, { kind: 'autre' }, { kind: 'delete-event', at: -1 }, { kind: 'delete-event' }, { kind: 'notes' }, { kind: 'notes', notes: [{ at: 1, text: 3 }] },
    { kind: 'notes', notes: [{ at: 1, text: '' }, { at: 1, text: '' }] }, { kind: 'identity', names: [{ at: null }], sex: '' }, { kind: 'identity', names: [] },
    { kind: 'event', at: null }, { kind: 'event', event: fresh('BIRT') }, { kind: 'event', at: null, event: { ...fresh('BIRT'), date: 'a'.repeat(10_001) } },
  ])('refuse %j', (value) => expect(readEdit(value)).toBeUndefined())
})

describe('describeChange', () => {
  it('cite seulement ce qui a changé, en français', () => {
    expect(describeChange(jean, editEvent(birth, { date: 'vers 1803', notes: [...birth.input.notes, { at: null, text: 'Relu' }] }))).toEqual([
      { label: 'Naissance', before: '12 mars 1802, Testigny, France', after: 'vers 1803, Testigny, France' },
      { label: 'Naissance, note', after: 'Relu' },
    ])
    expect(describeChange(jean, add(fresh('DEAT')))).toEqual([{ label: 'Décès', after: 'sans date ni lieu' }])
    expect(describeChange(jean, applyEdit(jean, { kind: 'delete-event', at: birth.at }))).toEqual([{ label: 'Naissance', before: '12 mars 1802, Testigny, France' }])
    const names = [{ ...editable.names[0]!, given: 'Jacques' }, editable.names[1]!]
    expect(describeChange(jean, applyEdit(jean, { kind: 'identity', names, sex: 'U' }))).toEqual([
      { label: 'Nom', before: 'Jean Tour', after: 'Jacques Tour' }, { label: 'Sexe', before: 'Homme', after: 'Inconnu' },
    ])
    expect(describeChange(jean, jean)).toEqual([])
  })
})
