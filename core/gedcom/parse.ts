import { decodeGedcom } from './encoding.ts'
import { convertFrom551 } from './convert551.ts'
import {
  childOf,
  GedcomError,
  type GedcomDataset,
  type GedcomStructure,
  type UnreadableLine,
} from './model.ts'
import { SPECIFICATION_VERSION, SUBSTRUCTURES } from './specification.ts'

// Espaces en tête et lignes vides : interdits en version 7, permis avant.
const LINE = /^\s*(\d{1,2}) +(?:(@[^@\s][^@]*@) +)?([A-Z0-9_]+)(?: (.*))?$/s
const POINTER = /^@[^@#\s][^@]*@$/

const LEGACY_TAGS = 'CONC CONT ROMN FONE AFN RFN RIN RELA SUBN CHAR BLOB WAC FAMF ANCE DESC ORDI'
const KNOWN_TAGS: ReadonlySet<string> = new Set([
  ...LEGACY_TAGS.split(' '),
  ...Object.values(SUBSTRUCTURES).flatMap((list) => list.split(' ').map((item) => item.split(':')[0]!)),
])

/** Vrai si le tag existe dans la norme ou suit la forme d'une extension. */
export const isPlausibleTag = (tag: string) => tag.startsWith('_') || KNOWN_TAGS.has(tag)

function readLines(text: string) {
  const records: GedcomStructure[] = []
  const unreadable: UnreadableLine[] = []
  const open: GedcomStructure[] = []
  let lineTotal = 0

  text.split(/\r\n|\n\r|\n|\r/).forEach((content, index) => {
    if (content.trim() === '') return
    lineTotal++
    const line = index + 1
    const match = LINE.exec(content)
    const level = Number(match?.[1])
    const tag = match?.[3] ?? ''
    // Un niveau impossible trahit souvent une note coupée par un retour à la ligne.
    const isJump = level > open.length
    if (!match || (isJump && (open.length === 0 || !isPlausibleTag(tag)))) {
      unreadable.push({ line, text: content })
      return
    }
    const structure: GedcomStructure = { tag, children: [], line, lineCount: 1 }
    if (match[2]) structure.xref = match[2]
    if (match[4]) structure.payload = match[4]
    open.length = Math.min(level, open.length)
    const parent = open.at(-1)
    if (parent) parent.children.push(structure)
    else records.push(structure)
    open.push(structure)
  })
  return { records, unreadable, lineTotal }
}

/** Rattache les lignes de suite à leur texte, retire les arobases doublées et repère les pointeurs. */
function decodePayloads(structure: GedcomStructure, isVersion7: boolean): void {
  const unescape = (value: string) => (isVersion7 ? value.replace(/^@@/, '@') : value)
  const continued: GedcomStructure[] = []
  structure.children = structure.children.filter((child) => {
    const isText = (child.tag === 'CONT' || child.tag === 'CONC') && !child.xref && child.children.length === 0
    if (isText) continued.push(child)
    return !isText
  })

  if (continued.length === 0 && structure.payload !== undefined && POINTER.test(structure.payload)) {
    structure.pointer = structure.payload
    delete structure.payload
  } else if (continued.length > 0 || structure.payload !== undefined) {
    let text = unescape(structure.payload ?? '')
    for (const { tag, payload = '' } of continued) {
      text += (tag === 'CONT' ? '\n' : '') + unescape(payload)
    }
    structure.payload = isVersion7 ? text : text.replaceAll('@@', '@')
    structure.lineCount += continued.length
  }
  for (const child of structure.children) decodePayloads(child, isVersion7)
}

function checkVersion(version: string | undefined, warnings: string[]): { isVersion7: boolean } {
  if (version === undefined) {
    warnings.push('La version de GEDCOM n’est pas indiquée. Le fichier est lu comme du 5.5.1.')
    return { isVersion7: false }
  }
  const major = Number(/^\d+/.exec(version)?.[0] ?? NaN)
  if (major > 7) {
    throw new GedcomError(
      'Ce fichier utilise une version de GEDCOM plus récente que la 7, que l’appli ne lit pas. ' +
        'Exporte-le de nouveau en GEDCOM 7 ou 5.5.1.',
    )
  }
  if (major === 7) {
    if (!/^7\.0(\.\d+)?$/.test(version)) {
      warnings.push(
        `Version 7 inconnue de l’appli, qui suit la ${SPECIFICATION_VERSION}. Le fichier est lu, vérifie le rapport.`,
      )
    }
    return { isVersion7: true }
  }
  if (!/^5\.5(\.\d+)?$/.test(version)) {
    warnings.push('Version de GEDCOM ancienne ou inconnue. Le fichier est lu comme du 5.5.1.')
  }
  return { isVersion7: false }
}

/** Lit un fichier GEDCOM 5.5.1 ou 7 et le rend au format 7. */
export function parseGedcom(bytes: Uint8Array): GedcomDataset {
  const { text, encoding, warnings } = decodeGedcom(bytes)
  const { records, unreadable, lineTotal } = readLines(text.replace(/^\uFEFF/, ''))

  const [head] = records
  if (head?.tag !== 'HEAD' || (unreadable[0]?.line ?? Infinity) < head.line) {
    throw new GedcomError('Ce fichier n’est pas un GEDCOM : il ne commence pas par un en-tête HEAD.')
  }
  const gedc = childOf(head, 'GEDC')
  const version = gedc && childOf(gedc, 'VERS')?.payload?.trim()
  const { isVersion7 } = checkVersion(version, warnings)
  for (const record of records) decodePayloads(record, isVersion7)

  if (records.at(-1)?.tag !== 'TRLR') {
    warnings.push('La ligne de fin TRLR manque : le fichier est peut-être incomplet.')
  }
  const software = childOf(head, 'SOUR')
  const softwareVersion = software && childOf(software, 'VERS')?.payload
  const dataset: GedcomDataset = {
    ...(version !== undefined && { version }),
    encoding,
    source: {
      ...(software?.payload !== undefined && { id: software.payload }),
      ...(softwareVersion !== undefined && { version: softwareVersion }),
    },
    records,
    unreadable,
    warnings,
    lineTotal,
    absorbedLines: 0,
  }
  if (!isVersion7) convertFrom551(dataset)
  return dataset
}
