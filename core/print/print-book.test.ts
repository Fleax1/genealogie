import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import type { EventDetails, Media, PersonDetails } from '../tree/person-details.ts'
import { prepareBook } from './print-book.ts'
import type { PrintInput } from './print-sheet.ts'
import { PRINT_CONTENTS, printFileName, printTitle, readPrintRequest, type BookSubject, type PrintedTale } from './print.ts'

const nothing = { notes: [], citations: [], media: [] }
const image = (recordId: number, title = 'image'): Media => ({ recordId, position: 0, title, kind: 'image', state: 'stored' })
const event = (tag: string, label: string, more: Partial<EventDetails> = {}): EventDetails => ({ tag, label, associates: [], ...nothing, ...more })
const person = (id: number, given: string, sex: string, more: Partial<CompactPerson> = {}): CompactPerson => ({ id, given, surname: 'Fictif', sex, ...more })

/** Jean (1), ses parents Pierre et Anne, sa sœur Zoé, sa femme Rose, leurs enfants Luc et Paul, et Louis, père de Pierre. */
const people = [
  person(1, 'Jean', 'M', { portrait: '/p', life: '1832 – 1901', birth: { date: '1832', place: 0 } }), person(2, 'Pierre', 'M', { birth: { date: '1801' }, job: 'meunier' }), person(3, 'Anne', 'F', { surname: 'Modèle' }),
  person(4, 'Zoé', 'F'), person(5, 'Rose', 'F', { surname: 'Exemple' }), person(6, 'Luc', 'M'), person(7, 'Paul', 'M'), person(8, 'Louis', 'M', { birth: { date: 'ABT 1770' } }),
]
const families: CompactFamily[] = [
  { id: 20, partners: [2, 3], children: [1, 4] }, { id: 21, partners: [1, 5], children: [6, 7] }, { id: 22, partners: [8], children: [2] },
]
const wedding = event('MARR', 'Mariage', { date: '1828', familyId: 20, notes: [{ text: 'Un beau jour', citations: [] }] })
const register = { title: 'Registre fictif', text: 'L’an mil huit cent trente-deux', notes: [], media: [image(90), { ...image(91), kind: 'pdf' as const }] }
const extra: Record<number, Partial<PersonDetails>> = {
  1: { events: [event('BIRT', 'Naissance', { date: '1832', place: 'Testigny', citations: [register] })], about: { ...nothing, notes: [{ text: 'Il aimait la pêche', citations: [] }], media: [image(80, 'Jean au moulin')] } },
  2: { events: [wedding] }, 3: { events: [wedding] }, 4: { events: [event('BIRT', 'Naissance', { date: '1834', media: [image(81, 'Zoé')] })] },
}
const read = (id: number): PersonDetails => ({ id, names: [{ text: '', ...nothing }], events: [], about: nothing, unions: [], associates: [], appearances: [], ...extra[id] })
const setup = { paper: 'a4' as const, theme: 'sober' as const, textSize: 'normal' as const, ruler: (text: string) => text.length * 0.5, tree: 'Arbre', day: 'aujourd’hui' }

const make = (subject: Partial<BookSubject> = {}, more: Partial<PrintInput> & { people?: CompactPerson[]; families?: CompactFamily[] } = {}, max?: number) => {
  const input: PrintInput = { tree: indexTree({ importedAt: 1, places: ['Testigny'], people: more.people ?? people, families: more.families ?? families }), rootId: 1, contents: more.contents ?? PRINT_CONTENTS }
  const document = prepareBook(input, { kind: 'book', personId: 1, way: 'ancestors', ...subject }, read, setup, max)
  if (document.kind !== 'book') throw new Error('Mauvais document')
  return document
}
type Book = ReturnType<typeof make>['book']
const entriesOf = (book: Book) => book.chapters.flatMap(({ entries }) => entries)
const talesOf = (book: Book): PrintedTale[] => entriesOf(book).flatMap(({ heads, couples }) => [...heads, ...couples.flatMap(({ partner, children }) => [...(partner ? [partner] : []), ...children.flatMap(({ tale }) => tale ?? [])])])
const names = (list: readonly { name: string }[]) => list.map(({ name }) => name)

describe('livre des ancêtres', () => {
  it('raconte chaque génération, du couple aux frères et sœurs, chacun une seule fois', () => {
    const { title, subtitle, book } = make()
    expect([title, subtitle]).toEqual(['Les ancêtres de Jean Fictif', '8 personnes, 3 générations'])
    expect(book.chapters.map(({ title: one, detail }) => [one, detail])).toEqual([
      ['Jean Fictif', ''], ['Ses parents', 'Génération 2, 2 ancêtres connus sur 2'], ['Ses grands-parents', 'Génération 3, 1 ancêtre connu sur 4'],
    ])
    const [first, parents] = entriesOf(book)
    expect(first!.couples[0]!.partner?.name).toBe('Rose Exemple')
    expect(names(first!.couples[0]!.children)).toEqual(['Luc Fictif', 'Paul Fictif'])
    expect(parents!.heads.map(({ name, number }) => [name, number])).toEqual([['Pierre Fictif', '2'], ['Anne Modèle', '3']])
    // Jean a sa page, Zoé est racontée ici.
    expect(parents!.couples[0]!.children.map(({ to, tale }) => [to, tale?.story[0]?.text])).toEqual([['personne-1', undefined], [undefined, 'Zoé naît en 1834.']])
    const keys = talesOf(book).filter(({ sameAs }) => !sameAs).map(({ key }) => key)
    expect(keys.toSorted()).toEqual(people.map(({ id }) => `personne-${id}`))
  })
  it('dit le mariage une fois, chez le couple, avec sa note', () => {
    const [, { heads, couples }] = entriesOf(make().book) as [unknown, ReturnType<typeof entriesOf>[number]]
    expect(couples[0]!.story).toEqual([{ text: 'Leur mariage a lieu en 1828.', refs: [] }])
    expect(couples[0]!.notes).toEqual([{ text: 'Un beau jour', refs: [], label: 'Mariage' }])
    expect(JSON.stringify(heads)).not.toContain('1828')
  })
  it('réunit photos et actes, et place les photos d’abord', () => {
    const { book, sources, images } = make()
    expect(entriesOf(book)[0]!.photos).toEqual([{ key: 'media-80-0', caption: 'Jean au moulin' }])
    expect(entriesOf(book)[1]!.photos).toEqual([{ key: 'media-81-0', caption: 'Zoé' }])
    expect(sources).toEqual([{ number: 1, title: 'Registre fictif', detail: '', texts: ['L’an mil huit cent trente-deux'], pictures: ['media-90-0'], hasPdf: true }])
    expect(images.map(({ key }) => key).at(-1)).toBe('media-90-0')
    expect(book.portraits).toEqual(['portrait-1'])
    expect(make({}, { contents: PRINT_CONTENTS.filter((one) => one !== 'acts') }).sources).toEqual([{ number: 1, title: 'Registre fictif', detail: '' }])
  })
  it('ne répète ni la photo du portrait, ni l’image d’un registre cité deux fois', () => {
    const before = [extra[1], extra[5]]
    extra[1] = { ...extra[1], portrait: { recordId: 80 } }
    extra[5] = { events: [event('BIRT', 'Naissance', { date: '1835', citations: [{ ...register, page: 'vue 4' }] })] }
    const { book, sources } = make()
    ;[extra[1], extra[5]] = before as [Partial<PersonDetails>, Partial<PersonDetails>]
    expect(entriesOf(book)[0]!.photos).toEqual([])
    expect(sources[1]).toEqual({ number: 2, title: 'Registre fictif', detail: 'vue 4', sameAs: 1, hasPdf: true })
  })
  it('donne les chiffres, le dessin d’ouverture et l’index', () => {
    const { book } = make()
    expect(book.figures).toEqual([
      { value: '8', label: 'personnes racontées' }, { value: '3', label: 'générations' }, { value: 'vers 1770', label: 'la date la plus ancienne' }, { value: '1', label: 'lieu de naissance' },
    ])
    expect(book.highlights[1]).toEqual({ label: 'Les métiers', items: ['Meunier (1)'] })
    expect(book.drawing?.pages).toHaveLength(1)
    expect(JSON.stringify(book.drawing)).not.toContain('Page 1')
    expect(book.index.map(({ surname }) => surname)).toEqual(['Exemple', 'Fictif', 'Modèle'])
    expect(book.index[1]!.people[0]).toEqual({ name: 'Jean', life: '1832 – 1901', to: 'personne-1' })
  })
  it('suit le côté, les générations et ce qui est coché', () => {
    expect(names(talesOf(make({ side: 'maternal' }).book))).not.toContain('Pierre Fictif')
    expect(make({ to: 1 }).book.chapters).toHaveLength(1)
    const plain = make({}, { contents: [] })
    expect(names(talesOf(plain.book))).toEqual(['Jean Fictif', 'Rose Exemple', 'Pierre Fictif', 'Anne Modèle', 'Louis Fictif'])
    expect(plain.images).toEqual([])
    // Le dessin est fait de nombres : son texte est vérifié avec lui.
    expect(JSON.stringify({ ...plain, book: { ...plain.book, drawing: undefined } })).not.toMatch(/18\d\d|Testigny|meunier|pêche|Registre|"number"/)
  })
  it('renvoie à la première page un ancêtre présent sur deux branches', () => {
    const cousins = [...people, person(9, 'Marie', 'F')]
    const { book } = make({}, { people: cousins, families: [...families, { id: 23, partners: [8, 9], children: [3] }] })
    expect(talesOf(book).filter(({ sameAs }) => sameAs).map(({ name, sameAs }) => [name, sameAs])).toEqual([['Louis Fictif', 'personne-8']])
    // La même famille aux deux places n'a qu'une entrée.
    const twins = make({}, { families: [{ ...families[0]! }, families[1]!, { id: 22, partners: [8], children: [2, 3] }] })
    expect(twins.book.chapters[2]!.entries).toHaveLength(1)
  })
  it('signale une filiation incertaine, et refuse un livre démesuré', () => {
    const doubtful = make({}, { families: [{ ...families[0]!, pedigrees: { 1: 'CHALLENGED' } }, ...families.slice(1)] })
    expect(entriesOf(doubtful.book)[1]!.warnings[0]).toContain('les parents de Jean Fictif')
    expect(() => make({}, {}, 3)).toThrow('plus de 3 personnes')
    expect(() => make({ personId: 99 })).toThrow('plus dans l’arbre')
  })
  it('ne dit rien d’une personne masquée', () => {
    const hide = (...ids: number[]) => people.map((one) => (ids.includes(one.id) ? { id: one.id, given: 'Personne vivante', surname: '', isHidden: true as const } : one))
    const { title, book } = make({}, { people: hide(1, 6, 7) })
    expect(title).toBe('Livre de famille')
    expect(JSON.stringify(book)).not.toMatch(/Jean|Luc|Paul|pêche/)
    // Rose, seule visible de son couple, reste racontée.
    expect(names(talesOf(book))).toContain('Rose Exemple')
    expect(() => make({}, { people: hide(...people.map(({ id }) => id)) })).toThrow('masquées')
  })
})

describe('livre des descendants', () => {
  it('suit les numéros, les conjoints et les unions', () => {
    const again = [...families, { id: 24, partners: [2, 5], children: [] }]
    const { title, book } = make({ personId: 8, way: 'descendants' }, { families: again })
    expect(title).toBe('Les descendants de Louis Fictif')
    expect(book.chapters.map((one) => one.title)).toEqual(['Louis Fictif', 'Ses enfants', 'Ses petits-enfants', 'Ses arrière-petits-enfants'])
    const [louis, pierre] = entriesOf(book)
    expect(louis!.couples[0]!.children).toEqual([expect.objectContaining({ name: 'Pierre Fictif', number: '1.1', to: 'personne-2' })])
    expect(pierre!.couples.map((one) => one.title)).toEqual(['Avec Anne Modèle', 'Avec Rose Exemple'])
    expect(pierre!.heads[0]!.parents).toEqual([{ name: 'Louis Fictif', role: 'Père', to: 'personne-8' }])
    expect(make({ personId: 8, way: 'descendants', to: 2 }).book.chapters).toHaveLength(2)
  })
  it('raconte sur place un enfant adopté', () => {
    const { book } = make({ way: 'descendants' }, { families: [families[0]!, { ...families[1]!, pedigrees: { 7: 'ADOPTED' } }] })
    expect(entriesOf(book)[0]!.couples[0]!.children.map(({ role, to, tale }) => [role, to, tale?.name])).toEqual([['Fils', 'personne-6', undefined], ['Fils, par adoption', undefined, 'Paul Fictif']])
  })
})

describe('demande d’un livre', () => {
  const ask = (subject: object, more: object = {}) => readPrintRequest({ paper: 'a4', textSize: 'normal', contents: [], subject: { kind: 'book', personId: 1, way: 'ancestors', ...subject }, ...more })?.subject
  it('garde ce qui est prévu et refuse le reste', () => {
    expect(ask({ side: 'paternal', to: 4, title: ' Nos racines ', preface: ' ', hidesLiving: true, extra: 1 })).toEqual({ kind: 'book', personId: 1, way: 'ancestors', side: 'paternal', to: 4, title: 'Nos racines', hidesLiving: true })
    for (const wrong of [{ way: 'cousins' }, { to: 0 }, { side: 'nord' }, { way: 'descendants', side: 'paternal' }, { title: 'x'.repeat(200) }, { preface: 3 }]) expect(ask(wrong)).toBeUndefined()
    expect(ask({}, { paper: 'a3' })).toBeUndefined()
  })
  it('nomme le fichier d’après le titre', () => {
    const tree = indexTree({ importedAt: 1, people, families })
    const nameOf = (title?: string) => printFileName('book', printTitle(tree, { kind: 'book', personId: 1, way: 'ancestors', ...(title && { title }) })!)
    expect([nameOf(), nameOf('Nos racines')]).toEqual(['Les ancêtres de Jean Fictif.pdf', 'Nos racines.pdf'])
  })
})
