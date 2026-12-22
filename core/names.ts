export const UNNAMED = 'Sans nom'

/** Nom affiché, dans l'ordre d'usage. */
export const displayName = (name: { given: string; surname: string } | undefined) =>
  name ? `${name.given} ${name.surname}`.trim() || UNNAMED : UNNAMED
