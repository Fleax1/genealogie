/**
 * Forme normalisée d'un texte, pour comparer et chercher : sans accent, sans
 * majuscule, sans ponctuation. Le texte d'origine reste toujours conservé à côté.
 */
export function searchKey(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Lieu nettoyé : espaces et virgules en trop retirés, sans rapprochement avec une liste de communes. */
export function cleanPlace(text: string): string {
  return text
    .split(',')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part !== '')
    .join(', ')
}

/** Texte d'une note écrite en HTML. */
export function htmlText(html: string): string {
  return html
    .replace(/<br\s*\/?>|<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .trim()
}
