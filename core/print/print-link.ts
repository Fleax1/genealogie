import { ancestorsOf, formatSosa } from '../tree/ancestors.ts'
import type { CompactEvent, TreeIndex } from '../tree/compact.ts'
import { FAMILY_CARD } from '../views/family-block.ts'
import { layoutAlliance, layoutBlood, LINK_ROW } from '../views/link-view.ts'
import { plural } from '../text/numbers.ts'
import {
  assemble, footHeight, MAX_GROWTH, PAGE, POINT, reminderBand, RESUMED, sheetOf, titleBand, tooTall, wrap, writeLines,
  type DrawingSetup, type Heading, type PageOf, type Run, type Sheet, type TextBlock,
} from './print-drawing.ts'
import { Writer } from './print-lineage.ts'
import type { PrintInput } from './print-sheet.ts'
import { breakable, PrintError, printTitle, TEXT_SIZES, type LinkSubject, type PrintedDocument, type PrintMark } from './print.ts'
import {
  ALLIANCE_NOTE, bloodSentence, COUPLE_NOTE, formatCivil, linkFacts, linkWarnings, relationshipBetween, relationshipSentence, type AllianceLink, type BloodLink,
} from '../tree/relationship.ts'
import type { TreeLine } from '../views/tree-drawing.ts'

/** Schéma imprimé d'un lien de parenté : celui de l'écran, avec des cases à la taille de leur texte, coupé entre deux générations s'il est long. */

/** Largeurs de case essayées, en millimètres pour un texte de 10 points. La plus large qui tient sur le moins de pages l'emporte. */
const CARD_WIDTHS = [30, 36, 44, 54, 66]
/** Part de l'écart entre deux générations où passe une coupure : sous le trait horizontal, qui est au milieu. */
const CUT = 0.72
/** Une liste plus haute que cette part de la page a la sienne. */
const LARGEST_TAIL = 0.4

interface Card {
  key: string
  /** Milieu de la case, en cases depuis la gauche du dessin. */
  x: number
  row: number
  text: Run[][]
  portrait?: string
  isCenter: boolean
}
/** Un lien prêt à dessiner. Les traits gardent les mesures de l'écran. */
interface Diagram {
  /** Phrase, degrés et réserves. */
  intro: Run[][]
  /** Phrase seule, pour le sommaire. */
  sentence: string
  cards: Card[]
  lines: TreeLine[]
  rows: number
  /** Largeur du dessin, en cases. */
  width: number
}

function diagramOf(tree: TreeIndex, subject: LinkSubject, link: BloodLink | AllianceLink, intro: Run[][], sentence: string, writer: Writer, sosaOf: (id: number) => string): Diagram {
  const { personId, otherId } = subject
  const isAlliance = 'spouses' in link
  const layout = isAlliance ? layoutAlliance(tree, personId, otherId, link) : layoutBlood(tree, personId, otherId, link)
  const top = Math.min(...layout.nodes.map(({ y }) => y))
  const left = Math.min(...layout.nodes.map(({ x }) => x)) - FAMILY_CARD.width / 2
  const right = Math.max(...layout.nodes.map(({ x }) => x)) + FAMILY_CARD.width / 2

  /** Un mariage est écrit une fois, avec le premier des deux époux. */
  const weddings = new Map<number, CompactEvent | undefined>()
  for (const one of isAlliance ? [link.left, link.right] : [link]) {
    const [first, second] = one?.ancestors ?? []
    if (first !== undefined && second !== undefined) weddings.set(first, tree.unions.get(first)?.find(({ partners }) => partners.includes(second))?.marriage)
  }
  if (isAlliance) weddings.set(link.spouses[0], link.family.marriage)

  return {
    intro, sentence, rows: Math.round((Math.max(...layout.nodes.map(({ y }) => y)) - top) / LINK_ROW) + 1, width: (right - left) / FAMILY_CARD.width,
    lines: layout.lines.map((line) => ({ ...line, points: line.points.map(([x, y]) => [(x - left) / FAMILY_CARD.width, y - top]) })),
    cards: layout.nodes.map(({ key, id, relation, x, y, isCenter }) => {
      const wedding = writer.event('MARR', weddings.get(id!))
      const { text, portrait } = writer.card(tree.personOf.get(id!)!, undefined, wedding ? [[writer.soft(wedding)]] : [])
      const sosa = writer.has('sosa') ? sosaOf(id!) : ''
      return {
        key, x: (x - left) / FAMILY_CARD.width, row: Math.round((y - top) / LINK_ROW), isCenter: isCenter === true, ...(portrait && { portrait }),
        text: [...(relation ? [[writer.soft(relation)]] : []), ...text, ...(sosa ? [[{ ...writer.soft(sosa.replace('Sosa ', 'Sosa\u00A0')), role: 'accent' as const }]] : [])],
      }
    }),
  }
}

interface LaidPage {
  /** Premier et dernier rang. */
  first: number
  last: number
}
interface Plan {
  width: number
  unit: number
  blocks: Map<string, TextBlock>
  heights: number[]
  /** Haut de chaque rang, à partir du premier. */
  tops: number[]
  gap: number
  /** Place au-dessus du premier rang, pour un trait qui y passe. */
  above: number
  /** Hauteur d'une ligne de renvoi. */
  reference: number
  pages: LaidPage[]
  /** Hauteur du dessin sur chaque page, renvois compris. */
  used: number[]
}

/** Cases pour une largeur donnée, et pages qu'elles demandent. undefined si elles ne tiennent pas. */
function plan(diagram: Diagram, cardWidth: number, space: number, roomOf: (page: number) => number, tail: number, setup: DrawingSetup): Plan | undefined {
  const { body, small } = TEXT_SIZES[setup.textSize]
  const unit = body / 10
  const width = cardWidth * unit
  if (width * diagram.width > space) return undefined
  const blocks = new Map<string, TextBlock>()
  const heights = Array.from({ length: diagram.rows }, () => 0)
  for (const { key, row, text, portrait } of diagram.cards) {
    const block = wrap(text, width - 5.2 * unit - (portrait ? 13 * unit : 0), setup.ruler)
    blocks.set(key, block)
    heights[row] = Math.max(heights[row]!, block.height + 3.6 * unit, portrait ? 14.6 * unit : 0)
  }
  const gap = 12 * unit
  const above = diagram.lines.some(({ points }) => points.some(([, y]) => y < 0)) ? gap * 0.6 : 0
  const reference = small * POINT * 1.6
  const tops: number[] = []
  let at = 0
  for (const height of heights) {
    tops.push(at)
    at += height + gap
  }

  const pages: LaidPage[] = []
  const used: number[] = []
  /** Hauteur d'une page qui irait de `first` à `last`. */
  const heightOf = (first: number, last: number) =>
    tops[last]! + heights[last]! - tops[first]! + (first > 0 ? reference + gap * (1 - CUT) : above) + (last < diagram.rows - 1 ? reference + gap * CUT : tail)
  for (let first = 0; first < diagram.rows;) {
    const room = roomOf(pages.length)
    let last = -1
    for (let row = first; row < diagram.rows; row++) if (heightOf(first, row) <= room) last = row
    if (last < 0) {
      // Rien ne tient sous l'introduction : le dessin commence à la page suivante.
      if (pages.length > 0) return undefined
      pages.push({ first: 0, last: -1 })
      used.push(0)
      continue
    }
    pages.push({ first, last })
    used.push(heightOf(first, last))
    first = last + 1
  }
  return { width, unit, blocks, heights, tops, gap, above, reference, pages, used }
}

/** Parties d'un trait comprises entre deux hauteurs. */
function clip(points: readonly (readonly [number, number])[], low: number, high: number): [number, number][][] {
  const parts: [number, number][][] = []
  let part: [number, number][] = []
  const flush = () => {
    if (part.length > 1) parts.push(part)
    part = []
  }
  for (const [index, [x, y]] of points.entries()) {
    const before = points[index - 1]
    if (!before) continue
    const [bx, by] = before
    const inside = (value: number) => Math.min(Math.max(value, low), high)
    if (Math.max(y, by) < low || Math.min(y, by) > high) {
      flush()
      continue
    }
    // Les traits sont droits ou horizontaux : seule la hauteur se coupe.
    if (part.length === 0) part.push([bx, inside(by)])
    part.push([x, inside(y)])
    if (inside(y) !== y) flush()
  }
  flush()
  return parts
}

/** Prépare le document : introduction, schéma, puis les autres liens connus. */
export function prepareLink(input: PrintInput, subject: LinkSubject, setup: DrawingSetup): PrintedDocument {
  const { tree, rootId } = input
  const { personId, otherId, link: asked = 0 } = subject
  const name = printTitle(tree, subject)
  if (name === undefined) throw new PrintError('Cette personne n’est plus dans l’arbre.')
  const relationship = relationshipBetween(tree, personId, otherId)
  if (relationship.type === 'same') throw new PrintError('Choisis deux personnes différentes.')
  if (relationship.type === 'none') throw new PrintError(relationshipSentence(tree, personId, otherId, relationship))

  const writer = new Writer(input, setup)
  const { body } = TEXT_SIZES[setup.textSize]
  const ancestors = rootId === null ? undefined : ancestorsOf(tree, rootId)
  const sosaOf = (id: number) => formatSosa(ancestors?.numbers.get(id))
  const line = (text: string, role: Run['role'] = 'body', size: number = body): Run[] => [{ text, role, size }]
  const links = relationship.type === 'blood' ? relationship.links : []
  const introOf = (sentence: string, link: BloodLink | AllianceLink, isFirst: boolean): Run[][] => [
    line(sentence, 'strong', body * 1.15),
    ...('spouses' in link ? [line(ALLIANCE_NOTE)] : linkFacts(link).map(({ label, value }) => [...line(`${label} :`, 'soft'), ...line(value)])),
    ...linkWarnings(link).map((text) => line(text)),
    ...(isFirst && relationship.type === 'blood' && relationship.couple ? [line(COUPLE_NOTE)] : []),
  ]
  const cutNote = relationship.type === 'blood' && relationship.isCut ? [line('Il existe peut-être d’autres liens, plus lointains.', 'soft')] : []

  const diagrams: Diagram[] = []
  let others: Run[][] = []
  if (relationship.type === 'alliance') {
    const sentence = relationshipSentence(tree, personId, otherId, relationship)
    diagrams.push(diagramOf(tree, subject, relationship.link, introOf(sentence, relationship.link, true), sentence, writer, sosaOf))
  } else {
    const sentenceOf = (link: BloodLink) => bloodSentence(tree, personId, otherId, link)
    const isAll = asked === 'all' && links.length > 1
    const drawn = isAll ? [...links] : links.slice(asked === 'all' ? 0 : asked, (asked === 'all' ? 0 : asked) + 1)
    if (drawn.length === 0) throw new PrintError('Ce lien n’existe plus. Choisis-en un autre.')
    for (const [rank, link] of drawn.entries()) {
      const intro = introOf(sentenceOf(link), link, rank === 0)
      diagrams.push(diagramOf(tree, subject, link, isAll ? [line(`Lien ${rank + 1} sur ${links.length}`, 'accent'), ...intro] : intro, sentenceOf(link), writer, sosaOf))
    }
    if (!isAll && links.length > 1) {
      others = [
        line(`${plural(links.length, 'lien')}, du plus proche au plus lointain`, 'strong', body * 1.15),
        ...links.map((link, rank) => [...line(`${rank + 1}.`, 'accent'), ...line(sentenceOf(link)), ...line(formatCivil(link), 'soft')]), ...cutNote,
      ]
    } else others = cutNote
  }

  const heading: Heading = { title: breakable(name), subtitle: 'Lien de parenté', legend: [] }
  const hasSummary = diagrams.length > 1
  /** Le texte suivi grandit avec la feuille, comme le titre. */
  const textOn = (sheet: Sheet, runs: Run[][]) => wrap(runs.map((one) => one.map((run) => ({ ...run, size: run.size * sheet.scale }))), sheet.width - 2 * sheet.margin, setup.ruler)

  const arrange = (isWide: boolean) => {
    const sheet = sheetOf(setup.paper, isWide)
    const { scale, margin } = sheet
    const title = titleBand(heading, sheet, setup)
    const reminder = reminderBand(heading.title, sheet, setup)
    const space = sheet.width - 2 * margin
    const full = sheet.height - 2 * margin - footHeight(sheet)
    const tailBlock = others.length > 0 ? textOn(sheet, others) : undefined
    const tailHeight = tailBlock ? tailBlock.height + 8 * scale : 0
    const holdsTail = tailHeight <= full * LARGEST_TAIL
    const parts = diagrams.map((diagram, index) => {
      const intro = textOn(sheet, diagram.intro)
      const roomOf = (page: number) => full - (index === 0 && page === 0 && !hasSummary ? title : reminder).height - (page === 0 ? intro.height + 6 * scale : 0)
      const tail = index === diagrams.length - 1 && holdsTail ? tailHeight : 0
      let best: { laid: Plan; growth: number } | undefined
      for (const cardWidth of CARD_WIDTHS) {
        const laid = plan(diagram, cardWidth, space, roomOf, tail, setup)
        if (!laid) continue
        const spare = laid.used.map((used, page) => (used > 0 ? (roomOf(page) - tail) / Math.max(1, used - (page === laid.used.length - 1 ? tail : 0)) : Infinity))
        const growth = Math.min(MAX_GROWTH[setup.paper], space / (laid.width * diagram.width), ...spare)
        // À nombre de pages égal, le texte le plus grand, puis la case la plus large : moins de retours à la ligne.
        if (!best || laid.pages.length < best.laid.pages.length || (laid.pages.length === best.laid.pages.length && growth > best.growth * 0.97)) best = { laid, growth }
      }
      return best && { diagram, intro, ...best }
    })
    if (parts.some((part) => part === undefined)) return undefined
    const known = parts.filter((part) => part !== undefined)
    const count = known.reduce((sum, { laid }) => sum + laid.pages.length, 0)
    return { sheet, title, reminder, parts: known, count, growth: Math.min(...known.map(({ growth }) => growth)), tail: tailBlock, tailHeight, holdsTail }
  }
  const [wide, tall] = [arrange(true), arrange(false)]
  const chosen = wide && tall ? (wide.count < tall.count || (wide.count === tall.count && wide.growth > tall.growth * 1.03) ? wide : tall) : (wide ?? tall)
  if (!chosen) throw tooTall()
  const { sheet, title, reminder, parts, growth, tail, holdsTail } = chosen
  const { margin, scale } = sheet
  const bottom = sheet.height - margin - footHeight(sheet)

  /** Une page du dessin. `number` part de 1. */
  type Draw = (number: number, pageOf: PageOf) => PrintMark[]
  const pages: Draw[] = []
  const pageOfKey = new Map<string, number>()
  for (const [index, { diagram, intro, laid }] of parts.entries()) {
    const start = pages.length
    pageOfKey.set(`link.${index}`, start + 1)
    laid.pages.forEach(({ first, last }, page) => {
      pageOfKey.set(`part.${index}.${page}`, start + page + 1)
      const isLast = index === parts.length - 1 && page === laid.pages.length - 1
      pages.push((number, pageOf) => {
        const band = number === 1 && !hasSummary ? title : reminder
        const marks: PrintMark[] = [...band.marks]
        let y = margin + band.height
        if (page === 0) {
          marks.push(...writeLines(intro.lines, margin, y, () => undefined))
          y += intro.height + 6 * scale
        }
        if (isLast && tail && holdsTail) marks.push(...writeLines(tail.lines, margin, bottom - tail.height, () => undefined))
        if (last < 0) return marks
        const { width, unit, tops, heights, gap, reference, above } = laid
        const left = (sheet.width - width * diagram.width * growth) / 2
        const isCut = last < diagram.rows - 1
        /** Hauteur de la page où commence le premier rang. */
        const origin = y + (first > 0 ? reference + gap * (1 - CUT) : above) * growth
        const place = (value: number) => origin + (value - tops[first]!) * growth
        /** D'une hauteur de l'écran à celle du dessin, rang par rang. */
        const heightAt = (value: number) => {
          const row = Math.min(Math.max(Math.floor(value / LINK_ROW), 0), diagram.rows - 1)
          const rest = value - row * LINK_ROW
          const inCard = Math.min(rest / FAMILY_CARD.height, 1) * heights[row]!
          return tops[row]! + (rest < 0 ? (rest / (LINK_ROW - FAMILY_CARD.height)) * gap : inCard + (Math.max(rest - FAMILY_CARD.height, 0) / (LINK_ROW - FAMILY_CARD.height)) * gap)
        }
        const low = first > 0 ? tops[first]! - gap * (1 - CUT) : -Infinity
        const high = isCut ? tops[last]! + heights[last]! + gap * CUT : Infinity
        const [resumed, continued] = [new Set<number>(), new Set<number>()]
        for (const { points, isDashed } of diagram.lines) {
          for (const part of clip(points.map(([x, value]) => [x, heightAt(value)] as const), low, high)) {
            for (const [x, value] of part) {
              if (value === low) resumed.add(x)
              if (value === high) continued.add(x)
            }
            marks.push({ kind: 'line', width: 0.35 * growth, points: part.map(([x, value]) => [left + x * width * growth, place(value)]), ...(isDashed && { isDashed }) })
          }
        }
        for (const { key, x, row, portrait, isCenter } of diagram.cards) {
          if (row < first || row > last) continue
          const [cardLeft, cardTop, height] = [left + (x - 0.5) * width * growth, place(tops[row]!), heights[row]!]
          const block = laid.blocks.get(key)!
          marks.push({ kind: 'card', x: cardLeft, y: cardTop, width: width * growth, height: height * growth, radius: 1.6 * unit * growth, ...(isCenter && { isCenter }) })
          let inner = cardLeft + 2.6 * unit * growth
          if (portrait) {
            marks.push({ kind: 'image', key: portrait, x: inner, y: cardTop + ((height - 11 * unit) / 2) * growth, size: 11 * unit * growth })
            inner += 13 * unit * growth
          }
          marks.push(...writeLines(block.lines, inner, cardTop + ((height - block.height) / 2) * growth, pageOf, growth))
        }
        const refer = (text: string, to: string, at: number, columns: ReadonlySet<number>) => {
          const { lines, width: long } = wrap([[{ text, role: 'accent', size: TEXT_SIZES[setup.textSize].small, to }]], width, setup.ruler)
          for (const x of columns) marks.push(...writeLines(lines, left + x * width * growth - (long * growth) / 2, at, pageOf, growth))
        }
        if (first > 0) refer(RESUMED, `part.${index}.${page - 1}`, y, resumed)
        if (isCut) refer(`Suite\u00A0${PAGE}`, `part.${index}.${page + 1}`, place(high) + 0.6 * growth, continued)
        return marks
      })
    })
  }
  if (tail && !holdsTail) {
    let rest = tail.lines
    while (rest.length > 0) {
      const top = margin + reminder.height
      let [end, height] = [0, 0]
      while (end < rest.length && (end === 0 || top + height + rest[end]!.height <= bottom)) height += rest[end++]!.height
      const shown = rest.slice(0, end)
      pages.push(() => [...reminder.marks, ...writeLines(shown, margin, top, () => undefined)])
      rest = rest.slice(end)
    }
  }

  const drawing = assemble({
    sheet, growth, count: pages.length, pageOf: (to) => pageOfKey.get(to), draw: (page, pageOf) => pages[page - 1]!(page, pageOf),
    entries: hasSummary ? diagrams.map(({ sentence }, index) => ({ name: `Lien ${index + 1}`, detail: sentence, to: `link.${index}` })) : [],
  }, heading, setup)
  return { kind: 'drawing', title: heading.title, subtitle: heading.subtitle, sources: [], images: writer.images, drawing }
}
