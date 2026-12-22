/** Largeur des textes d'un dessin : le SVG ne coupe pas un texte trop long tout seul. */
const context = document.createElement('canvas').getContext('2d')!
const known = new Map<string, string>()

/** Premier texte qui tient dans la largeur, sinon le dernier, coupé avec « … ». `font` : « 600 13px ». */
export function fitText(texts: readonly string[], width: number, font: string): string {
  const key = `${font}|${width}|${texts.join('|')}`
  let found = known.get(key)
  if (found === undefined) {
    context.font = `${font} ${getComputedStyle(document.body).fontFamily}`
    const fits = (text: string) => context.measureText(text).width <= width
    found = texts.find(fits)
    if (found === undefined) {
      let text = texts.at(-1) ?? ''
      while (text && !fits(`${text}…`)) text = text.slice(0, -1)
      found = `${text.trimEnd()}…`
    }
    if (known.size > 20_000) known.clear()
    known.set(key, found)
  }
  return found
}
