import { searchKey } from '../text/text.ts'

/** Pays cités dans un lieu, reconnus dans les langues courantes des fichiers. */

const LANGUAGES = ['fr', 'en', 'es', 'pt', 'it', 'de']
/** Départements et territoires français, que la norme des pays compte à part. */
const FRENCH_LANDS = ['GP', 'MQ', 'GF', 'RE', 'YT', 'PM', 'BL', 'MF', 'NC', 'PF', 'WF', 'TF']
/** Noms que la norme ne donne pas. */
const OTHER_NAMES: Record<string, string> = {
  Angleterre: 'GB', Écosse: 'GB', 'Pays de Galles': 'GB', England: 'GB', Scotland: 'GB', Wales: 'GB', 'Grande-Bretagne': 'GB', USA: 'US', Hollande: 'NL',
}
/** Anciens noms : ils situent un lieu, sans dire qu'un pays d'aujourd'hui était déjà le même. */
const FORMER_NAMES: Record<string, string> = {
  'Saint-Domingue': 'HT', Prusse: 'DE', Bohême: 'CZ', Perse: 'IR', Siam: 'TH', Ceylan: 'LK', Birmanie: 'MM', Dahomey: 'BJ', 'Haute-Volta': 'BF', 'Côte de l’Or': 'GH',
  Abyssinie: 'ET', 'Congo belge': 'CD', Annam: 'VN', Tonkin: 'VN', Cochinchine: 'VN', 'Pays-Bas espagnols': 'BE',
}

let names: ReadonlyMap<string, string> | undefined
const lands = new Map<string, string>()

function readNames(): ReadonlyMap<string, string> {
  if (names) return names
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
  const codes = letters.flatMap((one) => letters.map((other) => one + other))
  const found = new Map<string, string>()
  for (const language of LANGUAGES) {
    const display = new Intl.DisplayNames(language, { type: 'region', fallback: 'none' })
    for (const code of codes) {
      const name = display.of(code)
      if (!name) continue
      // Un code retiré, « SU » par exemple, garde un nom : il renvoie au pays actuel.
      const current = new Intl.Locale(`und-${code}`).region ?? code
      const target = FRENCH_LANDS.includes(code) ? lands : found
      const key = searchKey(name)
      if (!target.has(key) || code === current) target.set(key, current)
    }
  }
  for (const [name, code] of Object.entries(OTHER_NAMES)) found.set(searchKey(name), code)
  return (names = found)
}

/** Code du pays nommé par ce texte. */
export const countryCode = (text: string): string | undefined => readNames().get(searchKey(text))
export const isCountry = (text: string): boolean => countryCode(text) !== undefined

/** Territoire français compté à part par la norme : « Nouvelle-Calédonie », « La Réunion ». */
export function frenchLandCode(text: string): string | undefined {
  readNames()
  return lands.get(searchKey(text))
}
const former = new Map(Object.entries(FORMER_NAMES).map(([name, code]) => [searchKey(name), code]))
export const formerCountryCode = (text: string): string | undefined => former.get(searchKey(text))
