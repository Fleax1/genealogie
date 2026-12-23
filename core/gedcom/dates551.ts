import { parseDate } from '../dates/dates.ts'

const CALENDAR_ESCAPES: Record<string, string> = {
  'FRENCH R': 'FRENCH_R',
  ROMAN: '_ROMAN',
  UNKNOWN: '_UNKNOWN',
}

/** Remplace une année double « 1699/00 » par la seconde. null si les deux années ne se suivent pas. */
function resolveDualYears(text: string): string | null {
  let valid = true
  const resolved = text.replace(/\b(\d{3,4})\/(\d{1,2})\b/g, (_, first: string, suffix: string) => {
    const next = String(Number(first) + 1)
    if (!next.endsWith(suffix)) valid = false
    return next
  })
  return valid ? resolved : null
}

export interface ConvertedDate {
  payload?: string
  phrase?: string
}

/**
 * Traduit une date 5.5.1 dans la syntaxe de la version 7, selon
 * https://gedcom.io/migrate/. Une date non comprise garde son texte.
 */
export function convertDate551(text: string): ConvertedDate {
  const trimmed = text.trim()
  const phraseOnly = /^\((.*)\)$/s.exec(trimmed)
  if (phraseOnly) return { phrase: phraseOnly[1]! }

  const interpreted = /^INT\s+(.*?)\s*\((.*)\)$/is.exec(trimmed)
  const source = interpreted?.[1] ?? trimmed
  const translated = source
    .replace(/@#D([^@]+)@\s*/gi, (_, name: string) => {
      const calendar = name.trim().toUpperCase()
      return `${CALENDAR_ESCAPES[calendar] ?? calendar} `
    })
    .replace(/\s*\bB\.?\s?C\.?(?=\s|$)/gi, ' BCE')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()

  const single = resolveDualYears(translated)
  const reversed = /^BET (.+) AND (.+)$/.exec(single ?? '')
  const swapped = reversed && `BET ${reversed[2]} AND ${reversed[1]}`
  const payload = [single, swapped].find((candidate) => candidate && parseDate(candidate))
  if (!payload) return { payload: text }

  if (interpreted) return { payload, phrase: interpreted[2]! }
  return single === translated ? { payload } : { payload, phrase: trimmed }
}
