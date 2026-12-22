import type { GedcomStructure } from './model.ts'

/** Écrit des structures en lignes GEDCOM. La lecture est dans parse.ts. */

export type GedcomVersion = '7.0' | '5.5.1'

/** Le 5.5.1 limite une ligne à 255 caractères, niveau et tag compris. Une arobase y est doublée. */
const MAX_VALUE = 200
/** Interdits par les deux versions. La tabulation est permise. */
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
const CALENDAR = /(@#D[A-Z ]+@)/

/** Coupe une valeur trop longue au milieu d'un mot : beaucoup de logiciels retirent les espaces au bord d'une ligne. */
function cut(text: string): string[] {
  const parts: string[] = []
  let rest = text
  while (rest.replaceAll('@', '@@').length > MAX_VALUE) {
    let at = Math.min(MAX_VALUE, rest.length - 1)
    while (rest.slice(0, at).replaceAll('@', '@@').length > MAX_VALUE) at--
    const longest = at
    const isBad = (one: number) => /\s/.test(rest[one - 1]!) || /\s/.test(rest[one]!) || /[\uDC00-\uDFFF]/.test(rest[one]!)
    while (at > 1 && isBad(at)) at--
    // Que des espaces : autant couper n'importe où.
    if (at <= 1) at = longest
    parts.push(rest.slice(0, at))
    rest = rest.slice(at)
  }
  return [...parts, rest]
}

/** En 5.5.1, toute arobase est doublée, sauf celles d'un calendrier : « @#DJULIAN@ 1 JAN 1700 ». */
const escape551 = (tag: string, text: string) =>
  (tag === 'DATE' ? text.split(CALENDAR).map((part, rank) => (rank % 2 === 1 ? part : part.replaceAll('@', '@@'))).join('') : text.replaceAll('@', '@@'))

function* linesOf({ tag, xref, payload, pointer, children }: GedcomStructure, level: number, version: GedcomVersion): Generator<string> {
  const start = [level, xref, tag].filter((part) => part !== undefined).join(' ')
  const write = (head: string, value: string) => (value === '' ? head : `${head} ${value}`)
  if (pointer !== undefined || payload === undefined) {
    yield write(start, pointer ?? '')
  } else {
    const rows = payload.replace(/\r\n?/g, '\n').replace(CONTROLS, '').split('\n')
    for (const [rank, row] of rows.entries()) {
      const head = rank === 0 ? start : `${level + 1} CONT`
      if (version === '7.0') {
        yield write(head, row.replace(/^@/, '@@'))
        continue
      }
      for (const [piece, text] of cut(row).entries()) yield write(piece === 0 ? head : `${level + 1} CONC`, escape551(tag, text))
    }
  }
  for (const child of children) yield* linesOf(child, level + 1, version)
}

/** Un morceau de fichier par enregistrement. */
export function* writeGedcom(records: Iterable<GedcomStructure>, version: GedcomVersion): Generator<string> {
  // La version 7 recommande cette marque. Des logiciels anciens la prennent pour du texte.
  if (version === '7.0') yield '\uFEFF'
  const end = version === '7.0' ? '\n' : '\r\n'
  for (const record of records) yield [...linesOf(record, 0, version)].map((line) => line + end).join('')
}
