import { join } from 'node:path'
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler'
import { describe, expect, it } from 'vitest'
import { THEMES } from '../../core/print/print.ts'
import { rulerOf } from './metrics.ts'

describe('mesure du texte', () => {
  it.each(THEMES)('donne la même largeur que Typst, thème %s', (theme) => {
    const font = theme === 'decorative' ? '("Lora", "Inter")' : '"Inter"'
    const compiler = NodeCompiler.create({ workspace: import.meta.dirname, fontArgs: [{ fontPaths: [join(import.meta.dirname, 'fonts')] }] })
    const ruler = rulerOf(theme)
    for (const text of ['Jean-Baptiste Témoin', '° 12 mars 1802, L’Épreuve', '× 1825 † 1870 (vers 1801 – 1850)', 'WAVY Àvatar Tôt Œuf ÿ']) {
      for (const isStrong of [false, true]) {
        const content = `#set text(font: ${font}, size: 100pt, number-type: "lining", weight: ${isStrong ? 600 : 400}, lang: "fr")\n#context [#metadata(measure(${JSON.stringify(text)}).width.pt()) <w>]`
        const outcome = compiler.compile({ mainFileContent: content })
        const [found] = compiler.query(outcome.result!, { selector: '<w>', field: 'value' }) as [number]
        const ratio = found / (ruler(text, isStrong) * 100)
        // Un texte un peu plus large que prévu sortirait de sa case.
        expect(ratio).toBeLessThan(1.012)
        expect(ratio).toBeGreaterThan(0.93)
      }
    }
  })
})
