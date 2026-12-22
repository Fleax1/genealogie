export const UNNAMED = 'Sans nom'
/** Tient la place du nom d'une personne masquée, dans son prénom : tous les écrans l'affichent sans la connaître. */
export const HIDDEN_NAME = 'Personne vivante'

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

/** « de Marie », « d’Anne », « d’Hélène ». Une personne sans nom devient « d’une personne sans nom ». */
export function ofPerson(name: string): string {
  if (name === UNNAMED) return 'd’une personne sans nom'
  if (name === HIDDEN_NAME) return 'd’une personne vivante'
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '')
  // Un « y » suivi d'une voyelle se prononce comme une consonne : « de Yann », mais « d’Yves ».
  return /^([aeiouhœæ]|y(?![aeiou]))/i.test(plain) ? `d’${name}` : `de ${name}`
}
