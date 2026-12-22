export const UNNAMED = 'Sans nom'

/** Nom affiché, dans l'ordre d'usage. */
export const displayName = (name: { given: string; surname: string } | undefined) =>
  name ? `${name.given} ${name.surname}`.trim() || UNNAMED : UNNAMED

/** « Jean Marie Pierre » devient « Jean M. P. » : le premier prénom suffit à reconnaître quelqu'un sur une petite carte. */
export function shortGiven(given: string): string {
  const [first = '', ...others] = given.split(/\s+/).filter(Boolean)
  return [first, ...others.map((name) => `${name.charAt(0)}.`)].join(' ')
}

/** Initiales du prénom et du nom, sans la particule : « Zoé de Témoin » donne « ZT ». */
export function initials({ given, surname }: { given: string; surname: string }): string {
  const first = given.match(/\p{L}/u)?.[0] ?? ''
  const last = (surname.match(/(?<!\p{L})\p{Lu}/u) ?? surname.match(/\p{L}/u))?.[0] ?? ''
  return (first + last).toLocaleUpperCase('fr') || '?'
}
