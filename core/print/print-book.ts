import { ancestorsOf, generationOf, keepsNumber, parentageOf, type AncestorFilter } from '../tree/ancestors.ts'
import { childrenOf } from '../tree/birth-order.ts'
import { relativesOf, shownParents, type CompactFamily, type CompactPerson, type TreeIndex } from '../tree/compact.ts'
import { descendantsOf, type Descendant } from '../tree/descendants.ts'
import { bloodLabel, descendantLabel, partnerLabel } from '../tree/kinship.ts'
import { pedigreeLabel } from '../text/labels.ts'
import { yearLabel } from '../dates/lifespan.ts'
import { groupSurnames } from '../statistics/name-statistics.ts'
import { displayName, ofPerson } from '../text/names.ts'
import { formatNumber, plural } from '../text/numbers.ts'
import type { Attachments, EventDetails, Media, PersonDetails } from '../tree/person-details.ts'
import { birthplaces } from '../statistics/place-statistics.ts'
import { generationTitle } from './print-ancestors.ts'
import type { DrawingSetup } from './print-drawing.ts'
import { plurals, prepareDrawing } from './print-lineage.ts'
import { SheetWriter, type PrintInput, type ReadDetails } from './print-sheet.ts'
import { PlaceTeller, tellCouple, tellLife, type StoryTools } from './print-story.ts'
import {
  breakable, HIDDEN_REMARK, PrintError, printTitle,
  type BookSubject, type PrintedBook, type PrintedBookChild, type PrintedCouple, type PrintedDocument, type PrintedDrawing, type PrintedEntry, type PrintedPerson, type PrintedRemark, type PrintedSource, type PrintedTale, type PrintImage,
} from './print.ts'
import { groupJobs, readFacts, selectPeople } from '../statistics/statistics.ts'

/**
 * Livre d'une branche : les ancêtres ou les descendants d'une personne, racontés génération par génération, avec leurs
 * photos et leurs actes. Chaque personne n'est racontée qu'une fois, et les autres pages y renvoient.
 */

/** Au-delà, le document demanderait trop de mémoire au serveur : voir docs/choix-techniques.md, lot 34. */
export const MAX_BOOK = 1000

/** Générations essayées pour le dessin d'ouverture, qui tient toujours sur une page. */
const DRAWN_GENERATIONS = 7
const COVER_PORTRAITS = 7
const HIGHLIGHTS = 8

const keyOf = (id: number) => `personne-${id}`
type Chapter = PrintedBook['chapters'][number]

class BookWriter {
  readonly tree: TreeIndex
  readonly sheets: SheetWriter
  readonly #read: ReadDetails
  readonly #max: number
  readonly #details = new Map<number, PersonDetails>()
  /** Personnes racontées, dans l'ordre du livre. */
  readonly told = new Set<number>()
  /** Personnes qui ont leur propre place : les autres pages y renvoient. */
  readonly #expected: ReadonlySet<number>
  readonly #numbers: ReadonlyMap<number, string>
  readonly #way: BookSubject['way']

  constructor(input: PrintInput, read: ReadDetails, way: BookSubject['way'], numbers: ReadonlyMap<number, string>, max: number) {
    this.tree = input.tree
    // Les numéros du livre partent de sa première personne : ceux de l'arbre s'y mêleraient.
    this.sheets = new SheetWriter({ ...input, rootId: null }, true)
    this.#read = read
    this.#way = way
    this.#max = max
    this.#numbers = numbers
    this.#expected = new Set(numbers.keys())
  }

  get #has() {
    return this.sheets.has
  }
  #detailsOf(id: number): PersonDetails {
    let details = this.#details.get(id)
    if (!details) {
      details = this.#read(id)
      if (!details) throw new PrintError('Cette personne n’est plus dans l’arbre.')
      this.#details.set(id, details)
    }
    return details
  }
  isHidden = (id: number) => this.tree.personOf.get(id)?.isHidden === true

  #tools(places: PlaceTeller): StoryTools {
    const id = this.#current
    const familyOf = (familyId: number) => (id === undefined ? [] : (this.tree.unions.get(id) ?? [])).find((family) => family.id === familyId)
    return {
      has: this.#has, places,
      refsOf: (event) => this.sheets.fact(event).refs,
      associate: (one) => this.sheets.associate(one),
      partnersOf: (familyId) => (familyOf(familyId)?.partners ?? []).filter((one) => one !== id).map(this.sheets.nameOf).join(' et '),
    }
  }
  /** Personne en cours de récit : son nom ne revient pas parmi ses conjoints. */
  #current: number | undefined

  #remarks(content: Attachments, label?: string): PrintedRemark[] {
    return this.sheets.about(content).map((note) => ({ ...note, ...(label && { label }) }))
  }
  #eventRemarks = (event: EventDetails): PrintedRemark[] =>
    this.sheets.notes(event).map((note) => ({ ...note, label: event.label }))

  number(id: number): { number?: string } {
    const number = this.#numbers.get(id)
    return number !== undefined && this.#has('sosa') ? { number } : {}
  }
  line = (person: CompactPerson, role?: string): PrintedPerson => this.sheets.line(person, role)

  /** Raconte une personne. `elsewhere` : unions racontées à côté. Les images rejoignent `media`. `isBesideParents` : ses parents sont juste au-dessus. */
  tale(id: number, elsewhere: ReadonlySet<number>, places: PlaceTeller, media: Media[], role?: string, isBesideParents = false): PrintedTale {
    const person = this.tree.personOf.get(id)!
    const base = { ...this.line(person, role), ...this.number(id), key: keyOf(id) }
    const nothing = { otherNames: [], parents: [], story: [], unions: [], links: [], notes: [] }
    if (person.isHidden) return { ...base, key: '', ...nothing }
    if (this.told.has(id)) return { ...base, key: '', sameAs: keyOf(id), ...nothing }
    this.told.add(id)
    if (this.told.size > this.#max) throw new PrintError(`Ce livre raconterait plus de ${plural(this.#max, 'personne')}. Choisis moins de générations ou un seul côté.`)

    const details = this.#detailsOf(id)
    if (details.isPartial) this.sheets.isPartial = true
    const portrait = this.sheets.portraitOf(person)
    const isHere = ({ familyId }: { familyId?: number }) => familyId === undefined || !elsewhere.has(familyId)
    const events = details.events.filter((event) => isHere(event) && this.sheets.isShown(event))
    this.#current = id
    const story = tellLife(person, events, this.#tools(places))
    const { otherNames, links, unions } = this.sheets.sheet({ ...details, events: [], unions: [], about: { notes: [], citations: [], media: [] } })
    const relatives = relativesOf(this.tree, id)
    const own = details.unions.filter(isHere)
    // La photo d'où vient le portrait ne revient pas en dessous.
    const isPortrait = ({ recordId }: Media) => portrait !== undefined && recordId === details.portrait?.recordId
    media.push(...details.about.media.filter((one) => !isPortrait(one)), ...events.flatMap((event) => event.media), ...own.flatMap((union) => union.media))
    return {
      ...base, ...(portrait && { portrait }), story, links,
      otherNames: otherNames.map(({ label, text }) => `${label} : ${text}`),
      parents: isBesideParents ? [] : shownParents(relatives.parents).flatMap(({ people }) => people.filter(({ person: one }) => !one.isHidden).map(({ person: one, pedigree }) => ({
        ...this.line(one, [bloodLabel(0, 1, one.sex), pedigreeLabel(pedigree)].filter(Boolean).join(', ')), ...(this.#expected.has(one.id) && { to: keyOf(one.id) }),
      }))),
      unions: unions.filter((_, rank) => !elsewhere.has(relatives.unions[rank]!.familyId)),
      notes: [
        ...this.#remarks(details.about), ...details.names.flatMap((name) => this.#remarks(name, 'Nom')),
        ...events.flatMap(this.#eventRemarks), ...own.flatMap((union) => this.#remarks(union, 'Union')),
      ],
    }
  }

  /** Raconte une union : le mariage, puis les enfants. */
  couple(family: CompactFamily, children: readonly number[], places: PlaceTeller, media: Media[], adopted: ReadonlySet<number> = new Set()): PrintedCouple {
    const known = family.partners.filter((id) => !this.isHidden(id) && this.tree.personOf.has(id))
    const sources = known.map((id) => this.#detailsOf(id))
    // Les événements et les notes de l'union sont dans la fiche de chacun : la première qui les donne suffit.
    const events = sources.map((one) => one.events.filter(({ familyId }) => familyId === family.id)).find((list) => list.length > 0) ?? []
    const about = sources.flatMap(({ unions }) => unions.filter(({ familyId }) => familyId === family.id))[0]
    this.#current = undefined
    const tools = this.#tools(places)
    media.push(...events.flatMap((event) => event.media), ...(about?.media ?? []))
    return {
      story: known.length === 0 ? [] : tellCouple(events, { isCouple: family.partners.length > 1, isUnmarried: family.isUnmarried }, tools),
      children: children.flatMap((id) => (this.tree.personOf.has(id) ? [this.child(id, places, media, adopted.has(id))] : [])),
      notes: [...events.flatMap(this.#eventRemarks), ...(about ? this.#remarks(about) : [])],
    }
  }

  /** Un renvoi si l'enfant a sa propre place dans le livre, sinon son histoire, tout de suite. */
  child(id: number, places: PlaceTeller, media: Media[], isAdopted: boolean): PrintedBookChild {
    const person = this.tree.personOf.get(id)!
    const role = [bloodLabel(1, 0, person.sex), isAdopted && 'par adoption'].filter(Boolean).join(', ')
    const line = { ...this.line(person, role), ...this.number(id) }
    if (person.isHidden) return line
    if (this.#expected.has(id) || this.told.has(id)) return { ...line, to: keyOf(id) }
    const isNarrated = this.#way === 'descendants' || this.#has('siblings')
    return isNarrated ? { ...line, tale: this.tale(id, new Set(), places, media, role, true) } : line
  }
}

/** Une entrée du livre. `write` y ajoute les images au fil du récit. */
function entryOf(writer: BookWriter, write: (places: PlaceTeller, media: Media[]) => Omit<PrintedEntry, 'photos'>): PrintedEntry {
  const media: Media[] = []
  const entry = write(new PlaceTeller(), media)
  const photos = new Map(writer.sheets.photos(media).map((photo) => [photo.key, photo]))
  return { ...entry, photos: [...photos.values()] }
}

/** Personne avec toutes ses unions, chacune avec le conjoint, le mariage et les enfants. */
function personEntry(writer: BookWriter, id: number, unions: { family: CompactFamily; children: readonly number[]; adopted?: ReadonlySet<number> }[], warnings: string[] = []): PrintedEntry {
  return entryOf(writer, (places, media) => {
    const elsewhere = new Set(unions.map(({ family }) => family.id))
    const heads = [writer.tale(id, elsewhere, places, media)]
    const couples = unions.map(({ family, children, adopted }): PrintedCouple => {
      const partnerId = family.partners.find((one) => one !== id && writer.tree.personOf.has(one))
      const partner = partnerId === undefined ? undefined : writer.tale(partnerId, elsewhere, places, media, partnerLabel(writer.tree.personOf.get(partnerId)?.sex))
      const title = partnerId === undefined ? 'Sans autre parent connu' : `Avec ${writer.sheets.nameOf(partnerId)}`
      return { ...writer.couple(family, children, places, media, adopted), ...(unions.length > 1 && { title: breakable(title) }), ...(partner && { partner }) }
    })
    return { heads, couples, warnings }
  })
}

const isWorthReading = ({ heads, couples }: PrintedEntry) => heads.some(({ key, sameAs }) => key !== '' || sameAs) || couples.some(({ partner }) => partner?.key)
const chapterOf = (title: string, detail: string, entries: PrintedEntry[]): Chapter[] => {
  const kept = entries.filter(isWorthReading)
  return kept.length > 0 ? [{ title, detail, entries: kept }] : []
}

/** « Ses grands-parents » */
const his = (title: string) => `Ses ${title.toLowerCase()}`

function ancestorChapters(input: PrintInput, subject: BookSubject, read: ReadDetails, max: number) {
  const { tree } = input
  const filter: AncestorFilter = { side: subject.side, to: subject.to }
  const { numbers, uncertain } = ancestorsOf(tree, subject.personId)
  const places = [...numbers].flatMap(([id, list]) => list.filter((sosa) => keepsNumber(sosa, filter)).map((sosa) => ({ id, sosa }))).sort((a, b) => (a.sosa < b.sosa ? -1 : 1))
  const first = new Map(places.toReversed().map(({ id, sosa }) => [id, formatNumber(sosa)]))
  const at = new Map(places.map(({ id, sosa }) => [sosa, id]))
  const writer = new BookWriter(input, read, 'ancestors', first, max)
  const start = tree.personOf.get(subject.personId)!
  const chapters = chapterOf(breakable(displayName(start)), '', [
    personEntry(writer, start.id, (tree.unions.get(start.id) ?? []).map((family) => ({ family, children: childrenOf(tree, family) }))),
  ])
  for (const [generation, list] of Map.groupBy(places, ({ sosa }) => generationOf(sosa))) {
    if (generation === 1) continue
    const seen = new Set<number>()
    const entries = [...new Set(list.map(({ sosa }) => sosa / 2n))].flatMap((sosa) => {
      const child = at.get(sosa)!
      const parentage = parentageOf(tree, child)!
      const parents = [at.get(sosa * 2n), at.get(sosa * 2n + 1n)].filter((id) => id !== undefined)
      // Une même famille, atteinte par deux branches dans la même génération, n'a qu'une entrée.
      if (seen.has(parentage.family.id)) return []
      seen.add(parentage.family.id)
      const { family } = parentage
      return [entryOf(writer, (tellers, media) => {
        const isRepeated = parents.every((id) => writer.told.has(id))
        const elsewhere = new Set([family.id])
        const heads = parents.map((id) => writer.tale(id, elsewhere, tellers, media))
        const couples = isRepeated ? [] : [writer.couple(family, childrenOf(tree, family), tellers, media)]
        return { heads, couples, warnings: uncertain.has(child) ? [breakable(`Filiation incertaine : rien ne prouve encore que ce sont les parents ${ofPerson(displayName(tree.personOf.get(child)))}.`)] : [] }
      })]
    })
    // Un seul côté compte la moitié des places possibles.
    const possible = 2n ** BigInt(generation - 1) / (subject.side ? 2n : 1n)
    chapters.push(...chapterOf(his(generationTitle(generation)), `Génération ${generation}, ${plural(list.length, 'ancêtre connu', 'ancêtres connus')} sur ${formatNumber(possible)}`, entries))
  }
  return { writer, chapters, last: Math.max(...places.map(({ sosa }) => generationOf(sosa))) }
}

function descendantChapters(input: PrintInput, subject: BookSubject, read: ReadDetails, max: number) {
  const { tree } = input
  const last = subject.to ?? Infinity
  const places = descendantsOf(tree, subject.personId)!.places.filter(({ generation }) => generation <= last)
  /** Celles qui ont leur entrée : une seule fois chacune, et pas un enfant seulement adopté. */
  const own = places.filter(({ number, firstNumber }) => number !== undefined && firstNumber === undefined)
  const writer = new BookWriter(input, read, 'descendants', new Map(own.map(({ id, number }) => [id, number!])), max)
  const chapters: Chapter[] = []
  for (const [generation, list] of Map.groupBy(own, (one) => one.generation)) {
    const entries = list.map(({ id, unions, filiation }: Descendant) => personEntry(
      writer, id,
      unions.map(({ family, children }) => ({
        family, children: generation < last ? children.map((one) => one.id) : [],
        adopted: new Set(children.filter((one) => one.filiation === 'adoptive').map((one) => one.id)),
      })),
      filiation === 'possible' ? ['Filiation incertaine : rien ne prouve encore qui sont ses parents.'] : [],
    ))
    const title = generation === 1 ? displayName(tree.personOf.get(subject.personId)) : his(plurals(descendantLabel(generation - 1)))
    chapters.push(...chapterOf(breakable(title), generation === 1 ? '' : `Génération ${generation}, ${plural(list.length, 'personne')}`, entries))
  }
  return { writer, chapters, last: Math.max(...own.map(({ generation }) => generation)) }
}

/** Le plus de générations qui tiennent sur une page. undefined si même deux n'y tiennent pas. */
function openingDrawing(input: PrintInput, { personId, way, side }: BookSubject, last: number, setup: DrawingSetup): { drawing: PrintedDrawing; images: PrintImage[] } | undefined {
  for (let to = Math.min(last, DRAWN_GENERATIONS); to > 1; to--) {
    try {
      const document = prepareDrawing(
        { ...input, contents: input.contents.filter((one) => one !== 'siblings') },
        way === 'ancestors' ? { kind: 'wheel', personId, to, ...(side && { side }) } : { kind: 'descent', personId, to }, { ...setup, isInBook: true },
      )
      if (document.kind === 'drawing' && document.drawing.pages.length === 1) return { drawing: document.drawing, images: document.images }
    } catch (error) {
      if (!(error instanceof PrintError)) throw error
    }
  }
  return undefined
}

function summaryOf({ tree, sheets, told }: BookWriter, generations: number): Pick<PrintedBook, 'figures' | 'highlights'> {
  const selection = selectPeople(readFacts(tree), { place: '' }, (id) => told.has(id))
  const people = [...told].map((id) => tree.personOf.get(id)!)
  const towns = birthplaces(selection)
  const oldest = people.flatMap(({ birth, death }) => [birth, death]).flatMap((event) => {
    const moment = selection.facts.moment(event)
    const label = event?.date && yearLabel(event.date)
    return moment && label ? [{ day: moment.day, label }] : []
  }).reduce<{ day: number; label: string } | undefined>((best, one) => (best && best.day <= one.day ? best : one), undefined)
  const figures = [
    { value: formatNumber(told.size), label: told.size < 2 ? 'personne racontée' : 'personnes racontées' },
    { value: formatNumber(generations), label: generations < 2 ? 'génération' : 'générations' },
    ...(oldest && sheets.has('dates') ? [{ value: oldest.label, label: 'la date la plus ancienne' }] : []),
    ...(towns.length > 0 && sheets.has('places') ? [{ value: formatNumber(towns.length), label: towns.length < 2 ? 'lieu de naissance' : 'lieux de naissance' }] : []),
  ]
  const top = (label: string, groups: readonly { label: string; ids: readonly number[] }[]) =>
    groups.length > 0 ? [{ label, items: groups.slice(0, HIGHLIGHTS).map((one) => breakable(`${one.label} (${formatNumber(one.ids.length)})`)) }] : []
  return {
    figures,
    highlights: [
      ...top('Les noms les plus portés', groupSurnames(selection)),
      ...(sheets.has('jobs') ? top('Les métiers', groupJobs(selection)) : []),
      ...(sheets.has('places') ? top('Les lieux de naissance', towns) : []),
    ],
  }
}

/** Personnes racontées, par nom de famille puis par prénom. */
function indexOf({ tree, told, sheets }: BookWriter): PrintedBook['index'] {
  const compare = new Intl.Collator('fr').compare
  const people = [...told].map((id) => tree.personOf.get(id)!)
  return [...Map.groupBy(people, ({ surname }) => surname.trim() || 'Nom inconnu')]
    .sort(([a], [b]) => compare(a, b))
    .map(([surname, list]) => ({
      surname: breakable(surname),
      people: list.toSorted((a, b) => compare(a.given, b.given) || compare(a.life ?? '', b.life ?? '')).map((one) => ({
        name: breakable(one.given.trim() || 'Prénom inconnu'), ...(one.life && sheets.has('dates') && { life: one.life }), to: keyOf(one.id),
      })),
    }))
}

/** Un registre cité à plusieurs vues garde son image et son texte une seule fois, à la première. */
function withoutRepeats(sources: readonly PrintedSource[]): PrintedSource[] {
  const first = new Map<string, number>()
  return sources.map(({ texts, pictures, ...source }) => {
    const isNew = (content: string) => !first.has(content)
    const kept = { texts: texts?.filter(isNew) ?? [], pictures: pictures?.filter(isNew) ?? [] }
    const sameAs = [...(pictures ?? []), ...(texts ?? [])].map((content) => first.get(content)).find((number) => number !== undefined)
    for (const content of [...kept.texts, ...kept.pictures]) first.set(content, source.number)
    return { ...source, ...(kept.texts.length > 0 && { texts: kept.texts }), ...(kept.pictures.length > 0 && { pictures: kept.pictures }), ...(sameAs !== undefined && { sameAs }) }
  })
}

const NUMBERING = {
  ancestors: 'Chaque ancêtre porte un numéro. Le père a le double du numéro de son enfant, et la mère un de plus : les parents du numéro 4 sont les numéros 8 et 9.',
  descendants: 'Chaque descendant porte un numéro, qui dit d’où il vient : 1.2.3 est le troisième enfant du deuxième enfant du numéro 1.',
}
const SIDES = { paternal: 'côté paternel', maternal: 'côté maternel' }

export function prepareBook(input: PrintInput, subject: BookSubject, read: ReadDetails, setup: DrawingSetup, max = MAX_BOOK): PrintedDocument {
  const person = input.tree.personOf.get(subject.personId)
  if (!person) throw new PrintError('Cette personne n’est plus dans l’arbre.')
  const { writer, chapters, last } = (subject.way === 'ancestors' ? ancestorChapters : descendantChapters)(input, subject, read, max)
  if (writer.told.size === 0) throw new PrintError('Toutes les personnes de cette branche sont masquées : il n’y a rien à raconter.')
  const { sheets, told, tree } = writer

  const portraits = [...told].flatMap((id) => sheets.portraitOf(tree.personOf.get(id)) ?? []).slice(0, COVER_PORTRAITS)
  // Le noir et blanc n'a pas de couleur à montrer : prepareDrawing le sait.
  const opening = openingDrawing(input, subject, last, setup)
  const images = new Map([...sheets.images, ...(opening?.images ?? [])].map((image) => [image.key, image]))
  // Si tout ne tient pas dans le document, les photos passent avant les actes.
  const acts = new Set(sheets.sources.flatMap(({ pictures = [] }) => pictures))
  const photos = new Set(chapters.flatMap(({ entries }) => entries.flatMap((entry) => entry.photos.map(({ key }) => key))))
  const isAct = ({ key }: PrintImage) => Number(acts.has(key) && !photos.has(key))
  const title = printTitle(tree, subject)!
  return {
    kind: 'book', title: breakable(title),
    subtitle: [plural(told.size, 'personne'), plural(last, 'génération'), subject.side && SIDES[subject.side]].filter(Boolean).join(', '),
    sources: withoutRepeats(sheets.sources), images: [...images.values()].sort((a, b) => isAct(a) - isAct(b)),
    book: {
      portraits, chapters, ...summaryOf(writer, last), index: indexOf(writer),
      preface: (subject.preface ?? '').split(/\n+/).map((line) => breakable(line.trim())).filter(Boolean),
      ...(sheets.has('sosa') && { numbering: NUMBERING[subject.way] }), ...(opening && { drawing: opening.drawing }),
    },
    ...(sheets.isPartial && { remark: HIDDEN_REMARK }),
  }
}
