import { BRANCH_LABELS, BRANCHES, type Branch } from '../tree/ancestors.ts'
import { formatNumber } from '../text/numbers.ts'
import { PAPER_SIZES, PrintError, TEXT_SIZES, type Paper, type PrintedDrawing, type PrintMark, type TextRole, type TextSize, type Theme } from './print.ts'

/** Outils communs aux arbres imprimés : mesure du texte, retour à la ligne, titre, légende et sommaire. */

/** Largeur d'un texte écrit à la taille 1. Le serveur la lit dans la police du thème. */
export type Ruler = (text: string, isStrong: boolean) => number

export interface DrawingSetup {
  paper: Paper
  theme: Theme
  textSize: TextSize
  ruler: Ruler
  /** Nom de l'arbre et jour d'impression, en bas de page. */
  tree: string
  day: string
  /** Dessin placé dans un livre : feuille debout, sans pied de page. */
  isInBook?: true
}

/** Un point typographique, en millimètres. */
export const POINT = 25.4 / 72
const LINE_HEIGHT = 1.26
/** De la hauteur d'une ligne à sa ligne de base. */
const BASELINE = 0.95

/** Morceau de texte d'un seul tenant. `to` : personne dont le numéro de page complète le texte, à la place de PAGE. */
export interface Run {
  text: string
  role: TextRole
  size: number
  to?: string
}
export interface TextLine {
  runs: (Run & { x: number })[]
  width: number
  height: number
}
export interface TextBlock {
  lines: TextLine[]
  width: number
  height: number
  /** Un mot trop long a dû être coupé. */
  isForced: boolean
}

/** Tient la place d'un numéro de page, connu une fois les pages faites. */
export const PAGE = 'page\u00A0000'
/** Début d'une case qui reprend une personne déjà dessinée. */
export const RESUMED = `Suite\u00A0de\u00A0la\u00A0${PAGE}`
/** « Voir le numéro 8 (page 3) », et des mots plutôt qu'un numéro quand la suite est sur la même page. */
const fillPage = (text: string, page: number | undefined) =>
  page !== undefined ? text.replace(PAGE, `page\u00A0${page}`)
    : text.replace(`(${PAGE})`, '').replace(RESUMED, 'Cité\u00A0plus\u00A0tôt').replace(PAGE, 'plus\u00A0loin').trimEnd()

const isStrong = (role: TextRole) => role === 'title' || role === 'strong'
export const widthOf = (ruler: Ruler, { text, role, size }: Pick<Run, 'text' | 'role' | 'size'>) => ruler(text, isStrong(role)) * size * POINT

/** Marge pour l'approche des lettres, que la mesure ignore. */
const TOLERANCE = 0.985

/** Coupe des paragraphes en lignes. Un mot ne se coupe que s'il est plus large que la place, d'abord après un trait d'union. */
export function wrap(paragraphs: readonly (readonly Run[])[], space: number, ruler: Ruler): TextBlock {
  const room = space * TOLERANCE
  const lines: TextLine[] = []
  let isForced = false
  for (const runs of paragraphs) {
    let line: TextLine = { runs: [], width: 0, height: 0 }
    const flush = () => {
      if (line.runs.length > 0) lines.push(line)
      line = { runs: [], width: 0, height: 0 }
    }
    const place = (run: Run, word: string) => {
      const last = line.runs.at(-1)
      const isSame = last !== undefined && last.role === run.role && last.size === run.size && last.to === run.to
      const text = isSame ? `${last.text} ${word}` : word
      const x = isSame ? last.x : last ? line.width + widthOf(ruler, { ...run, text: ' ' }) : 0
      const width = x + widthOf(ruler, { ...run, text })
      if (width > room && last) return false
      if (isSame) last.text = text
      else line.runs.push({ ...run, text: word, x })
      line.width = width
      line.height = Math.max(line.height, run.size * POINT * LINE_HEIGHT)
      return true
    }
    for (const run of runs) {
      for (const word of run.text.split(/[ \n\t]+/).filter(Boolean)) {
        let rest = word
        while (rest !== '') {
          if (widthOf(ruler, { ...run, text: rest }) <= room) {
            if (!place(run, rest)) {
              flush()
              place(run, rest)
            }
            break
          }
          flush()
          isForced = true
          const letters = [...rest]
          let end = 1
          while (end < letters.length && widthOf(ruler, { ...run, text: letters.slice(0, end + 1).join('') }) <= room) end++
          const hyphen = letters.slice(0, end).lastIndexOf('-') + 1
          const cut = hyphen > 0 ? hyphen : end
          place(run, letters.slice(0, cut).join(''))
          flush()
          rest = letters.slice(cut).join('')
        }
      }
    }
    flush()
  }
  return { lines, isForced, width: Math.max(0, ...lines.map(({ width }) => width)), height: lines.reduce((sum, { height }) => sum + height, 0) }
}

/** Numéro de page d'un renvoi, une fois toutes les pages faites. undefined s'il est sur la même page. */
export type PageOf = (to: string) => number | undefined

/** Écrit des lignes depuis un coin haut gauche. `scale` : agrandissement du dessin. */
export function writeLines(lines: readonly TextLine[], x: number, y: number, pageOf: PageOf, scale = 1): PrintMark[] {
  let top = y
  return lines.flatMap(({ runs, height }) => {
    // Des tailles mêlées partagent la ligne de base de la plus grande.
    const base = top + (height / LINE_HEIGHT) * BASELINE * scale
    const marks = runs.map(({ text, role, size, to, x: shift }): PrintMark => {
      const page = to === undefined ? undefined : pageOf(to)
      return { kind: 'text', x: x + shift * scale, y: base, size: size * scale, role, text: to === undefined ? text : fillPage(text, page), ...(page !== undefined && { page }) }
    })
    top += height * scale
    return marks
  })
}

/** Ce qui grandit avec la feuille : titre, marges, légende. Une affiche se lit de plus loin. */
const SHEET_SCALE: Record<Paper, number> = { a4: 1, a3: 1.2, a2: 1.6, a1: 2.2, a0: 3 }
/** Agrandissement permis pour qu'un petit arbre remplisse sa feuille. */
export const MAX_GROWTH: Record<Paper, number> = { a4: 1.3, a3: 1.6, a2: 2.2, a1: 3.1, a0: 4.4 }

export interface Sheet {
  width: number
  height: number
  margin: number
  scale: number
}
export function sheetOf(paper: Paper, isWide: boolean): Sheet {
  const [short, long] = PAPER_SIZES[paper]
  const scale = SHEET_SCALE[paper]
  return { width: isWide ? long : short, height: isWide ? short : long, margin: 11 * scale, scale }
}

export interface Heading {
  title: string
  subtitle: string
  /** Branches dont la couleur est expliquée. */
  legend: readonly Branch[]
}
export interface Band {
  marks: PrintMark[]
  height: number
}

/** Titre de la première page, sur toute la largeur, avec la légende. */
export function titleBand({ title, subtitle, legend }: Heading, sheet: Sheet, { ruler, theme, textSize }: DrawingSetup): Band {
  const { scale, margin } = sheet
  const { body } = TEXT_SIZES[textSize]
  const room = sheet.width - 2 * margin
  const isCentered = theme === 'decorative'
  const text = wrap([[{ text: title, role: 'title', size: 2 * body * scale }], [{ text: subtitle, role: 'accent', size: body * scale }]], room, ruler)
  const marks: PrintMark[] = []
  let y = margin
  for (const line of text.lines) {
    marks.push(...writeLines([line], margin + (isCentered ? (room - line.width) / 2 : 0), y, () => undefined))
    y += line.height
  }
  if (legend.length > 0) {
    const size = body * 0.9 * scale
    const side = 3 * scale
    const items = BRANCHES.filter((one) => legend.includes(one)).map((branch) => ({ branch, width: side * 1.6 + widthOf(ruler, { text: BRANCH_LABELS[branch], role: 'body', size }) }))
    const gap = 6 * scale
    const height = size * POINT * 1.5
    y += 1.5 * scale
    let [x, row] = [0, [] as { branch: Branch; x: number }[]]
    const flush = () => {
      const shift = margin + (isCentered ? (room - x + gap) / 2 : 0)
      for (const one of row) {
        marks.push({ kind: 'swatch', x: shift + one.x, y: y + (height - side) / 2, size: side, branch: one.branch })
        marks.push({ kind: 'text', x: shift + one.x + side * 1.6, y: y + height / 2 + size * POINT * 0.36, text: BRANCH_LABELS[one.branch], size, role: 'body' })
      }
      y += height
      ;[x, row] = [0, []]
    }
    for (const { branch, width } of items) {
      if (x > 0 && x + width > room) flush()
      row.push({ branch, x })
      x += width + gap
    }
    flush()
  }
  return { marks, height: y - margin + 5 * scale }
}

/** Rappel du titre, en haut des pages suivantes. */
export function reminderBand(text: string, sheet: Sheet, { ruler, textSize }: DrawingSetup): Band {
  const { lines, height } = wrap([[{ text, role: 'soft', size: TEXT_SIZES[textSize].small * sheet.scale }]], sheet.width - 2 * sheet.margin, ruler)
  return { marks: writeLines(lines, sheet.margin, sheet.margin * 0.8, () => undefined), height: height + 2.5 * sheet.scale }
}

/** Place prise en bas de page. */
export const footHeight = ({ scale }: Sheet) => 5 * scale
function foot(sheet: Sheet, page: number, count: number, { tree, day, ruler, textSize }: DrawingSetup): PrintMark[] {
  const size = TEXT_SIZES[textSize].small * sheet.scale
  const right = `Page ${formatNumber(page)} sur ${formatNumber(count)}`
  const width = widthOf(ruler, { text: right, role: 'soft', size })
  const y = sheet.height - sheet.margin * 0.8
  const { lines: [line] } = wrap([[{ text: `${tree}, ${day}`, role: 'soft', size }]], sheet.width - 2 * sheet.margin - width - 6 * sheet.scale, ruler)
  return [
    ...writeLines(line ? [line] : [], sheet.margin, y - size * POINT * BASELINE, () => undefined),
    { kind: 'text', x: sheet.width - sheet.margin - width, y, text: right, size, role: 'soft' },
  ]
}

export interface SummaryEntry {
  name: string
  detail: string
  to: string
}

/** Sommaire en tête d'un document de plusieurs pages, sur autant de pages qu'il faut. */
function summary(entries: readonly SummaryEntry[], heading: Heading, sheet: Sheet, setup: DrawingSetup, pageOf: PageOf): PrintMark[][] {
  const { ruler, textSize } = setup
  const { scale, margin } = sheet
  const [body, small] = [TEXT_SIZES[textSize].body * scale, TEXT_SIZES[textSize].small * scale]
  const title = titleBand(heading, sheet, setup)
  const isWide = sheet.width > sheet.height
  const gap = 10 * scale
  const width = isWide ? (sheet.width - 2 * margin - gap) / 2 : sheet.width - 2 * margin
  const bottom = sheet.height - margin - footHeight(sheet)
  const reference = (text: string) => ({ text, role: 'accent' as const, size: body })
  const number = widthOf(ruler, reference(PAGE)) + 3 * scale
  const pages: PrintMark[][] = [[...title.marks]]
  let [y, column] = [margin + title.height, 0]
  const head = wrap([[{ text: 'Sommaire', role: 'strong', size: body * 1.3 }]], width, ruler)
  pages[0]!.push(...writeLines(head.lines, margin, y, () => undefined))
  y += head.height + 2 * scale
  let top = y
  for (const { name, detail, to } of entries) {
    const text = wrap([[{ text: name, role: 'strong', size: body }, { text: detail, role: 'soft', size: small }]], width - number, ruler)
    if (y + text.height > bottom && y > top) {
      if (isWide && column === 0) column = 1
      else {
        column = 0
        pages.push([])
        top = margin
      }
      y = top
    }
    const x = margin + column * (width + gap)
    const page = pageOf(to)!
    const label = `page\u00A0${page}`
    pages.at(-1)!.push(
      ...writeLines(text.lines, x, y, () => undefined),
      { kind: 'text', x: x + width - widthOf(ruler, reference(label)), y: y + body * POINT * BASELINE, page, ...reference(label) },
      { kind: 'line', points: [[x, y + text.height + 1.2 * scale], [x + width, y + text.height + 1.2 * scale]], width: 0.15 * scale },
    )
    y += text.height + 2.6 * scale
  }
  return pages
}

export interface DrawnPages {
  sheet: Sheet
  growth: number
  count: number
  /** Page de chaque renvoi, 1 pour la première page dessinée. */
  pageOf: (to: string) => number | undefined
  draw: (page: number, pageOf: PageOf) => PrintMark[]
  entries: readonly SummaryEntry[]
}

/** Assemble le document : sommaire s'il y a plusieurs parties, dessins, pieds de page. */
export function assemble({ sheet, growth, count, pageOf: drawnPage, draw, entries }: DrawnPages, heading: Heading, setup: DrawingSetup): PrintedDrawing {
  // Sans entrée, les pages se suivent simplement : un sommaire n'aiderait pas.
  const isSingle = count === 1 || entries.length === 0
  // Le nombre de pages du sommaire ne dépend pas des numéros qu'il donne.
  const before = isSingle ? 0 : summary(entries, heading, sheet, setup, () => 1).length
  const pageFrom = (here?: number): PageOf => (to) => {
    const page = drawnPage(to)
    return page === undefined || page === here ? undefined : page + before
  }
  const pages = [
    ...(isSingle ? [] : summary(entries, heading, sheet, setup, pageFrom())),
    ...Array.from({ length: count }, (_, index) => draw(index + 1, pageFrom(index + 1))),
  ]
  const { body, small } = TEXT_SIZES[setup.textSize]
  return {
    width: sheet.width, height: sheet.height, points: { body: body * growth, small: small * growth },
    pages: pages.map((marks, index) => [...marks, ...(setup.isInBook ? [] : foot(sheet, index + 1, pages.length, setup))]),
  }
}

/** Une case plus haute que la page : rien ne peut la découper sans couper un texte. */
export const tooTall = () => new PrintError('Une case ne tient pas sur la page. Choisis un papier plus grand, ou moins de contenu.')
