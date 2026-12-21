import { GedcomError } from './model.ts'

export interface DecodedText {
  text: string
  encoding: string
  warnings: string[]
}

const WINDOWS_1252 = ['ANSI', 'WINDOWS-1252', 'WINDOWS1252', 'CP1252', 'LATIN1', 'ISO-8859-1', 'ISO8859-1']
const UNICODE = ['UTF-8', 'UTF8', 'UNICODE', 'UTF-16', 'UTF16', 'ASCII', 'US-ASCII']

const startsWith = (bytes: Uint8Array, ...prefix: number[]) =>
  prefix.every((byte, index) => bytes[index] === byte)

const decode = (bytes: Uint8Array, label: string) => new TextDecoder(label).decode(bytes)

/** Encodage annoncé par HEAD.CHAR, que l'on peut lire avant de connaître l'encodage. */
function declaredCharset(bytes: Uint8Array): string | undefined {
  const head = decode(bytes.subarray(0, 20_000), 'windows-1252')
  const end = head.search(/[\r\n]\s*0\s+(?!HEAD)/)
  const match = /(?:^|[\r\n])\s*1\s+CHAR\s+([^\r\n]+)/.exec(end < 0 ? head : head.slice(0, end))
  return match?.[1]?.trim().toUpperCase()
}

export function decodeGedcom(bytes: Uint8Array): DecodedText {
  // La marque d'ordre des octets l'emporte sur ce que dit l'en-tête.
  if (startsWith(bytes, 0xff, 0xfe) || (bytes[0] === 0x30 && bytes[1] === 0)) {
    return { text: decode(bytes, 'utf-16le'), encoding: 'UTF-16', warnings: [] }
  }
  if (startsWith(bytes, 0xfe, 0xff) || (bytes[0] === 0 && bytes[1] === 0x30)) {
    return { text: decode(bytes, 'utf-16be'), encoding: 'UTF-16', warnings: [] }
  }
  const hasUtf8Mark = startsWith(bytes, 0xef, 0xbb, 0xbf)
  const charset = declaredCharset(bytes)

  if (!hasUtf8Mark && charset === 'ANSEL') {
    throw new GedcomError(
      'Ce fichier est encodé en ANSEL, un ancien format que l’appli ne lit pas. ' +
        'Exporte-le de nouveau depuis ton logiciel en choisissant l’encodage UTF-8, puis réessaie.',
    )
  }
  if (!hasUtf8Mark && charset && ![...WINDOWS_1252, ...UNICODE].includes(charset)) {
    throw new GedcomError(
      'L’encodage annoncé par ce fichier n’est pas pris en charge. ' +
        'Exporte-le de nouveau depuis ton logiciel en choisissant l’encodage UTF-8, puis réessaie.',
    )
  }

  const text = decode(bytes, 'utf-8')
  if (!text.includes('\uFFFD')) {
    const contradicts = charset && WINDOWS_1252.includes(charset) && /[^\0-\x7F]/.test(text)
    return {
      text,
      encoding: 'UTF-8',
      warnings: contradicts ? ['L’en-tête annonce Windows-1252, mais le fichier est en UTF-8.'] : [],
    }
  }

  // Des octets ne sont pas de l'UTF-8. S'il reste des accents lisibles, le fichier
  // est bien en UTF-8 et seulement abîmé par endroits.
  const claimsWindows = charset !== undefined && WINDOWS_1252.includes(charset)
  if (hasUtf8Mark || (!claimsWindows && /[^\0-\x7F\uFFFD]/.test(text))) {
    const damaged = text.split('\uFFFD').length - 1
    return {
      text,
      encoding: 'UTF-8',
      warnings: [`${damaged} caractère(s) illisible(s) dans le fichier, remplacé(s) par « \uFFFD ».`],
    }
  }
  return {
    text: decode(bytes, 'windows-1252'),
    encoding: 'Windows-1252',
    warnings: claimsWindows
      ? []
      : ['L’encodage n’est pas annoncé correctement. Le fichier est lu en Windows-1252 : vérifie les accents.'],
  }
}
