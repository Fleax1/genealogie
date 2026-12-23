import { childOf, VOID_POINTER, type GedcomStructure } from '../gedcom/model.ts'
import { PORTRAIT_TAG } from '../edit/photos.ts'
import { searchKey } from '../text/text.ts'

/**
 * Fusion d'une fiche à trois versions : celle du fichier précédent (`base`), celle de l'arbre (`mine`) et celle du nouveau
 * fichier (`file`). Ce qu'un seul côté a changé est repris. Ce que les deux ont changé autrement est un conflit, que
 * l'utilisateur tranche ligne par ligne. Rien ne se perd sans qu'un des deux côtés l'ait retiré.
 */

export type Side = 'mine' | 'file'

/** Une information changée des deux côtés. null si ce côté l'a retirée. */
export interface RecordConflict {
  mine: GedcomStructure | null
  file: GedcomStructure | null
}
export interface RecordChoices {
  /** Faux pour refuser ce que le fichier change, hors conflits. */
  takesChanges: boolean
  /** Choix pour le énième conflit de la fiche. */
  pick: (rank: number) => Side
}
export interface MergedRecord {
  structure: GedcomStructure
  conflicts: RecordConflict[]
}

type Node = GedcomStructure | null

/** Liens de famille : leur présence se décide pour les deux fiches à la fois, dans merge-tree.ts. */
export const FAMILY_LINKS: ReadonlySet<string> = new Set(['HUSB', 'WIFE', 'CHIL', 'FAMC', 'FAMS'])
/** Leurs parties n'ont de sens qu'ensemble : un lieu corrigé ne garde pas les coordonnées de l'ancien. */
const WHOLE = new Set(['DATE', 'SDATE', 'PLAC', 'MAP', 'AGE', 'ADDR', 'CHAN', 'CREA', 'CROP', 'FILE', 'PEDI', 'STAT', PORTRAIT_TAG])
const NAME_PARTS = new Set(['NPFX', 'GIVN', 'SPFX', 'SURN', 'NSFX'])
/** Une fiche n'en a qu'un, sauf versions qui se contredisent. */
const SINGLE_IN_RECORD = new Set(['SEX', 'BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'MARR', 'DIV', 'ANUL', 'RESN', 'CHAN', 'CREA', PORTRAIT_TAG, 'ABBR', 'AUTH', 'PUBL', 'TEXT', 'DATA', '_REGISTER', '_VIEW', '_LINK'])
/** Dans une ligne, seuls ceux-ci se répètent. */
const REPEATED = new Set(['NOTE', 'SNOTE', 'SOUR', 'OBJE', 'ASSO', 'UID', 'EXID', 'REFN', 'PHON', 'EMAIL', 'FAX', 'WWW', 'TRAN', 'TEXT', 'FILE', 'EVEN', 'CALN', 'ALIA', 'REPO'])
const isSingle = (parent: GedcomStructure, tag: string) =>
  (parent.xref !== undefined ? SINGLE_IN_RECORD.has(tag) || (tag === 'TITL' && parent.tag === 'SOUR') : !REPEATED.has(tag) && !tag.startsWith('_'))

const prints = new WeakMap<GedcomStructure, string>()
/** Contenu d'une structure, sans sa place dans le fichier ni son identifiant. */
export function printOf(one: GedcomStructure): string {
  let text = prints.get(one)
  if (text === undefined) {
    text = `${JSON.stringify([one.tag, one.payload ?? null, one.pointer ?? null])}(${one.children.map(printOf).join()})`
    prints.set(one, text)
  }
  return text
}
/** Même contenu. Compare sans écrire d'empreinte : presque toutes les fiches d'un réimport sont identiques. */
export function isSame(a: Node, b: Node): boolean {
  if (a === b) return true
  if (a === null || b === null || a.tag !== b.tag || a.payload !== b.payload || a.pointer !== b.pointer || a.children.length !== b.children.length) return false
  return a.children.every((child, rank) => isSame(child, b.children[rank]!))
}

const valueOf = (one: GedcomStructure) =>
  JSON.stringify([one.payload ?? '', one.pointer ?? '', one.tag === 'NAME' ? one.children.filter(({ tag }) => NAME_PARTS.has(tag)).map(printOf) : []])
const EMPTY_VALUE = JSON.stringify(['', '', []])

interface Merged {
  node: Node
  isConflict: boolean
}

/** Trois versions d'une même ligne. `prefer` tranche les conflits. */
function mergeNode(base: Node, mine: Node, file: Node, prefer: Side): Merged {
  if (isSame(mine, file)) return { node: mine, isConflict: false }
  if (base && isSame(base, mine)) return { node: file, isConflict: false }
  if (base && isSame(base, file)) return { node: mine, isConflict: false }
  const preferred = prefer === 'mine' ? mine : file
  if (!mine || !file) return base ? { node: preferred, isConflict: true } : { node: mine ?? file, isConflict: false }

  const [was, is, next] = [base ? valueOf(base) : EMPTY_VALUE, valueOf(mine), valueOf(file)]
  if (WHOLE.has(mine.tag)) {
    // Même date ou même lieu, avec une précision d'un seul côté.
    if (is === next && mine.children.length === 0) return { node: file, isConflict: false }
    if (is === next && file.children.length === 0) return { node: mine, isConflict: false }
    return { node: preferred, isConflict: true }
  }
  const isConflict = is !== next && is !== was && next !== was
  const side = isConflict ? preferred! : is === was ? file : mine
  const others = ({ tag }: GedcomStructure) => mine.tag !== 'NAME' || !NAME_PARTS.has(tag)
  const list = mergeList(mine, base?.children.filter(others) ?? [], mine.children.filter(others), file.children.filter(others), (b, m, f) => mergeNode(b, m, f, prefer))
  const node = { ...side, children: [...side.children.filter((child) => !others(child)), ...list.children] }
  return { node: isSame(node, mine) ? mine : isSame(node, file) ? file : node, isConflict: isConflict || list.isConflict }
}

const dateOf = (one: GedcomStructure) => childOf(one, 'DATE')?.payload ?? ''
const typeOf = (one: GedcomStructure) => searchKey(childOf(one, 'TYPE')?.payload ?? '')
/** Ce qui désigne une ligne parmi celles du même tag : la fiche visée, ou le texte. */
function subjectOf(one: GedcomStructure): string | undefined {
  if (one.pointer !== undefined && one.pointer !== VOID_POINTER) return one.pointer
  const text = searchKey(one.payload ?? childOf(one, 'PHRASE')?.payload ?? '')
  return text === '' || text === 'y' ? undefined : `${text} ${typeOf(one)}`
}
const isLink = ({ pointer }: GedcomStructure) => pointer !== undefined && pointer !== VOID_POINTER

/** Rang, dans `after`, de ce qu'est devenue chaque ligne de `before`. -1 si elle a été retirée. */
function align(before: readonly GedcomStructure[], after: readonly GedcomStructure[]): number[] {
  const found = before.map(() => -1)
  const free = new Set(after.keys())
  const pass = (keyOf: (one: GedcomStructure) => string | undefined) => {
    if (free.size === 0) return
    const waiting = new Map<string, number[]>()
    for (const at of free) {
      const key = keyOf(after[at]!)
      if (key !== undefined) waiting.set(`${after[at]!.tag} ${key}`, [...(waiting.get(`${after[at]!.tag} ${key}`) ?? []), at])
    }
    for (const [rank, one] of before.entries()) {
      if (found[rank]! >= 0) continue
      const key = keyOf(one)
      const at = key === undefined ? undefined : waiting.get(`${one.tag} ${key}`)?.shift()
      if (at === undefined) continue
      found[rank] = at
      free.delete(at)
    }
  }
  pass(printOf)
  pass(subjectOf)
  pass((one) => dateOf(one) || undefined)
  // Le reste se suit dans l'ordre. Deux liens vers des fiches différentes ne sont jamais la même ligne corrigée.
  pass((one) => (isLink(one) ? undefined : ''))
  return found
}

/** Vrai si deux lignes ajoutées chacune de leur côté disent la même chose. */
const isSameAddition = (mine: GedcomStructure, file: GedcomStructure) => {
  if (mine.tag !== file.tag) return false
  if (isSame(mine, file)) return true
  const subject = subjectOf(mine)
  const [a, b] = [dateOf(mine), dateOf(file)]
  return subject === undefined ? a !== '' && a === b && subjectOf(file) === undefined && typeOf(mine) === typeOf(file) : subject === subjectOf(file) && (a === b || a === '' || b === '')
}

interface Cell extends Merged {
  tag: string
}

/** Trois versions d'une liste de lignes. `settle` fusionne une ligne. */
function mergeList(
  parent: GedcomStructure,
  base: readonly GedcomStructure[],
  mine: readonly GedcomStructure[],
  file: readonly GedcomStructure[],
  settle: (base: Node, mine: Node, file: Node) => Merged,
): { children: GedcomStructure[]; isConflict: boolean } {
  const [inMine, inFile] = [align(base, mine), align(base, file)]
  const [ofMine, ofFile] = [new Map<number, Cell>(), new Map<number, Cell>()]
  const add = (was: Node, at: number, to: number) => {
    const [own, other] = [mine[at] ?? null, file[to] ?? null]
    const cell: Cell = { tag: (was ?? own ?? other)!.tag, ...settle(was, own, other) }
    if (own) ofMine.set(at, cell)
    if (other) ofFile.set(to, cell)
    return cell
  }
  let isConflict = false
  for (const [rank, was] of base.entries()) {
    if (inMine[rank]! >= 0 || inFile[rank]! >= 0) isConflict = add(was, inMine[rank]!, inFile[rank]!).isConflict || isConflict
  }
  const known = new Set(base.map(({ tag }) => tag))
  const added = [...file.keys()].filter((at) => !ofFile.has(at))
  for (const [at, own] of mine.entries()) {
    if (ofMine.has(at)) continue
    let rank = added.findIndex((to) => isSameAddition(own, file[to]!))
    // Une naissance saisie des deux côtés est la même, même si les dates diffèrent.
    if (rank < 0 && isSingle(parent, own.tag) && !known.has(own.tag)) rank = added.findIndex((to) => file[to]!.tag === own.tag)
    isConflict = add(null, at, rank < 0 ? -1 : added.splice(rank, 1)[0]!).isConflict || isConflict
  }
  for (const to of added) isConflict = add(null, -1, to).isConflict || isConflict

  // L'ordre dit la préférence : celui de l'arbre, sauf si seul le fichier l'a changé.
  const isReordered = (places: readonly number[]) => {
    const last = new Map<string, number>()
    return base.some(({ tag }, rank) => {
      const at = places[rank]!
      if (at < 0) return false
      const before = last.get(tag) ?? -1
      last.set(tag, Math.max(before, at))
      return at < before
    })
  }
  const [mineFirst, fileFirst] = [mine.map((_, at) => ofMine.get(at)!), file.map((_, at) => ofFile.get(at)!)]
  const [lead, follow] = isReordered(inFile) && !isReordered(inMine) ? [fileFirst, mineFirst] : [mineFirst, fileFirst]
  const cells = [...lead]
  const placed = new Set(lead)
  for (const [rank, cell] of follow.entries()) {
    if (placed.has(cell)) continue
    placed.add(cell)
    // Juste après la ligne qui la précède dans sa version, sans couper une suite de lignes du même tag.
    let at = rank === 0 ? 0 : cells.indexOf(follow[rank - 1]!) + 1
    while (at > 0 && cells[at]?.tag === cells[at - 1]!.tag && cells[at]!.tag !== cell.tag) at++
    cells.splice(at, 0, cell)
  }
  return { children: withoutRepeats(cells.flatMap(({ node }) => node ?? []), mine, file), isConflict }
}

/** Une ligne corrigée d'un côté peut être celle que l'autre a ajoutée : elle ne figure pas plus de fois que dans l'une des deux versions. */
function withoutRepeats(list: GedcomStructure[], ...versions: (readonly GedcomStructure[])[]): GedcomStructure[] {
  const count = (one: readonly GedcomStructure[]) => {
    const totals = new Map<string, number>()
    for (const child of one) totals.set(printOf(child), (totals.get(printOf(child)) ?? 0) + 1)
    return totals
  }
  const allowed = versions.map(count)
  const seen = new Map<string, number>()
  return list.filter((child) => {
    const print = printOf(child)
    seen.set(print, (seen.get(print) ?? 0) + 1)
    return seen.get(print)! <= Math.max(1, ...allowed.map((totals) => totals.get(print) ?? 0))
  })
}

/** Fusionne une fiche. `base` est null si elle a été ajoutée des deux côtés. Les liens vers d'autres fiches doivent déjà parler des mêmes identifiants. */
export function mergeRecord(base: Node, mine: GedcomStructure, file: GedcomStructure, { takesChanges, pick }: RecordChoices): MergedRecord {
  const conflicts: RecordConflict[] = []
  const identity = file.xref ?? mine.xref
  const named = (one: GedcomStructure) => (one.xref === identity || identity === undefined ? one : { ...one, xref: identity })
  if (isSame(mine, file)) return { structure: named(mine), conflicts }
  if (base && isSame(base, file)) return { structure: named(mine), conflicts }
  if (base && isSame(base, mine)) return { structure: named(takesChanges ? file : mine), conflicts }

  const { children } = mergeList(mine, base?.children ?? [], mine.children, file.children, (was, own, other) => {
    // Un lien retiré d'un côté l'est pour les deux.
    if (FAMILY_LINKS.has((own ?? other)!.tag) && (!own || !other)) return { node: was ? null : (own ?? other), isConflict: false }
    const kept = mergeNode(was, own, other, 'mine')
    if (!kept.isConflict) return takesChanges || FAMILY_LINKS.has((own ?? other)!.tag) ? kept : { node: own, isConflict: false }
    const side = pick(conflicts.length)
    conflicts.push({ mine: own, file: other })
    return side === 'file' ? mergeNode(was, own, other, 'file') : takesChanges ? kept : { node: own, isConflict: true }
  })
  const next = named({ ...mine, children })
  return { structure: isSame(next, mine) ? named(mine) : isSame(next, file) ? named(file) : next, conflicts }
}
