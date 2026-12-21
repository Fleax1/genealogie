import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { parseGedcom } from '../../core/gedcom/parse.ts'

export const encode = (text: string) => new Uint8Array(Buffer.from(text, 'utf8'))

/** Entoure des lignes d'un en-tête et d'une fin valides. */
export function gedcom(version: string, ...lines: string[]): string {
  const head = ['0 HEAD', '1 GEDC', `2 VERS ${version}`, '1 SOUR ARBRE_FICTIF']
  return `${[...head, ...lines, '0 TRLR'].join('\n')}\n`
}

export const parse = (version: string, ...lines: string[]) => parseGedcom(encode(gedcom(version, ...lines)))

/** Réécrit des structures en lignes, pour les comparer facilement. */
export function toLines(structures: readonly GedcomStructure[], level = 0): string[] {
  return structures.flatMap(({ xref, tag, payload, pointer, children }) => {
    const value = pointer ?? payload?.replaceAll('\n', '⏎')
    const line = [level, xref, tag, value].filter((part) => part !== undefined).join(' ')
    return [line, ...toLines(children, level + 1)]
  })
}

/** Lignes des enregistrements, sans l'en-tête ni la fin. */
export const recordLines = (version: string, ...lines: string[]) =>
  toLines(parse(version, ...lines).records.filter(({ tag }) => tag !== 'HEAD' && tag !== 'TRLR'))
