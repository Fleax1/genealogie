import { ancestorsOf, formatSosa, type Ancestors } from '../tree/ancestors.ts'
import { isWebAddress } from '../edit/acts.ts'
import { childrenOf } from '../tree/birth-order.ts'
import { relativesOf, shownParents, type CompactEvent, type CompactPerson, type TreeIndex } from '../tree/compact.ts'
import { formatAge, formatDate } from '../dates/date-format.ts'
import { adoptedLabel, bloodLabel, halfSiblingLabel, lowerFirst, partnerLabel } from '../tree/kinship.ts'
import { eventLabel, lifeLabel, pedigreeLabel } from '../text/labels.ts'
import { displayName } from '../text/names.ts'
import type { Associate, Attachments, Citation, EventDetails, Media, PersonDetails } from '../tree/person-details.ts'
import {
  breakable, findUnion, HIDDEN_REMARK, HIDDEN_SUBJECT, PrintError, printTitle,
  type PrintContent, type PrintedChild, type PrintedDocument, type PrintedFact, type PrintedNote, type PrintedPerson, type PrintedSheet, type PrintedSource, type PrintImage, type PrintSubject,
} from './print.ts'

export interface PrintInput {
  tree: TreeIndex
  /** Individu racine de l'arbre, d'où partent les numéros Sosa. */
  rootId: number | null
  contents: readonly PrintContent[]
}
/** Fiche complète d'une personne, avec les droits de celle qui imprime. */
export type ReadDetails = (personId: number) => PersonDetails | undefined

const isPrintable = ({ kind, state }: Media) => kind === 'image' && state === 'stored'
export const upperFirst = (text: string) => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1)

/** « Baptême », « 3 mars 1802, Rouen ». undefined s'il ne reste rien à dire. */
export function compactFact({ places }: TreeIndex, label: string, event: CompactEvent | undefined, has: (content: PrintContent) => boolean): { label: string; text: string } | undefined {
  if (!event) return undefined
  const date = has('dates') ? (event.date ? formatDate(event.date) : event.phrase) : undefined
  const place = has('places') && event.place !== undefined ? places[event.place] : undefined
  const text = [date, place].filter(Boolean).join(', ')
  return text ? { label: event.tag ? eventLabel(event.tag) : label, text: breakable(text) } : undefined
}

/** Prépare ce qui est dit d'une personne : ce qui est coché, les sources numérotées une seule fois, les images à chercher. */
export class SheetWriter {
  readonly #input: PrintInput
  readonly #ancestors: Ancestors | undefined
  readonly #sources = new Map<string, PrintedSource>()
  readonly images: PrintImage[] = []
  readonly #hasActs: boolean
  isPartial = false

  /** `hasActs` : chaque source porte aussi l'image et le texte de son acte, s'ils sont cochés. */
  constructor(input: PrintInput, hasActs = false) {
    this.#input = input
    this.#hasActs = hasActs && input.contents.includes('acts')
    this.#ancestors = input.rootId === null || !this.has('sosa') ? undefined : ancestorsOf(input.tree, input.rootId)
  }

  has = (content: PrintContent) => this.#input.contents.includes(content)

  get sources(): PrintedSource[] {
    return [...this.#sources.values()]
  }

  line(person: CompactPerson | undefined, role?: string): PrintedPerson {
    const sosa = person && formatSosa(this.#ancestors?.numbers.get(person.id))
    return { name: breakable(displayName(person)), ...(role && { role }), ...(person?.life && this.has('dates') && { life: person.life }), ...(sosa && { sosa }) }
  }
  nameOf = (id: number) => displayName(this.#input.tree.personOf.get(id))

  #image(image: PrintImage): string {
    if (!this.images.some(({ key }) => key === image.key)) this.images.push(image)
    return image.key
  }
  portraitOf(person: CompactPerson | undefined): string | undefined {
    return this.has('photos') && person?.portrait ? this.#image({ key: `portrait-${person.id}`, kind: 'portrait', personId: person.id }) : undefined
  }
  photos(media: readonly Media[]): { key: string; caption: string }[] {
    if (!this.has('photos')) return []
    return media.filter(isPrintable).map((one) => ({ key: this.#mediaKey(one), caption: breakable(one.caption ?? one.title) }))
  }
  #mediaKey = ({ recordId, position }: Media) => this.#image({ key: `media-${recordId}-${position}`, kind: 'media', recordId, position })

  /** Une même source, à la même page, ne prend qu'un numéro. */
  refs(citations: readonly Citation[]): number[] {
    if (!this.has('sources')) return []
    const numbers = citations.map(({ title, page, author, publication, repository, register, view, link, text, media }) => {
      const detail = [page, author, publication, repository, register && `registre ${register}`, view && `vue ${view}`].filter(Boolean).join(', ')
      const key = JSON.stringify([title, detail, link])
      let source = this.#sources.get(key)
      if (!source) {
        source = { number: this.#sources.size + 1, title: breakable(title), detail: breakable(detail), ...(link && isWebAddress(link) && { link: breakable(link) }) }
        this.#sources.set(key, source)
      }
      if (this.#hasActs) {
        // Deux citations du même acte peuvent en donner chacune une partie.
        const texts = new Set([...(source.texts ?? []), ...(text ? [breakable(text)] : [])])
        const pictures = new Set([...(source.pictures ?? []), ...media.filter(isPrintable).map((one) => this.#mediaKey(one))])
        if (media.some(({ kind, state }) => kind === 'pdf' && state === 'stored')) source.hasPdf = true
        if (texts.size > 0) source.texts = [...texts]
        if (pictures.size > 0) source.pictures = [...pictures]
      }
      return source.number
    })
    return [...new Set(numbers)].sort((a, b) => a - b)
  }
  notes({ notes }: Pick<Attachments, 'notes'>): PrintedNote[] {
    return this.has('notes') ? notes.map(({ text, citations }) => ({ text: breakable(text), refs: this.refs(citations) })) : []
  }
  /** Notes et sources d'une fiche ou d'une union. */
  about(content: Attachments): PrintedNote[] {
    const refs = this.refs(content.citations)
    return [...this.notes(content), ...(refs.length > 0 ? [{ text: 'Sources de la fiche', refs }] : [])]
  }

  /** undefined si le fichier ne dit pas de qui il s'agit. */
  associate({ role, personId, name, life }: Associate): string | undefined {
    const person = personId === undefined ? undefined : this.#input.tree.personOf.get(personId)
    const who = [person && displayName(person), name].filter(Boolean).join(' ')
    if (!who) return undefined
    const state = life && (life === 'dead' && person?.sex === 'F' ? 'décédée' : lifeLabel(life))
    return breakable(`${role} : ${[who, state].filter(Boolean).join(', ')}`)
  }

  fact(event: EventDetails, partnerIds: readonly number[] = []): PrintedFact {
    const date = [event.date && formatDate(event.date), event.datePhrase && (event.date ? `(${event.datePhrase})` : event.datePhrase)].filter(Boolean).join(' ')
    const own = this.refs(event.citations)
    const notes = this.notes(event)
    const refs = [...new Set([...own, ...notes.flatMap((note) => note.refs)])].sort((a, b) => a - b)
    const isBare = !date && !event.place && !event.value && this.has('dates') && this.has('places')
    return {
      label: `${event.label}${event.isOther ? ' (autre version)' : ''}`,
      ...(event.value && { value: breakable(event.value) }),
      ...(date && this.has('dates') && { date: breakable(upperFirst(date)) }),
      lines: [
        ...(partnerIds.length > 0 ? [`Avec ${partnerIds.map(this.nameOf).join(' et ')}`] : []),
        ...(this.has('places') ? [event.place, event.address?.replaceAll('\n', ', ')] : []),
        isBare ? 'Date et lieu inconnus' : undefined,
        event.age && this.has('dates') ? `Âge : ${formatAge(event.age)}` : undefined,
        event.cause && `Cause : ${event.cause}`,
        ...event.associates.map((one) => this.associate(one)),
      ].flatMap((line) => (line ? [breakable(line)] : [])),
      notes: notes.map(({ text }) => text),
      refs,
    }
  }
  /** Un métier se décoche à part. Un simple « a eu lieu », sans rien d'autre, reste : le décès d'une personne en est un. */
  isShown = ({ tag }: EventDetails) => tag !== 'OCCU' || this.has('jobs')

  /** `withoutUnion` : cette union est donnée ailleurs dans le document. */
  sheet(details: PersonDetails, withoutUnion?: number): PrintedSheet {
    const { tree } = this.#input
    const { id, names, events, about, unions, associates, appearances, isPartial } = details
    const person = tree.personOf.get(id)
    if (isPartial) this.isPartial = true
    const relatives = relativesOf(tree, id)
    const partnersOf = (familyId: number | undefined) => (tree.unions.get(id) ?? []).find((family) => family.id === familyId)?.partners.filter((one) => one !== id) ?? []
    const isElsewhere = (familyId: number | undefined) => familyId !== undefined && familyId === withoutUnion
    const portrait = this.portraitOf(person)
    // Le nom principal est déjà le titre : il ne revient que s'il apporte un surnom ou un type.
    const otherNames = names.flatMap(({ text, label, nickname }, rank) =>
      rank > 0 || label || nickname ? [{ label: label ?? 'Nom', text: breakable(nickname ? `${text}, dit « ${nickname} »` : text) }] : [])
    return {
      ...this.line(person),
      ...(portrait && { portrait }),
      otherNames,
      parents: shownParents(relatives.parents).flatMap(({ people }) =>
        people.map(({ person: one, pedigree }) => this.line(one, [bloodLabel(0, 1, one.sex), pedigreeLabel(pedigree)].filter(Boolean).join(', ')))),
      facts: events.filter((event) => this.isShown(event) && !isElsewhere(event.familyId)).map((event) => this.fact(event, partnersOf(event.familyId))),
      unions: relatives.unions.filter(({ familyId }) => !isElsewhere(familyId)).map(({ partners, children, adoptions }) => ({
        title: breakable(partners.length > 0 ? `Avec ${partners.map((one) => [displayName(one), this.has('dates') && one.life && `(${one.life})`].filter(Boolean).join(' ')).join(' et ')}` : 'Sans autre parent connu'),
        children: children.map((one) => this.line(one, [bloodLabel(1, 0, one.sex), adoptedLabel(one.sex, adoptions?.[one.id], id)].filter(Boolean).join(', '))),
      })),
      siblings: [
        ...relatives.siblings.map((one) => this.line(one, bloodLabel(1, 1, one.sex))),
        ...relatives.halfSiblings.map((one) => this.line(one, halfSiblingLabel(one.sex))),
      ],
      links: [
        ...associates.flatMap((one) => this.associate(one) ?? []),
        ...appearances.map(({ personIds, role, event, date }) =>
          breakable(`Citation dans la fiche de ${personIds.map(this.nameOf).join(' et ')} (${[lowerFirst(role), event && lowerFirst(event), date && this.has('dates') && formatDate(date)].filter(Boolean).join(', ')})`)),
      ],
      notes: [...this.about(about), ...unions.filter(({ familyId }) => !isElsewhere(familyId)).flatMap((union) => this.about(union))],
      photos: this.photos([...about.media, ...unions.filter(({ familyId }) => !isElsewhere(familyId)).flatMap(({ media }) => media)]),
    }
  }

  child(person: CompactPerson): PrintedChild {
    const { tree } = this.#input
    const partners = relativesOf(tree, person.id).unions.flatMap((union) => union.partners)
    const facts = [
      compactFact(tree, 'Naissance', person.birth, this.has),
      compactFact(tree, 'Décès', person.death, this.has),
      partners.length > 0 ? { label: 'Union', text: breakable(`avec ${partners.map(displayName).join(', puis ')}`) } : undefined,
    ]
    return { ...this.line(person, bloodLabel(1, 0, person.sex)), facts: facts.filter((one) => one !== undefined) }
  }
}

/** Fiche individuelle ou familiale. */
export function prepareSheet(input: PrintInput, subject: Extract<PrintSubject, { kind: 'person' | 'family' }>, read: ReadDetails): PrintedDocument {
  const { tree } = input
  const title = printTitle(tree, subject)
  if (title === undefined) throw new PrintError(subject.kind === 'family' ? 'Cette union n’est plus dans l’arbre.' : 'Cette personne n’est plus dans l’arbre.')
  const writer = new SheetWriter(input)
  const detailsOf = (id: number) => {
    const details = read(id)
    if (!details) throw new PrintError('Cette personne n’est plus dans l’arbre.')
    return details
  }
  const finish = () => ({ title: breakable(title), sources: writer.sources, images: writer.images, ...(writer.isPartial && { remark: HIDDEN_REMARK }) })

  if (subject.kind === 'person') {
    if (tree.personOf.get(subject.personId)?.isHidden) throw new PrintError(HIDDEN_SUBJECT)
    const sheet = writer.sheet(detailsOf(subject.personId))
    return { kind: 'person', subtitle: 'Fiche individuelle', sheet, ...finish() }
  }

  const family = findUnion(tree, subject.familyId)!
  if (family.partners.every((id) => tree.personOf.get(id)?.isHidden)) throw new PrintError(HIDDEN_SUBJECT)
  const known = family.partners.map(detailsOf)
  // Les événements et les notes de l'union sont dans la fiche de chacun : la première qui les donne suffit.
  const unionEvents = known.map(({ events }) => events.filter(({ familyId }) => familyId === family.id)).find((list) => list.length > 0) ?? []
  const about = known.flatMap(({ unions }) => unions.filter(({ familyId }) => familyId === family.id))[0]
  const facts = unionEvents.map((event) => writer.fact(event))
  const partners = known.map((details) => {
    const person = tree.personOf.get(details.id)
    return { ...writer.sheet(details, family.id), role: partnerLabel(person?.sex) }
  })
  return {
    kind: 'family', subtitle: 'Fiche familiale', facts, partners,
    children: childrenOf(tree, family).map((id) => writer.child(tree.personOf.get(id)!)),
    notes: about ? writer.about(about) : [],
    photos: about ? writer.photos(about.media) : [],
    ...finish(),
  }
}
