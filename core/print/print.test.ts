import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson, type CompactTree } from '../tree/compact.ts'
import type { Citation, EventDetails, PersonDetails } from '../tree/person-details.ts'
import { generationTitle, prepareAncestors } from './print-ancestors.ts'
import { prepareSheet, type PrintInput } from './print-sheet.ts'
import { breakable, MIN_POINTS, PRINT_CONTENTS, printFileName, readPrintRequest, TEXT_SIZES, type PrintedDocument, type PrintSubject } from './print.ts'

const person = (id: number, given: string, more: Partial<CompactPerson> = {}): CompactPerson => ({ id, given, surname: 'Fictif', ...more })
const inputOf = (tree: Partial<CompactTree>, more: Partial<PrintInput> = {}): PrintInput => ({
  tree: indexTree({ importedAt: 1, people: [], families: [], ...tree }), rootId: 1, contents: PRINT_CONTENTS, ...more,
})
const without = (...left: string[]) => PRINT_CONTENTS.filter((one) => !left.includes(one))

const nothing = { notes: [], citations: [], media: [] }
const citation = (title: string, more: Partial<Citation> = {}): Citation => ({ title, notes: [], media: [], ...more })
const event = (tag: string, label: string, more: Partial<EventDetails> = {}): EventDetails => ({ tag, label, associates: [], ...nothing, ...more })
const details = (id: number, more: Partial<PersonDetails> = {}): PersonDetails => ({
  id, names: [{ text: 'Jean Fictif', ...nothing }], events: [], about: nothing, unions: [], associates: [], appearances: [], ...more,
})

describe('demande d’impression', () => {
  const valid = { subject: { kind: 'person', personId: 4 }, paper: 'a4', textSize: 'normal', contents: ['sources', 'dates'] }
  it('garde l’ordre du contenu et refuse ce qui n’est pas prévu', () => {
    expect(readPrintRequest(valid)).toEqual({ ...valid, theme: 'sober', contents: ['dates', 'sources'] })
    expect(readPrintRequest({ ...valid, theme: 'ink' })?.theme).toBe('ink')
    expect(readPrintRequest({ ...valid, paper: 'a0', subject: { kind: 'wheel', personId: 4, side: 'maternal', to: 6, from: 2 } }))
      .toMatchObject({ paper: 'a0', subject: { kind: 'wheel', personId: 4, side: 'maternal', to: 6 } })
    expect(readPrintRequest({ ...valid, subject: { kind: 'descent', personId: 4, isDirect: true, side: 'maternal' } })?.subject).toEqual({ kind: 'descent', personId: 4, isDirect: true })
    expect(readPrintRequest({ ...valid, subject: { kind: 'ancestors', personId: 4, side: 'paternal', from: 2, to: 5, extra: 1 } })?.subject)
      .toEqual({ kind: 'ancestors', personId: 4, side: 'paternal', from: 2, to: 5 })
    for (const wrong of [
      null, {}, { ...valid, paper: 'a5' }, { ...valid, paper: 'a0' }, { ...valid, theme: 'neon' }, { ...valid, textSize: 'tiny' }, { ...valid, contents: ['secrets'] }, { ...valid, contents: 'dates' },
      { ...valid, subject: { kind: 'person', personId: '4' } }, { ...valid, subject: { kind: 'family', personId: 4 } },
      { ...valid, subject: { kind: 'ancestors', personId: 4, from: 5, to: 2 } }, { ...valid, subject: { kind: 'ancestors', personId: 4, from: 0 } },
    ]) expect(readPrintRequest(wrong)).toBeUndefined()
  })
  it('lit un lien de parenté, des statistiques et des lacunes, et rien d’autre que ce qui est prévu', () => {
    const read = (subject: object, more: object = {}) => readPrintRequest({ ...valid, ...more, subject })?.subject
    expect(read({ kind: 'link', personId: 4, otherId: 5, link: 'all', extra: 1 }, { paper: 'a0' })).toEqual({ kind: 'link', personId: 4, otherId: 5, link: 'all' })
    expect(read({ kind: 'link', personId: 4, otherId: 5 })).toEqual({ kind: 'link', personId: 4, otherId: 5 })
    const statistics = { kind: 'statistics', themes: ['names', 'ages'], filter: { place: 'Testigny', sex: 'F', century: 'none' }, axis: 'century' }
    expect(read({ ...statistics, kept: { side: 'maternal', from: 2, extra: 1 }, isVague: true, comparison: { scope: 'all', place: '' } }))
      .toEqual({ ...statistics, themes: ['ages', 'names'], kept: { side: 'maternal', from: 2 }, isVague: true, comparison: { scope: 'all', place: '' } })
    const missing = { kind: 'missing', fields: ['birth', 'record'], filter: { name: '', place: '', event: 'any', states: { birth: ['missing'] } }, sort: { by: 'birth' } }
    expect(read({ ...missing, isSought: true, kept: {} })).toEqual({ ...missing, isSought: true, kept: {} })
    for (const wrong of [
      { kind: 'link', personId: 4 }, { kind: 'link', personId: 4, otherId: 5, link: -1 }, { ...statistics, themes: [] }, { ...statistics, themes: ['argent'] }, { ...statistics, axis: 'mois' },
      { ...statistics, filter: {} }, { ...statistics, filter: { place: 'x'.repeat(300) } }, { ...statistics, kept: { side: 'nord' } }, { ...statistics, comparison: { place: '', scope: 'moi' } },
      { ...missing, fields: [] }, { ...missing, fields: ['secret'] }, { ...missing, filter: { ...missing.filter, states: { birth: ['perdu'] } } }, { ...missing, sort: { by: 'secret' } },
    ]) expect(read(wrong)).toBeUndefined()
    // Une affiche ne sert qu'aux dessins.
    expect(read(statistics, { paper: 'a0' })).toBeUndefined()
  })
  it('n’écrit jamais sous 8 points', () => {
    for (const sizes of Object.values(TEXT_SIZES)) for (const size of Object.values(sizes)) expect(size).toBeGreaterThanOrEqual(MIN_POINTS)
  })
  it('donne un nom de fichier que tous les systèmes acceptent', () => {
    expect(printFileName('person', 'Jean « dit » Fictif / Témoin ?')).toBe('Fiche Jean « dit » Fictif Témoin.pdf')
    expect(printFileName('ancestors', '')).toBe('Ascendance.pdf')
    expect(printFileName('missing', 'Famille : Témoin')).toBe('Informations manquantes Famille Témoin.pdf')
  })
  it('coupe un mot démesuré sans toucher aux noms ordinaires', () => {
    expect(breakable('Marie-Antoinette Saint-Barthélemy')).toBe('Marie-Antoinette Saint-Barthélemy')
    const cut = breakable(`a ${'x'.repeat(60)}`)
    expect(cut.replaceAll('\u200B', '')).toBe(`a ${'x'.repeat(60)}`)
    expect(Math.max(...cut.split(/[\s\u200B]/).map(({ length }) => length))).toBeLessThanOrEqual(24)
  })
})

describe('fiche individuelle', () => {
  const people = [
    person(1, 'Jean', { sex: 'M', life: '1802 – 1850', portrait: '/portrait' }), person(2, 'Pierre', { sex: 'M', life: '° 1770' }), person(3, 'Anne', { sex: 'F' }),
    person(4, 'Rose', { sex: 'F', life: '° 1804' }), person(5, 'Luc', { sex: 'M' }), person(6, 'Zoé', { sex: 'F' }), person(7, 'Paul', { sex: 'M' }),
  ]
  const families: CompactFamily[] = [
    { id: 20, partners: [2, 3], children: [1, 6] }, { id: 21, partners: [1, 4], children: [5] }, { id: 22, partners: [2], children: [7] },
  ]
  const register = citation('Registre fictif', { page: 'vue 3', repository: 'Archives fictives', link: 'https://exemple.fr/3' })
  const full = details(1, {
    names: [{ text: 'Jean Fictif', nickname: 'le Grand', ...nothing }, { text: 'Jehan Fictif', label: 'Autre nom', ...nothing }],
    events: [
      event('BIRT', 'Naissance', { date: '12 MAR 1802', place: 'Testigny', citations: [register], notes: [{ text: 'Né la nuit', citations: [citation('Livret')] }] }),
      event('OCCU', 'Profession', { value: 'meunier' }),
      event('MARR', 'Mariage', { date: '1825', familyId: 21, citations: [register, register], associates: [{ personId: 3, role: 'Témoin', life: 'dead' }] }),
    ],
    about: { ...nothing, notes: [{ text: 'Une note', citations: [] }], media: [
      { recordId: 9, position: 0, title: 'photo.jpg', kind: 'image', state: 'stored', caption: 'Au moulin' },
      { recordId: 10, position: 0, title: 'acte.pdf', kind: 'pdf', state: 'stored' }, { recordId: 11, position: 0, title: 'absente.jpg', kind: 'image', state: 'missing' },
    ] },
    appearances: [{ personIds: [7], role: 'Parrain', event: 'Baptême', date: '1830' }],
  })
  const print = (more: Partial<PrintInput> = {}, one = full, subject: PrintSubject = { kind: 'person', personId: 1 }) => {
    const document = prepareSheet(inputOf({ people, families }, more), subject as Extract<PrintSubject, { kind: 'person' }>, (id) => (id === one.id ? one : details(id)))
    if (document.kind !== 'person') throw new Error('Mauvais document')
    return document
  }

  it('donne la vie, la famille et les sources, chacune une seule fois', () => {
    const { title, subtitle, sheet, sources, images } = print()
    expect([title, subtitle, sheet.sosa, sheet.life]).toEqual(['Jean Fictif', 'Fiche individuelle', 'Sosa 1', '1802 – 1850'])
    expect(sheet.otherNames).toEqual([{ label: 'Nom', text: 'Jean Fictif, dit « le Grand »' }, { label: 'Autre nom', text: 'Jehan Fictif' }])
    expect(sheet.parents).toEqual([{ name: 'Pierre Fictif', role: 'Père', life: '° 1770', sosa: 'Sosa 2' }, { name: 'Anne Fictif', role: 'Mère', sosa: 'Sosa 3' }])
    expect(sheet.siblings.map(({ name, role }) => [name, role])).toEqual([['Zoé Fictif', 'Sœur'], ['Paul Fictif', 'Demi-frère']])
    expect(sheet.unions).toEqual([{ title: 'Avec Rose Fictif (° 1804)', children: [{ name: 'Luc Fictif', role: 'Fils' }] }])
    expect(sheet.facts).toEqual([
      { label: 'Naissance', date: '12 mars 1802', lines: ['Testigny'], notes: ['Né la nuit'], refs: [1, 2] },
      { label: 'Profession', value: 'meunier', lines: [], notes: [], refs: [] },
      { label: 'Mariage', date: '1825', lines: ['Avec Rose Fictif', 'Témoin : Anne Fictif, décédée'], notes: [], refs: [1] },
    ])
    expect(sources).toEqual([{ number: 1, title: 'Registre fictif', detail: 'vue 3, Archives fictives', link: 'https://exemple.fr/3' }, { number: 2, title: 'Livret', detail: '' }])
    expect(sheet.links).toEqual(['Citation dans la fiche de Paul Fictif (parrain, baptême, 1830)'])
    expect(sheet.photos).toEqual([{ key: 'media-9-0', caption: 'Au moulin' }])
    expect(images.map(({ key }) => key)).toEqual(['portrait-1', 'media-9-0'])
  })

  it('retire ce qui n’est pas coché', () => {
    expect(JSON.stringify(print({ contents: without('dates') }))).not.toMatch(/18\d\d|1770/)
    expect(JSON.stringify(print({ contents: without('places') }))).not.toContain('Testigny')
    expect(JSON.stringify(print({ contents: without('jobs') }))).not.toContain('meunier')
    expect(JSON.stringify(print({ contents: without('sosa') }))).not.toContain('Sosa')
    expect(JSON.stringify(print({ contents: without('notes') }))).not.toMatch(/Né la nuit|Une note|Livret/)
    expect(print({ contents: without('sources') })).toMatchObject({ sources: [], sheet: { facts: [{ refs: [] }, { refs: [] }, { refs: [] }] } })
    expect(print({ contents: without('photos') })).toMatchObject({ images: [], sheet: { photos: [] } })
    expect(print({ rootId: null }).sheet).not.toHaveProperty('sosa')
  })

  it('dit ce qui est masqué, et refuse la fiche d’une personne masquée', () => {
    expect(print({}, { ...full, isPartial: true }).remark).toContain('personne vivante')
    const hidden = inputOf({ people: [person(1, 'Personne vivante', { isHidden: true })] })
    expect(() => prepareSheet(hidden, { kind: 'person', personId: 1 }, details)).toThrow('masquée')
    expect(() => prepareSheet(hidden, { kind: 'person', personId: 8 }, details)).toThrow('plus dans l’arbre')
    expect(() => prepareSheet(hidden, { kind: 'family', familyId: 8 }, details)).toThrow('plus dans l’arbre')
  })

  it('réunit un couple, son union et ses enfants, sans répéter le mariage', () => {
    const wedding = event('MARR', 'Mariage', { date: '1825', familyId: 21 })
    const other = event('MARR', 'Mariage', { date: '1840', familyId: 23 })
    const read = (id: number) => details(id, {
      events: id === 1 ? [event('BIRT', 'Naissance', { date: '1802' }), wedding, other] : [wedding],
      unions: [{ familyId: 21, ...nothing, notes: [{ text: 'Contrat perdu', citations: [] }] }],
    })
    const extended = [...families, { id: 23, partners: [1, 6], children: [7] }, { id: 24, partners: [5, 6], children: [] }]
    const document = prepareSheet(inputOf({ people, families: extended }), { kind: 'family', familyId: 21 }, read)
    if (document.kind !== 'family') throw new Error('Mauvais document')
    expect(document.title).toBe('Jean Fictif et Rose Fictif')
    expect(document.facts.map(({ label, date, lines }) => [label, date, lines])).toEqual([['Mariage', '1825', []]])
    expect(document.partners.map(({ role, facts }) => [role, facts.map(({ date }) => date)])).toEqual([['Mari ou conjoint', ['1802', '1840']], ['Femme ou conjointe', []]])
    expect(document.partners[0]!.unions.map(({ title }) => title)).toEqual(['Avec Zoé Fictif'])
    expect(document.partners.flatMap(({ notes }) => notes)).toEqual([])
    expect(document.notes).toEqual([{ text: 'Contrat perdu', refs: [] }])
    expect(document.children).toEqual([{ name: 'Luc Fictif', role: 'Fils', facts: [{ label: 'Union', text: 'avec Zoé Fictif' }] }])
  })
})

describe('liste d’ascendance', () => {
  // 8 est à la fois le père de 4 et celui de 6 : un implexe.
  const people = Array.from({ length: 9 }, (_, index) => person(index + 1, `P${index + 1}`, { sex: index === 0 || index % 2 === 1 ? 'M' : 'F' }))
  people[1] = { ...people[1]!, birth: { tag: 'CHR', date: '3 MAR 1802', place: 0 }, job: 'meunier', portrait: '/p' }
  const families: CompactFamily[] = [
    { id: 20, partners: [2, 3], children: [1], marriage: { date: '1825', place: 0 } }, { id: 21, partners: [4, 5], children: [2] }, { id: 22, partners: [6, 7], children: [3] },
    { id: 23, partners: [8], children: [4, 6] }, { id: 24, partners: [9], children: [7], marriage: { date: '1700' } },
  ]
  const tree = { people, families, places: ['Testigny'] }
  const list = (subject: object = {}, more: Partial<PrintInput> = {}, max?: number) => {
    const document: PrintedDocument = prepareAncestors(inputOf(tree, more), { kind: 'ancestors', personId: 1, ...subject }, max)
    if (document.kind !== 'ancestors') throw new Error('Mauvais document')
    return document
  }
  const numbers = (subject?: object) => list(subject).generations.map((one) => one.people.map(({ number }) => Number(number)))

  it('range les ancêtres par génération et par numéro', () => {
    const { title, subtitle, generations } = list()
    expect([title, subtitle]).toEqual(['Ascendance de P1 Fictif', '9 personnes, 4 générations'])
    expect(generations.map((one) => [one.title, one.count])).toEqual([
      ['Génération 1 : personne de départ', ''], ['Génération 2 : parents', '2 ancêtres connus sur 2'],
      ['Génération 3 : grands-parents', '4 ancêtres connus sur 4'], ['Génération 4 : arrière-grands-parents', '3 ancêtres connus sur 8'],
    ])
    expect(numbers()).toEqual([[1], [2, 3], [4, 5, 6, 7], [8, 12, 15]])
    expect(generationTitle(5)).toBe('Arrière-arrière-grands-parents')
  })

  it('donne naissance, mariage et métier, et ne répète pas un ancêtre présent deux fois', () => {
    const { generations: [, parents, , great], images } = list()
    expect(parents!.people[0]).toEqual({ number: '2', name: 'P2 Fictif', portrait: 'portrait-2', facts: [
      { label: 'Baptême', text: '3 mars 1802, Testigny' }, { label: 'Mariage', text: '1825, Testigny' }, { label: 'Métier', text: 'meunier' },
    ] })
    expect(parents!.people[1]!.facts).toEqual([])
    expect(great!.people[1]).toEqual({ number: '12', name: 'P8 Fictif', sameAs: '8', facts: [] })
    // Sans père connu, le mariage revient à la mère.
    expect(great!.people[2]).toMatchObject({ number: '15', facts: [{ label: 'Mariage', text: '1700' }] })
    expect(images).toHaveLength(1)
  })

  it('suit le côté et les générations demandés', () => {
    expect(numbers({ side: 'maternal' })).toEqual([[1], [3], [6, 7], [12, 15]])
    expect(numbers({ from: 2, to: 3 })).toEqual([[2, 3], [4, 5, 6, 7]])
    expect(list({ side: 'maternal' }).generations[2]!.count).toBe('2 ancêtres connus sur 2')
    // Sa première place est hors de la liste : elle est donnée en entier ici.
    expect(list({ side: 'maternal' }).generations[3]!.people[0]).not.toHaveProperty('sameAs')
    expect(() => list({ from: 9 })).toThrow('Aucun ancêtre')
  })

  it('respecte le contenu choisi et refuse une liste démesurée', () => {
    const bare = JSON.stringify(list({}, { contents: [] }))
    expect(bare).not.toMatch(/18\d\d|Testigny|meunier|portrait/)
    expect(() => list({}, {}, 5)).toThrow('10 lignes')
  })
})
