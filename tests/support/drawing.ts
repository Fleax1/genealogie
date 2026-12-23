import { expect } from 'vitest'
import type { Ruler } from '../../core/print/print-drawing.ts'
import { MIN_POINTS, type PrintedDrawing, type PrintMark } from '../../core/print/print.ts'

/** Police fictive : chaque signe occupe la moitié de sa hauteur. */
export const fakeRuler: Ruler = (text) => [...text].length * 0.5
export const textsOf = (marks: readonly PrintMark[]) => marks.flatMap((mark) => (mark.kind === 'text' ? [mark.text.replaceAll('\u00A0', ' ')] : []))
export const allTexts = ({ pages }: PrintedDrawing) => pages.flatMap(textsOf)
export const cardsOf = (marks: readonly PrintMark[]) => marks.flatMap((mark) => (mark.kind === 'card' ? [mark] : []))

/** Un document imprimable : lisible, dans la page, et dont chaque renvoi mène quelque part. */
export function checkDrawing({ pages, width, height }: PrintedDrawing) {
  for (const [index, marks] of pages.entries()) {
    const words = marks.filter((mark) => mark.kind === 'text')
    for (const { x, y, text, size, angle = 0, page } of words) {
      expect(size).toBeGreaterThanOrEqual(MIN_POINTS)
      expect(text).not.toContain('000')
      const length = fakeRuler(text, false) * size * 25.4 / 72
      const [endX, endY] = [x + length * Math.cos((angle * Math.PI) / 180), y + length * Math.sin((angle * Math.PI) / 180)]
      for (const value of [x, endX]) expect(value > 0 && value < width).toBe(true)
      for (const value of [y, endY]) expect(value > 0 && value < height).toBe(true)
      if (page !== undefined) {
        expect(page).toBeLessThanOrEqual(pages.length)
        expect(page).not.toBe(index + 1)
      }
    }
    const cards = cardsOf(marks)
    for (const [rank, a] of cards.entries()) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= width && a.y + a.height <= height).toBe(true)
      for (const b of cards.slice(rank + 1)) {
        const isApart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
        expect(isApart).toBe(true)
      }
    }
  }
}
