import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

/** Ce qu'une personne lit et mesure dans un PDF : texte, plus petite taille, format en millimètres. */
export async function readPdf(content: Uint8Array) {
  const document = await getDocument({ data: new Uint8Array(content), verbosity: 0 }).promise
  const pages: { text: string; width: number; height: number }[] = []
  let smallest = Infinity
  /** Vrai si aucun texte ne sort de la page. */
  let isInside = true
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number)
    const [, , width = 0, height = 0] = page.view
    const { items } = await page.getTextContent()
    const words = items.filter((one) => 'str' in one)
    for (const { transform, str, width: length } of words) {
      if (str.trim() === '') continue
      const [a, b, c, d, x, y] = transform as number[]
      smallest = Math.min(smallest, Math.hypot(c!, d!))
      // Le texte d'une roue est penché : sa fin compte autant que son début.
      const size = Math.hypot(a!, b!) || 1
      const [endX, endY] = [x! + (a! / size) * length, y! + (b! / size) * length]
      if (Math.min(x!, endX) < 0 || Math.min(y!, endY) < 0 || Math.max(x!, endX) > width || Math.max(y!, endY) > height) isInside = false
    }
    const millimetres = (points: number) => Math.round((points / 72) * 25.4)
    pages.push({ text: words.map(({ str, hasEOL }) => str + (hasEOL ? '\n' : '')).join('').replaceAll('\u200B', ''), width: millimetres(width), height: millimetres(height) })
  }
  const { info } = await document.getMetadata()
  await document.loadingTask.destroy()
  return { pages, text: pages.map(({ text }) => text).join('\n'), smallest, isInside, info: JSON.stringify(info) }
}
