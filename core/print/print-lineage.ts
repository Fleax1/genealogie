import { ancestorsOf, BRANCHES, branchOf, directAncestors, generationOf, keepsNumber, parentageOf, type Ancestors, type Branch } from '../tree/ancestors.ts'
import { layoutAscent } from '../views/ascent-view.ts'
import { jobsOf, relativesOf, type CompactEvent, type CompactPerson, type TreeIndex } from '../tree/compact.ts'
import { formatDate } from '../dates/date-format.ts'
import { descendantsOf, shownPlaces, type Descendant } from '../tree/descendants.ts'
import { descendantLabel } from '../tree/kinship.ts'
import { eventLabel } from '../text/labels.ts'
import { displayName, ofPerson } from '../text/names.ts'
import { formatNumber, plural } from '../text/numbers.ts'
import { generationTitle } from './print-ancestors.ts'
import type { DrawingSetup, Heading, Run } from './print-drawing.ts'
import type { PrintInput } from './print-sheet.ts'
import { drawTree, type PrintNode, type PrintTree } from './print-tree.ts'
import { drawWheel } from './print-wheel.ts'
import { PrintError, TEXT_SIZES, type DrawnSubject, type PrintContent, type PrintedDocument, type PrintImage } from './print.ts'

/** Un arbre plus grand demanderait trop de mémoire au serveur. */
export const MAX_DRAWN = 2500

/** Signes d'usage en généalogie. Les autres événements gardent leur nom. */
const SIGNS: Record<string, string> = { BIRT: '°', DEAT: '†', MARR: '×' }

/** Écrit ce qu'une case dit d'une personne, selon le contenu choisi. */
export class Writer {
  readonly images: PrintImage[] = []
  readonly #input: PrintInput
  readonly #sizes: { body: number; small: number }

  constructor(input: PrintInput, setup: DrawingSetup) {
    this.#input = input
    this.#sizes = TEXT_SIZES[setup.textSize]
  }

  has = (content: PrintContent) => this.#input.contents.includes(content)
  soft = (text: string): Run => ({ text, role: 'soft', size: this.#sizes.small })
  plain = (text: string): Run => ({ text, role: 'body', size: this.#sizes.small })

  /** « × 3 octobre 1859, Rouen ». Un arbre ne donne que la commune : le lieu entier est sur la fiche. */
  event(tag: string, event: CompactEvent | undefined): string | undefined {
    if (!event) return undefined
    const own = event.tag ?? tag
    const date = this.has('dates') ? (event.date ? formatDate(event.date) : event.phrase) : undefined
    const place = this.has('places') && event.place !== undefined ? this.#input.tree.places[event.place]?.split(',').map((part) => part.trim()).find(Boolean)?.replace(/^(Le|La|Les) /, '$1\u00A0') : undefined
    const text = [date, place].filter(Boolean).join(', ')
    return text ? `${SIGNS[own] ?? `${eventLabel(own)} :`} ${text}` : undefined
  }

  /** « Frères et sœurs : Léon (1875 – 1902), Rose ». Le nom de famille n'est écrit que s'il diffère. */
  siblings(person: CompactPerson): Run[][] {
    if (!this.has('siblings')) return []
    const { siblings, halfSiblings } = relativesOf(this.#input.tree, person.id)
    const nameOf = (one: CompactPerson) => {
      const name = one.given && one.surname === person.surname ? one.given : displayName(one)
      return one.life && this.has('dates') ? `${name} (${one.life.replaceAll(' ', '\u00A0')})` : name
    }
    return ([['Frères et sœurs', siblings], ['Demi-frères et demi-sœurs', halfSiblings]] as const).flatMap(([label, list]): Run[][] => {
      // Une personne masquée n'apprendrait rien.
      const known = list.filter((one) => !one.isHidden)
      return known.length > 0 ? [[this.soft(`${label} :`), this.plain(known.map(nameOf).join(', '))]] : []
    })
  }

  portrait(person: CompactPerson): string | undefined {
    if (!this.has('photos') || !person.portrait) return undefined
    const key = `portrait-${person.id}`
    if (!this.images.some((image) => image.key === key)) this.images.push({ key, kind: 'portrait', personId: person.id })
    return key
  }

  /** Numéro et nom, puis naissance, `middle`, décès et métiers. */
  card(person: CompactPerson, number: string | undefined, middle: Run[][], after: Run[][] = []): Pick<PrintNode, 'name' | 'text' | 'portrait'> {
    const { body } = this.#sizes
    const name = displayName(person)
    const jobs = this.has('jobs') ? [...new Set(jobsOf(person).map(({ text }) => text.trim()).filter(Boolean))] : []
    const line = (text: string | undefined): Run[][] => (text ? [[this.soft(text)]] : [])
    const portrait = this.portrait(person)
    return {
      name,
      text: [
        [...(number !== undefined && this.has('sosa') ? [{ text: number, role: 'accent' as const, size: body }] : []), { text: name, role: 'strong', size: body }],
        ...line(this.event('BIRT', person.birth)),
        ...middle,
        ...line(this.event('DEAT', person.death)),
        ...line(jobs.join(', ')),
        ...after,
      ],
      ...(portrait && { portrait }),
    }
  }
}

/** Refuse un arbre démesuré avant de le mettre en page. */
function checkSize(count: number, max: number) {
  if (count > max) throw new PrintError(`Cet arbre compterait ${plural(count, 'case')}. Choisis moins de générations : ${formatNumber(max)} cases au plus.`)
}

function ascentTree(tree: TreeIndex, ancestors: Ancestors, kept: ReadonlySet<number> | undefined, last: number, writer: Writer, max: number): PrintTree {
  const { nodes } = layoutAscent(tree, ancestors, { generations: last, kept })
  checkSize(nodes.length, max)
  const byNumber = new Map<bigint, PrintNode>()
  const personAt = new Map(nodes.map(({ sosa, id }) => [sosa, id]))
  const keyOf = (sosa: bigint) => `sosa.${sosa}`
  for (const { id, sosa, generation, firstSosa, branch } of nodes.toSorted((a, b) => (a.sosa < b.sosa ? -1 : 1))) {
    const person = tree.personOf.get(id)!
    // Le mariage est écrit une fois, avec le père, ou avec la mère s'il n'est pas dessiné.
    const child = sosa > 1n ? personAt.get(sosa / 2n) : undefined
    const isFirst = child !== undefined && (sosa % 2n === 0n || !personAt.has(sosa - 1n))
    const marriage = isFirst ? writer.event('MARR', parentageOf(tree, child)?.family.marriage) : undefined
    const card = firstSosa === undefined
      ? writer.card(person, formatNumber(sosa), [...(marriage ? [[writer.soft(marriage)]] : []), ...(ancestors.uncertain.has(id) ? [[writer.soft('Parents incertains')]] : [])], writer.siblings(person))
      : writer.card({ id, given: person.given, surname: person.surname }, formatNumber(sosa), [])
    const node: PrintNode = {
      key: keyOf(sosa), generation, ...card, children: [], ...(writer.has('colors') && { branch }),
      ...(firstSosa !== undefined && { sameAs: { key: keyOf(firstSosa), label: writer.has('sosa') ? `Voir le numéro ${formatNumber(firstSosa)}` : 'Voir sa première case' } }),
      ...(child !== undefined && ancestors.uncertain.has(child) && { isDashed: true }),
    }
    byNumber.set(sosa, node)
    byNumber.get(sosa / 2n)?.children.push(node)
  }
  return { root: byNumber.get(1n)!, moreLabel: 'Autre parent', columnTitle: (generation) => (generation <= 4 ? generationTitle(generation) : `Génération ${generation}`) }
}

export const plurals = (label: string) => label.split('-').map((word) => (word === 'Arrière' || word === 'arrière' ? word : `${word}s`)).join('-')

function descentTree({ tree, rootId }: PrintInput, subject: Extract<DrawnSubject, { kind: 'descent' }>, writer: Writer, max: number): PrintTree {
  const descent = descendantsOf(tree, subject.personId)!
  const ancestors = rootId === null ? undefined : ancestorsOf(tree, rootId)
  const kept = subject.isDirect && ancestors ? directAncestors(ancestors) : undefined
  const isKept = (id: number) => tree.personOf.has(id) && (!kept || kept.has(id))
  const last = subject.to ?? Infinity
  const shown = shownPlaces(descent, isKept)
  const places = descent.places.filter((place) => shown.has(place) && place.generation <= last)
  checkSize(places.length, max)
  const colorOf = (id: number): Branch | undefined => {
    const sosa = writer.has('colors') ? ancestors?.numbers.get(id)?.[0] : undefined
    return sosa === undefined ? undefined : branchOf(sosa)
  }

  const nodes = new Map<Descendant, PrintNode>()
  const keys = new Map(places.map((place, index) => [place, `place.${index}`]))
  const first = new Map(places.flatMap((place) => (place.number !== undefined && place.firstNumber === undefined ? [[place.number, place] as const] : [])))
  /** Rang de l'union dont vient chaque enfant, quand il y en a plusieurs. */
  const unionOf = new Map<Descendant, number>()
  for (const place of places) {
    const { id, number, generation, unions, parent, filiation, firstNumber } = place
    const isLast = generation >= last
    const drawn = unions.map(({ family, children }) => ({ family, partner: family.partners.find((one) => one !== id && isKept(one)), children: children.filter((child) => shown.has(child)) }))
      .filter(({ partner, children }) => partner !== undefined || children.length > 0)
    const couples = drawn.flatMap(({ family, partner, children }, index): Run[][] => {
      if (drawn.length > 1 && !isLast) for (const child of children) unionOf.set(child, index + 1)
      const other = partner === undefined ? undefined : tree.personOf.get(partner)
      const wedding = writer.event('MARR', family.marriage)
      const who = other ? displayName(other) : family.partners.some((one) => one !== id) ? undefined : 'conjoint inconnu'
      if (!who && !wedding && drawn.length === 1) return []
      return [[
        ...(drawn.length > 1 ? [writer.soft(`${index + 1}.`)] : []),
        writer.soft(wedding ? `${wedding}${who ? ',' : ''}` : who ? 'avec' : 'Union'),
        ...(who ? [writer.plain(who)] : []),
        ...(other?.life && writer.has('dates') ? [writer.soft(`(${other.life})`.replaceAll(' ', '\u00A0'))] : []),
      ]]
    })
    const link = filiation === 'adoptive' ? 'Par adoption' : filiation === 'possible' ? 'Filiation possible' : undefined
    const union = unionOf.get(place)
    const card = writer.card(tree.personOf.get(id)!, number, couples)
    const [name, ...rest] = card.text
    const above = [union && `Union ${union}`, number === undefined && link].filter(Boolean).join(', ')
    const node: PrintNode = {
      key: keys.get(place)!, generation, ...card, text: [name!, ...(above ? [[writer.soft(above)]] : []), ...rest], children: [], branch: colorOf(id),
      ...(number === undefined && { isDashed: true }),
      ...(firstNumber !== undefined && first.has(firstNumber) && { sameAs: { key: keys.get(first.get(firstNumber)!)!, label: writer.has('sosa') ? `Voir le numéro ${firstNumber}` : 'Voir sa première case' } }),
    }
    nodes.set(place, node)
    if (parent) nodes.get(parent)?.children.push(node)
  }
  return {
    root: nodes.get(descent.root)!, moreLabel: 'Autres enfants',
    columnTitle: (generation) => (generation === 1 ? generationTitle(1) : generation <= 4 ? plurals(descendantLabel(generation - 1)) : `Génération ${generation}`),
  }
}

const SIDES = { paternal: 'côté paternel', maternal: 'côté maternel' }

/** Tout l'arbre, et les couleurs qu'il emploie. */
function measureTree(root: PrintNode) {
  const [branches, names] = [new Set<Branch>(), new Set<string>()]
  let generations = 1
  const stack = [root]
  for (let node = stack.pop(); node; node = stack.pop()) {
    generations = Math.max(generations, node.generation)
    if (node.branch) branches.add(node.branch)
    if (!node.sameAs) names.add(node.key)
    // Une grande fratrie dépasserait le nombre d'arguments permis.
    for (const child of node.children) stack.push(child)
  }
  return { generations, people: names.size, legend: BRANCHES.filter((one) => branches.has(one)) }
}

/** Prépare un arbre dessiné : ascendance, descendance ou roue. */
export function prepareDrawing(input: PrintInput, subject: DrawnSubject, setup: DrawingSetup, max = MAX_DRAWN): PrintedDocument {
  const { tree } = input
  const person = tree.personOf.get(subject.personId)
  if (!person) throw new PrintError('Cette personne n’est plus dans l’arbre.')
  // Le noir et blanc n'a pas de couleur à montrer.
  const writer = new Writer(setup.theme === 'ink' ? { ...input, contents: input.contents.filter((one) => one !== 'colors') } : input, setup)
  const of = ofPerson(displayName(person))
  const headingFor = (title: string, people: number, generations: number, legend: readonly Branch[], side?: string): Heading =>
    ({ title, subtitle: [plural(people, 'personne'), plural(generations, 'génération'), side].filter(Boolean).join(', '), legend })

  if (subject.kind === 'descent') {
    const drawn = descentTree(input, subject, writer, max)
    const { generations, people, legend } = measureTree(drawn.root)
    const heading = headingFor(`Descendance ${of}`, people, generations, legend, subject.isDirect ? 'ancêtres directs' : undefined)
    return { kind: 'drawing', title: heading.title, subtitle: heading.subtitle, sources: [], images: writer.images, drawing: drawTree(drawn, heading, setup) }
  }
  const ancestors = ancestorsOf(tree, subject.personId)
  const kept = subject.side && directAncestors(ancestors, { side: subject.side })
  const last = subject.to ?? Infinity
  const side = subject.side && SIDES[subject.side]
  if (subject.kind === 'ascent') {
    const drawn = ascentTree(tree, ancestors, kept, last, writer, max)
    const { generations, people, legend } = measureTree(drawn.root)
    const heading = headingFor(`Ascendance ${of}`, people, generations, legend, side)
    return { kind: 'drawing', title: heading.title, subtitle: heading.subtitle, sources: [], images: writer.images, drawing: drawTree(drawn, heading, setup) }
  }
  const numbers = [...ancestors.numbers].flatMap(([id, list]) => list.filter((sosa) => keepsNumber(sosa, { side: subject.side, to: subject.to })).map((sosa) => ({ id, sosa })))
  checkSize(numbers.length, max)
  const generations = Math.max(...numbers.map(({ sosa }) => generationOf(sosa)))
  const legend = writer.has('colors') ? BRANCHES.filter((one) => numbers.some(({ sosa }) => branchOf(sosa) === one)) : []
  const heading = headingFor(`Ascendance ${of}`, new Set(numbers.map(({ id }) => id)).size, generations, legend, side)
  const drawing = drawWheel({
    tree, rootId: subject.personId, kept, last,
    hasColors: writer.has('colors'), hasNumbers: writer.has('sosa'), hasDates: writer.has('dates'), portrait: writer.portrait(person),
  }, heading, setup)
  return { kind: 'drawing', title: heading.title, subtitle: heading.subtitle, sources: [], images: writer.images, drawing }
}
