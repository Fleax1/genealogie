import type { Branch } from '../tree/ancestors.ts'
import {
  assemble, footHeight, MAX_GROWTH, PAGE, reminderBand, RESUMED, sheetOf, titleBand, tooTall, wrap, writeLines,
  type DrawingSetup, type DrawnPages, type Heading, type PageOf, type Run, type Sheet, type SummaryEntry, type TextBlock,
} from './print-drawing.ts'
import { HOME_PAPERS, TEXT_SIZES, type PrintedDrawing, type PrintMark } from './print.ts'
import { plural } from '../text/numbers.ts'

/** Arbre imprimé de gauche à droite, une colonne par génération, découpé en pages quand il ne tient pas. */

export interface PrintNode {
  /** Unique dans le document. */
  key: string
  /** 1 pour la personne de départ. */
  generation: number
  name: string
  text: Run[][]
  portrait?: string
  /** Couleur de la case. */
  branch?: Branch | undefined
  /** Lien peu sûr avec la case de gauche. */
  isDashed?: boolean
  /** Déjà dessiné ailleurs : la suite y est. `label` : « Voir le numéro 8 ». */
  sameAs?: { key: string; label: string }
  children: PrintNode[]
}

export interface PrintTree {
  root: PrintNode
  /** Tête de colonne : « Grands-parents ». */
  columnTitle: (generation: number) => string
  /** « Autres enfants », quand une fratrie se partage entre plusieurs pages. */
  moreLabel: string
}

/** Au-delà, une page de la maison n'est plus lisible d'un coup d'œil. */
const HOME_COLUMNS = 5
/** Largeurs de case essayées, en millimètres pour un texte de 10 points. La plus lisible l'emporte. */
const CARD_WIDTHS = [40, 43, 46, 54, 64, 76]

/** Partie de l'arbre dessinée d'un seul tenant. */
interface Part {
  key: string
  root: PrintNode
  children: readonly PrintNode[]
  /** Personnes dont la suite est dessinée ici, celle de gauche comprise. */
  open: ReadonlySet<PrintNode>
  /** Colonnes, personne de gauche comprise. */
  depth: number
  height: number
  /** Partie dont celle-ci est la suite : la case y est déjà, ou la fratrie y commence. */
  from?: string
  /** Partie qui donne le reste de la fratrie. */
  next?: string
  count: number
}
interface Placed {
  part: Part
  page: number
  left: number
  top: number
}
/** « tree » : d'un seul tenant. « page » : en plusieurs parties, sur une seule feuille. « pages » : autant qu'il en faut. */
const MODES = ['tree', 'page', 'pages'] as const
type Mode = (typeof MODES)[number]
interface Plan {
  sheet: Sheet
  cards: Cards
  pages: number
  placed: Placed[]
  growth: number
  /** Un mot plus long que sa case est coupé. */
  isForced: boolean
}

const isBetter = (plan: Plan, best: Plan) => {
  if (plan.pages !== best.pages) return plan.pages < best.pages
  return plan.isForced === best.isForced ? plan.growth > best.growth * 1.03 : best.isForced
}

/** Cases pour une largeur donnée : texte mis en lignes, et place prise. */
class Cards {
  readonly width: number
  readonly columnGap: number
  readonly rowGap: number
  readonly head: number
  readonly between: number
  readonly side: number
  readonly #unit: number
  readonly #setup: DrawingSetup
  readonly #blocks = new Map<string, TextBlock>()

  constructor(width: number, setup: DrawingSetup) {
    this.#setup = setup
    // Toutes les mesures suivent la taille du texte choisie.
    const unit = (this.#unit = TEXT_SIZES[setup.textSize].body / 10)
    this.width = width * unit
    this.columnGap = 8 * unit
    this.rowGap = 2.6 * unit
    this.head = 5.5 * unit
    this.between = 7 * unit
    this.side = 11 * unit
  }

  /** Une case au moins coupe un mot. */
  get isForced() {
    return [...this.#blocks.values()].some((block) => block.isForced)
  }
  get padding() {
    return { x: 2.6 * this.#unit, y: 1.8 * this.#unit }
  }
  get unit() {
    return this.#unit
  }

  /** Largeur de plusieurs colonnes. */
  across(columns: number): number {
    return columns * (this.width + this.columnGap) - this.columnGap
  }
  block(node: PrintNode, extra: readonly Run[][]): TextBlock {
    const key = `${node.key}|${extra.map((runs) => runs.map(({ text, to }) => `${text}${to}`).join()).join('|')}`
    let block = this.#blocks.get(key)
    if (!block) {
      const room = this.width - 2 * this.padding.x - (node.portrait ? this.side + 2 * this.#unit : 0)
      block = wrap([...node.text, ...extra], room, this.#setup.ruler)
      this.#blocks.set(key, block)
    }
    return block
  }
  heightOf(node: PrintNode, extra: readonly Run[][]): number {
    return Math.max(this.block(node, extra).height, node.portrait ? this.side : 0) + 2 * this.padding.y
  }
}

/** Renvois écrits sous une personne, selon sa place dans la partie. */
function referencesOf(node: PrintNode, part: Pick<Part, 'root' | 'from' | 'next'>, isCut: boolean, moreLabel: string, size: number): Run[][] {
  const line = (text: string, to: string): Run[] => [{ text, role: 'accent', size, to }]
  const lines: Run[][] = []
  if (node === part.root) {
    if (part.from) lines.push(line(RESUMED, part.from))
    if (part.next) lines.push(line(`${moreLabel} ${PAGE}`, part.next))
  }
  if (isCut) lines.push(line(`Suite\u00A0${PAGE}`, node.key))
  if (node.sameAs) lines.push(line(`${node.sameAs.label} (${PAGE})`, node.sameAs.key))
  return lines
}

/** Place d'une case dans une partie : milieu et hauteur, en partant du haut. */
interface Spot {
  node: PrintNode
  column: number
  top: number
  height: number
  text: TextBlock
  children: Spot[]
}

class TreePlanner {
  readonly #tree: PrintTree
  readonly #setup: DrawingSetup
  readonly #small: number

  constructor(tree: PrintTree, setup: DrawingSetup) {
    this.#tree = tree
    this.#setup = setup
    this.#small = TEXT_SIZES[setup.textSize].small
  }

  /** Pose une partie. Chaque case est au milieu de ses suivantes, et une petite branche se glisse à côté d'une grande. */
  lay(part: Pick<Part, 'root' | 'children' | 'open' | 'from' | 'next'>, cards: Cards): { spots: Spot[]; height: number } {
    interface Branch {
      spot: Spot
      spots: Spot[]
      /** Haut et bas de ce qui est dessiné dans chaque colonne, depuis celle de `spot`. */
      edges: [top: number, bottom: number][]
    }
    const visit = (node: PrintNode, column: number): Branch => {
      const following = node === part.root ? part.children : part.open.has(node) ? node.children : []
      const isCut = !part.open.has(node) && node.children.length > 0
      const references = referencesOf(node, part, isCut, this.#tree.moreLabel, this.#small)
      const height = cards.heightOf(node, references)
      const spot: Spot = { node, column, top: -height / 2, height, text: cards.block(node, references), children: [] }
      const spots = [spot]
      const edges: Branch['edges'] = []
      for (const child of following) {
        const branch = visit(child, column + 1)
        const shift = edges.length === 0 ? 0 : Math.max(...branch.edges.flatMap(([top], index) => (edges[index] ? [edges[index][1] + cards.rowGap - top] : [])))
        for (const one of branch.spots) one.top += shift
        for (const [index, [top, bottom]] of branch.edges.entries()) {
          const own = edges[index]
          edges[index] = own ? [own[0], Math.max(own[1], bottom + shift)] : [top + shift, bottom + shift]
        }
        spots.push(...branch.spots)
        spot.children.push(branch.spot)
      }
      const middles = spot.children.map((one) => one.top + one.height / 2)
      if (middles.length > 0) spot.top = (middles[0]! + middles.at(-1)!) / 2 - height / 2
      return { spot, spots, edges: [[spot.top, spot.top + height], ...edges] }
    }
    const { spots, edges } = visit(part.root, 1)
    const top = Math.min(...edges.map(([one]) => one))
    for (const spot of spots) spot.top -= top
    return { spots, height: Math.max(...edges.map(([, bottom]) => bottom)) - top }
  }

  /** Découpe l'arbre en parties qui tiennent chacune sur une page. undefined si une case est trop haute. */
  #cut(cards: Cards, columns: number, room: number): Part[] | undefined {
    const parts: Part[] = []
    const queue: { root: PrintNode; from?: string }[] = [{ root: this.#tree.root }]
    for (const { root, from: origin } of queue) {
      let [rest, from, rank] = [root.children as readonly PrintNode[], origin, 0]
      do {
        const key = `${root.key}#${rank}`
        const attempt = (children: readonly PrintNode[], open: ReadonlySet<PrintNode>): Part | undefined => {
          const part = { key, root, children, open, ...(from !== undefined && { from }), ...(children.length < rest.length && { next: `${root.key}#${rank + 1}` }) }
          const { spots, height } = this.lay(part, cards)
          return height <= room ? { ...part, height, depth: Math.max(...spots.map(({ column }) => column)), count: spots.length } : undefined
        }
        const alone = new Set([root])
        let part = attempt(rest, alone)
        if (!part && rest.length > 1) {
          // Une fratrie plus haute que la page se partage.
          let [low, high] = [0, rest.length - 1]
          while (low < high) {
            const middle = Math.ceil((low + high) / 2)
            if (attempt(rest.slice(0, middle), alone)) low = middle
            else high = middle - 1
          }
          part = low > 0 ? attempt(rest.slice(0, low), alone) : undefined
        }
        if (!part) return undefined
        part = this.#unfold(part, columns, attempt)
        parts.push(part)
        const drawn: PrintNode[] = [...part.children]
        for (const node of drawn) {
          if (part.open.has(node)) drawn.push(...node.children)
          else if (node.children.length > 0) queue.push({ root: node, from: key })
        }
        ;[rest, from, rank] = [rest.slice(part.children.length), key, rank + 1]
      } while (rest.length > 0)
    }
    return parts
  }

  /** Ajoute des suites à une partie, génération par génération, tant que la page a de la place. */
  #unfold(start: Part, columns: number, attempt: (children: readonly PrintNode[], open: ReadonlySet<PrintNode>) => Part | undefined): Part {
    let part = start
    let level = start.children
    for (let column = 2; column < columns && level.length > 0; column++) {
      const able = level.filter((node) => node.children.length > 0)
      const whole = able.length > 0 ? attempt(part.children, new Set([...part.open, ...able])) : undefined
      if (whole) part = whole
      else for (const node of able) part = attempt(part.children, new Set([...part.open, node])) ?? part
      level = able.filter((node) => part.open.has(node)).flatMap(({ children }) => children)
    }
    return part
  }

  #plan(sheet: Sheet, cards: Cards, band: number, mode: Mode): Plan | undefined {
    const width = sheet.width - 2 * sheet.margin
    const room = sheet.height - 2 * sheet.margin - band - footHeight(sheet)
    const fitting = Math.floor((width + cards.columnGap) / (cards.width + cards.columnGap))
    const columns = HOME_PAPERS.some((one) => one === this.#setup.paper) ? Math.min(fitting, HOME_COLUMNS) : fitting
    if (columns < 2) return undefined
    const parts = this.#cut(cards, columns, room - cards.head)
    if (!parts || (mode === 'tree' && parts.length > 1)) return undefined
    // Les parties se suivent de haut en bas, puis à côté tant que la page est assez large.
    const placed: Placed[] = []
    let [page, left, top, strip] = [1, 0, 0, 0]
    for (const part of parts) {
      const [wide, high] = [cards.across(part.depth), cards.head + part.height]
      if (top > 0 && (top + cards.between + high > room || left + wide > width)) [left, top, strip] = [left + strip + cards.between * 2, 0, 0]
      if (left + wide > width) [page, left] = [page + 1, 0]
      if (top > 0) top += cards.between
      placed.push({ part, page, left, top })
      ;[top, strip] = [top + high, Math.max(strip, wide)]
    }
    if (mode === 'page' && page > 1) return undefined
    // Un petit arbre grandit jusqu'aux bords de la feuille.
    const growth = Math.min(
      MAX_GROWTH[this.#setup.paper],
      width / Math.max(...placed.map((one) => one.left + cards.across(one.part.depth))),
      room / Math.max(...placed.map((one) => one.top + cards.head + one.part.height)),
    )
    return { sheet, cards, pages: page, placed, growth, isForced: cards.isForced }
  }

  /** Le moins de pages, puis des mots entiers, puis le plus grand texte. */
  best(bandOf: (sheet: Sheet, isSingle: boolean) => number): Plan {
    const every = CARD_WIDTHS.map((width) => new Cards(width, this.#setup))
    // Dans un livre, une page montre un arbre d'un seul tenant, ou moins de générations.
    for (const mode of this.#setup.isInBook ? MODES.slice(0, 1) : MODES) {
      let best: Plan | undefined
      for (const isWide of this.#setup.isInBook ? [false] : [true, false]) {
        const sheet = sheetOf(this.#setup.paper, isWide)
        const band = bandOf(sheet, mode !== 'pages')
        for (const cards of every) {
          const plan = this.#plan(sheet, cards, band, mode)
          if (!plan || (mode === 'pages' && plan.pages === 1)) continue
          if (!best || isBetter(plan, best)) best = plan
        }
      }
      if (best) return best
    }
    throw tooTall()
  }
}

/** Dessine un arbre sur autant de pages qu'il faut, sans jamais réduire le texte. */
export function drawTree(tree: PrintTree, heading: Heading, setup: DrawingSetup): PrintedDrawing {
  const planner = new TreePlanner(tree, setup)
  const { small } = TEXT_SIZES[setup.textSize]
  const bandOf = (sheet: Sheet, isSingle: boolean) => (isSingle ? titleBand(heading, sheet, setup) : reminderBand(heading.title, sheet, setup))
  const { sheet, cards, pages, placed, growth } = planner.best((one, isSingle) => bandOf(one, isSingle).height)
  const band = bandOf(sheet, pages === 1)
  const { margin } = sheet

  /** Page où la suite d'une personne est dessinée, sinon celle où elle est. */
  const pageOfKey = new Map<string, number>()
  const laid = placed.map((one) => ({ ...one, ...planner.lay(one.part, cards) }))
  for (const { spots, page } of laid) for (const { node } of spots) if (!node.sameAs) pageOfKey.set(node.key, page)
  for (const { part, page } of laid.toReversed()) {
    pageOfKey.set(part.root.key, page)
    pageOfKey.set(part.key, page)
  }

  const draw = (page: number, pageOf: PageOf): PrintMark[] => {
    const mine = laid.filter((one) => one.page === page)
    const marks: PrintMark[] = [...band.marks]
    const width = Math.max(...mine.map(({ part, left: x }) => x + cards.across(part.depth)))
    const used = Math.max(...mine.map(({ top, part }) => top + cards.head + part.height)) * growth
    // Seule, la page est centrée. Sinon, chaque page commence au même endroit.
    const spare = pages === 1 ? [sheet.width - 2 * margin - width * growth, sheet.height - 2 * margin - band.height - footHeight(sheet) - used] : [0, 0]
    const [left, start] = [margin + spare[0]! / 2, margin + band.height + spare[1]! / 2]
    for (const { part, spots, top, left: shift } of mine) {
      const columnX = (column: number) => left + (shift + (column - 1) * (cards.width + cards.columnGap)) * growth
      const origin = start + top * growth
      for (let column = 1; column <= part.depth; column++) {
        const title = wrap([[{ text: tree.columnTitle(part.root.generation + column - 1), role: 'soft', size: small }]], cards.width, setup.ruler)
        marks.push(...writeLines(title.lines.slice(0, 1), columnX(column), origin, () => undefined, growth))
      }
      const y = (value: number) => origin + (cards.head + value) * growth
      for (const spot of spots) {
        const from: [number, number] = [columnX(spot.column) + cards.width * growth, y(spot.top + spot.height / 2)]
        const bend = from[0] + (cards.columnGap * growth) / 2
        for (const child of spot.children) {
          const to: [number, number] = [columnX(child.column), y(child.top + child.height / 2)]
          marks.push({
            kind: 'line', width: 0.35 * growth, points: Math.abs(from[1] - to[1]) < 0.01 ? [from, to] : [from, [bend, from[1]], [bend, to[1]], to],
            ...(child.node.branch && { branch: child.node.branch }), ...(child.node.isDashed && { isDashed: true }),
          })
        }
      }
      for (const { node, column, top: at, height, text } of spots) {
        const [x, cardTop] = [columnX(column), y(at)]
        marks.push({
          kind: 'card', x, y: cardTop, width: cards.width * growth, height: height * growth, radius: 1.6 * cards.unit * growth,
          ...(node.branch && { branch: node.branch }), ...(node === tree.root && { isCenter: true }),
        })
        let inner = x + cards.padding.x * growth
        if (node.portrait) {
          marks.push({ kind: 'image', key: node.portrait, x: inner, y: cardTop + ((height - cards.side) / 2) * growth, size: cards.side * growth })
          inner += (cards.side + 2 * cards.unit) * growth
        }
        marks.push(...writeLines(text.lines, inner, cardTop + ((height - text.height) / 2) * growth, pageOf, growth))
      }
    }
    return marks
  }

  const entries = laid.map(({ part }): SummaryEntry => {
    const [first, last] = [part.root.generation, part.root.generation + part.depth - 1]
    return {
      name: part.root.name, to: part.key,
      detail: [!part.key.endsWith('#0') && tree.moreLabel, last > first ? `générations ${first} à ${last}` : `génération ${first}`, plural(part.count, 'personne')].filter(Boolean).join(', '),
    }
  })
  const drawn: DrawnPages = { sheet, growth, count: pages, pageOf: (to) => pageOfKey.get(to), draw, entries }
  return assemble(drawn, heading, setup)
}
