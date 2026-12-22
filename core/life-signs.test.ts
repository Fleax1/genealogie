import { expect, it } from 'vitest'
import { parse } from '../tests/support/gedcom.ts'
import { presencesIn } from './life-signs.ts'

const presences = (...lines: string[]) => presencesIn(parse('7.0', ...lines).records.find(({ xref }) => xref === '@X1@')!, 7)

it('retient les témoins, parrains et officiants d’un événement daté', () => {
  expect(presences(
    '0 @X1@ FAM', '1 MARR', '2 DATE 3 FEB 1812', '2 ASSO @I2@', '3 ROLE WITN', '2 ASSO @I3@', '3 ROLE CLERGY',
  )).toEqual([
    { xref: '@I2@', sign: { tag: 'MARR', date: '3 FEB 1812', role: 'WITN', of: 7 } },
    { xref: '@I3@', sign: { tag: 'MARR', date: '3 FEB 1812', role: 'CLERGY', of: 7 } },
  ])
  expect(presences('0 @X1@ INDI', '1 CHR', '2 DATE 1790', '2 ASSO @I2@', '3 ROLE GODP')).toMatchObject([{ sign: { tag: 'CHR', role: 'GODP' } }])
})

it('ignore un père cité, qui peut être mort, un acte sans date et un témoin sans fiche', () => {
  expect(presences(
    '0 @X1@ INDI', '1 DEAT', '2 DATE 1812', '2 ASSO @I2@', '3 ROLE FATH', '2 ASSO @VOID@', '3 PHRASE Un voisin', '3 ROLE WITN',
    '1 BURI', '2 ASSO @I2@', '3 ROLE WITN', '1 ASSO @I2@', '2 ROLE WITN',
  )).toEqual([])
})
