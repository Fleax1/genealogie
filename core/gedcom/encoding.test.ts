import { describe, expect, it } from 'vitest'
import { decodeGedcom } from './encoding.ts'

const file = (charset?: string) =>
  `0 HEAD\n${charset ? `1 CHAR ${charset}\n` : ''}0 @I1@ INDI\n1 NAME Zoé /Modèle/\n0 TRLR\n`
const utf8 = (text: string) => new Uint8Array(Buffer.from(text, 'utf8'))
const latin = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'))

function utf16(text: string, bigEndian: boolean, mark: boolean) {
  const bytes = Buffer.from((mark ? '\uFEFF' : '') + text, 'utf16le')
  return new Uint8Array(bigEndian ? bytes.swap16() : bytes)
}

describe('encodages', () => {
  it.each([
    ['UTF-8', utf8(file('UTF-8')), 'UTF-8'],
    ['UTF-8 avec marque', utf8(`\uFEFF${file()}`), 'UTF-8'],
    ['UTF-16 petit-boutiste', utf16(file('UNICODE'), false, true), 'UTF-16'],
    ['UTF-16 gros-boutiste', utf16(file('UNICODE'), true, true), 'UTF-16'],
    ['UTF-16 sans marque', utf16(file('UNICODE'), false, false), 'UTF-16'],
    ['UTF-16 gros-boutiste sans marque', utf16(file('UNICODE'), true, false), 'UTF-16'],
    ['Windows-1252', latin(file('ANSI')), 'Windows-1252'],
  ])('lit %s', (_, bytes, encoding) => {
    const decoded = decodeGedcom(bytes)
    expect(decoded.text).toContain('Zoé /Modèle/')
    expect(decoded).toMatchObject({ encoding, warnings: [] })
  })

  it('lit les caractères propres à Windows-1252', () => {
    const bytes = new Uint8Array([...latin('0 HEAD\n1 CHAR ANSI\n1 NOTE '), 0x9c, 0x80, 0x92])
    expect(decodeGedcom(bytes).text).toContain('œ€’')
  })

  it('refuse l’ANSEL en expliquant quoi faire', () => {
    expect(() => decodeGedcom(latin(file('ANSEL')))).toThrow(/ANSEL.*UTF-8/s)
    expect(() => decodeGedcom(latin(file('ansel').replaceAll('\n', '\r\n')))).toThrow(/ANSEL/)
  })

  it('ne confond pas une note qui parle d’ANSEL avec l’en-tête', () => {
    const text = `${file('UTF-8').replace('0 TRLR\n', '')}1 NOTE\n1 CHAR ANSEL\n0 TRLR\n`
    expect(decodeGedcom(utf8(text)).encoding).toBe('UTF-8')
  })

  it('refuse un encodage inconnu', () => {
    expect(() => decodeGedcom(latin(file('IBMPC')))).toThrow(/n’est pas pris en charge/)
  })

  it('croit le contenu plutôt que l’annonce, et le signale', () => {
    expect(decodeGedcom(utf8(file('ANSI')))).toMatchObject({ encoding: 'UTF-8', warnings: [expect.stringContaining('Windows-1252')] })
    const undeclared = decodeGedcom(latin(file()))
    expect(undeclared.text).toContain('Zoé')
    expect(undeclared.encoding).toBe('Windows-1252')
    expect(undeclared.warnings).toHaveLength(1)
  })

  it('garde les accents lisibles d’un UTF-8 abîmé, et compte les dégâts', () => {
    const bytes = new Uint8Array([...utf8(file('UTF-8')), 0xe9, 0x20])
    const decoded = decodeGedcom(bytes)
    expect(decoded.text).toContain('Zoé')
    expect(decoded.warnings).toEqual([expect.stringMatching(/^1 caractère/)])
  })
})
