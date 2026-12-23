import { describe, expect, it } from 'vitest'
import { encode, parse, toLines } from '../../tests/support/gedcom.ts'
import { structure } from '../edit/edit.ts'
import { parseGedcom } from './parse.ts'
import { writeGedcom, type GedcomVersion } from './serialize.ts'

const note = (text: string) => [structure('HEAD', undefined, [structure('GEDC', undefined, [structure('VERS', '7.0')])]), { ...structure('SNOTE', text), xref: '@N1@' }, structure('TRLR')]
const write = (text: string, version: GedcomVersion) => [...writeGedcom(note(text), version)].join('')
/** Lit un fichier 5.5.1 comme le ferait un autre logiciel. */
const reread = (text: string, version: GedcomVersion) => {
  const records = note(text)
  records[0]!.children[0]!.children[0]!.payload = version
  records[1]!.tag = version === '7.0' ? 'SNOTE' : 'NOTE'
  return parseGedcom(encode([...writeGedcom(records, version)].join(''))).records[1]!.payload
}

describe('écriture du GEDCOM', () => {
  it('écrit la version 7 avec sa marque et des fins de ligne simples', () => {
    expect(write('Une\nDeux\n\nQuatre', '7.0')).toBe('\uFEFF0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @N1@ SNOTE Une\n1 CONT Deux\n1 CONT\n1 CONT Quatre\n0 TRLR\n')
  })
  it('double une arobase en tête en version 7, et toutes en 5.5.1', () => {
    expect(write('@ici a@b.fr', '7.0')).toContain('SNOTE @@ici a@b.fr\n')
    expect(write('@ici a@b.fr', '5.5.1')).toContain('SNOTE @@ici a@@b.fr\r\n')
  })
  it('garde l’échappement d’un calendrier en 5.5.1', () => {
    expect([...writeGedcom([structure('DATE', 'BET @#DJULIAN@ 1 JAN 1700 AND 1701')], '5.5.1')].join('')).toBe('0 DATE BET @#DJULIAN@ 1 JAN 1700 AND 1701\r\n')
  })
  it('coupe les longues lignes en 5.5.1, jamais à côté d’une espace', () => {
    const lines = write('mot @ '.repeat(200), '5.5.1').split('\r\n')
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(255)
    const parts = lines.filter((line) => line.includes('CONC'))
    expect(parts.length).toBeGreaterThan(3)
    expect(parts.every((line) => /^1 CONC \S/.test(line))).toBe(true)
  })
  it.each(['7.0', '5.5.1'] as const)('un texte relu en %s est le même', (version) => {
    for (const text of ['Une\nDeux\n\n  décalé', '@début et fin@', `${'long '.repeat(300)}fin`, '😀'.repeat(300), 'x'.repeat(2000), 'tab\tulation']) expect(reread(text, version)).toBe(text)
  })
  it('retire les caractères interdits', () => {
    expect(write('a\u0000b\u0007c', '7.0')).toContain('SNOTE abc\n')
  })
  it('relit un fichier entier à l’identique', () => {
    const { records } = parse('7.0', '0 @I1@ INDI', '1 NAME Jean /Exemple/', '1 _INCONNU @I1@', '2 DATA', '1 BIRT', '2 DATE 1 JAN 1700', '0 @F1@ FAM', '1 HUSB @VOID@')
    expect(toLines(parseGedcom(encode([...writeGedcom(records, '7.0')].join(''))).records)).toEqual(toLines(records))
  })
})
