import { searchKey } from '../text/text.ts'

/**
 * Regroupement des métiers. « Journalière » et « journalier » ont la même clé, faite au masculin singulier.
 * Le texte du fichier n'est jamais modifié. Deux métiers voisins, cultivateur et laboureur par exemple, restent distincts :
 * les confondre serait une interprétation.
 */
export interface Job {
  /** Forme commune, sans accent ni majuscule. */
  key: string
  /** Mots du fichier pour ce seul métier. */
  text: string
}

const NOTHING = /^(sans( (profession|prof|etat|emploi|metier|activite|travail)( .*)?)?|neant|aucune?( (profession|metier))?|s ?p|non renseignee?|inconnue?)$/
const IRREGULAR: Record<string, string> = {
  maitresse: 'maitre', hotesse: 'hote', avocate: 'avocat', servante: 'servante', gouvernante: 'gouvernante', cheffe: 'chef', religieuse: 'religieux',
}
/** Du plus précis au plus général : la première terminaison trouvée l'emporte. */
const FEMININE: readonly (readonly [RegExp, string])[] = [
  [/trice$/, 'teur'], [/euse$/, 'eur'], [/iere$/, 'ier'], [/(g|ch)ere$/, '$1er'], [/ienne$/, 'ien'], [/onne$/, 'on'], [/anne$/, 'an'],
  [/aine$/, 'ain'], [/ande$/, 'and'], [/ante$/, 'ant'], [/ente$/, 'ent'], [/oise$/, 'ois'], [/elle$/, 'el'], [/ee$/, 'e'],
]
const PLURAL = /(eur|er|on|ien|ain|an|ant|and|ent|iste|aire|ee?|trice|euse|iere)s$/
/** Au-delà de ces mots, le texte dit de quoi ou d'où : « marchande de laine » s'accorde, pas « laine ». */
const LINKS = new Set(['de', 'd', 'du', 'des', 'en', 'a', 'au', 'aux', 'chez', 'la', 'le', 'les', 'l', 'pour', 'sur', 'dans', 'par'])

function toMasculine(word: string): string {
  const one = PLURAL.test(word) ? word.slice(0, -1) : word
  const known = IRREGULAR[one]
  if (known) return known
  const rule = FEMININE.find(([ending]) => ending.test(one))
  return rule ? one.replace(...rule) : one
}

function keyOf(text: string): string {
  const words = searchKey(text).split(' ').filter(Boolean)
  while (words.length > 1 && /^(ancien(ne)?|ex)$/.test(words[0]!)) words.shift()
  const link = words.findIndex((word) => LINKS.has(word))
  return words.map((word, rank) => (link < 0 || rank < link ? toMasculine(word) : word)).join(' ')
}

/** Après une virgule, ces mots précisent le métier au lieu d'en donner un autre. */
const DETAIL = /^(engagee?|employee? (par|au|a|chez)|chez|au|aux|a|de|du|des|dans|en|pour|sur|demeurant|domicilie|age|agee|puis|son|sa|ne|nee)( |$)/
/** « Garde des eaux et forêts » est un seul métier : « et » ne sépare que si le premier est un mot simple. */
const splitAnd = (part: string): string[] => {
  const [first = '', ...others] = part.split(/\s+(?:et|&)\s+/i)
  const isPlain = !searchKey(first).split(' ').some((word) => LINKS.has(word))
  return others.length > 0 && isPlain ? [first, ...others] : [part]
}

/** Ce qui est écrit pour chaque métier, sans les précisions. */
const partsOf = (text: string): { clean: string; plain: string }[] =>
  text
    .replace(/\([^)]*\)?/g, ' ')
    // Chez qui et où : cela ne change pas le métier. Une majuscule distingue « à Testigny » de « à la journée ».
    .replace(/\s+(chez|au service)\s.*?(?=[,;/]|$)/giu, '')
    .replace(/\s+à\s+\p{Lu}[^,;/]*/gu, '')
    .split(/[,;/]|\s+puis\s+/i)
    .flatMap(splitAnd)
    .map((part) => ({ clean: part.replace(/\s+/g, ' ').trim(), plain: searchKey(part) }))
    .filter(({ plain }, rank) => plain && (rank === 0 || !DETAIL.test(plain)))

/** Vrai si le texte dit seulement qu'il n'y a pas de métier. */
export function isNoJob(text: string): boolean {
  const parts = partsOf(text)
  return parts.length > 0 && parts.every(({ plain }) => NOTHING.test(plain))
}

/** Métiers cités par un texte, chacun une fois. Vide s'il n'en donne aucun. */
export function jobsIn(text: string): Job[] {
  const jobs = new Map<string, Job>()
  for (const { clean, plain } of partsOf(text)) {
    if (NOTHING.test(plain)) continue
    const key = keyOf(clean)
    if (!jobs.has(key)) jobs.set(key, { key, text: clean })
  }
  return [...jobs.values()]
}

const accents = (text: string) => text.normalize('NFD').replace(/[^\p{M}]/gu, '').length
const capitals = (text: string) => text.replace(/[^\p{Lu}]/gu, '').length

/** Nom d'un groupe : toujours une écriture du fichier, au masculin s'il s'y trouve, sinon la plus fréquente. */
export function labelOf(jobs: readonly Job[]): string {
  const counts = new Map<string, number>()
  for (const { text } of jobs) counts.set(text, (counts.get(text) ?? 0) + 1)
  const key = jobs[0]?.key
  const isBase = (text: string) => Number(searchKey(text) === key)
  const [best = ''] = [...counts.keys()].sort((a, b) => {
    return isBase(b) - isBase(a) || counts.get(b)! - counts.get(a)! || accents(b) - accents(a) || capitals(a) - capitals(b) || a.localeCompare(b, 'fr')
  })
  return best.charAt(0).toLocaleUpperCase('fr') + best.slice(1)
}
