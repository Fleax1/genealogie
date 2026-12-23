import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Ruler } from '../../core/print/print-drawing.ts'
import type { Theme } from '../../core/print/print.ts'

const FONTS = join(import.meta.dirname, 'fonts')
/** Polices de chaque thème, dans l'ordre de `theme.typ` : la suivante sert aux signes que la première n'a pas. */
const FAMILIES: Record<Theme, string[]> = { sober: ['Inter'], decorative: ['Lora', 'Inter'], ink: ['Inter'] }

/** Largeur d'un signe dans une police TrueType, en part de la taille du texte. undefined s'il n'y est pas. */
type Advance = (code: number) => number | undefined

/** Lit les tables `cmap`, `head`, `hhea` et `hmtx` : https://learn.microsoft.com/typography/opentype/spec/ */
export function readAdvances(font: Buffer): Advance {
  const tables = new Map(Array.from({ length: font.readUInt16BE(4) }, (_, index) => {
    const at = 12 + 16 * index
    return [font.toString('latin1', at, at + 4), font.readUInt32BE(at + 8)]
  }))
  const table = (name: string) => {
    const at = tables.get(name)
    if (at === undefined) throw new Error(`Police sans table ${name}`)
    return at
  }
  const [head, hhea, hmtx, cmap] = [table('head'), table('hhea'), table('hmtx'), table('cmap')]
  const unit = font.readUInt16BE(head + 18)
  const metrics = font.readUInt16BE(hhea + 34)
  const widthOf = (glyph: number) => font.readUInt16BE(hmtx + 4 * Math.min(glyph, metrics - 1)) / unit

  // Format 4 : table Unicode de base, présente dans toutes les polices TrueType courantes.
  const subtables = Array.from({ length: font.readUInt16BE(cmap + 2) }, (_, index) => cmap + font.readUInt32BE(cmap + 4 + 8 * index + 4))
  const base = subtables.find((at) => font.readUInt16BE(at) === 4)
  if (base === undefined) throw new Error('Police sans table de caractères au format 4')
  const doubled = font.readUInt16BE(base + 6)
  const [ends, starts, deltas, offsets] = [base + 14, base + 16 + doubled, base + 16 + 2 * doubled, base + 16 + 3 * doubled]
  return (code) => {
    if (code > 0xffff) return undefined
    for (let at = 0; at < doubled; at += 2) {
      if (code > font.readUInt16BE(ends + at)) continue
      const start = font.readUInt16BE(starts + at)
      if (code < start) return undefined
      const offset = font.readUInt16BE(offsets + at)
      const delta = font.readUInt16BE(deltas + at)
      const found = offset === 0 ? code : font.readUInt16BE(offsets + at + offset + 2 * (code - start))
      const glyph = found === 0 ? 0 : (found + delta) & 0xffff
      return glyph === 0 ? undefined : widthOf(glyph)
    }
    return undefined
  }
}

/** Un signe absent de toutes les polices : une largeur prudente. */
const UNKNOWN = 1

const loaded = new Map<Theme, Ruler>()
/** Mesure les textes d'un thème, sans passer par Typst : core/ peut alors placer chaque ligne lui-même. */
export function rulerOf(theme: Theme): Ruler {
  let ruler = loaded.get(theme)
  if (!ruler) {
    const [regular, strong] = ['400Regular', '600SemiBold'].map((weight) => {
      const fonts = FAMILIES[theme].map((family) => readAdvances(readFileSync(join(FONTS, `${family}_${weight}.ttf`))))
      const widths = new Map<string, number>()
      return (letter: string) => {
        let width = widths.get(letter)
        if (width === undefined) {
          const code = letter.codePointAt(0)!
          width = fonts.map((advance) => advance(code)).find((one) => one !== undefined) ?? UNKNOWN
          widths.set(letter, width)
        }
        return width
      }
    }) as [(letter: string) => number, (letter: string) => number]
    ruler = (text, isStrong) => {
      const widthOf = isStrong ? strong : regular
      let width = 0
      for (const letter of text) width += widthOf(letter)
      return width
    }
    loaded.set(theme, ruler)
  }
  return ruler
}
