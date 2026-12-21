import { describe, expect, it } from 'vitest'
import { parse } from '../../tests/support/gedcom.ts'
import { familyLinks, indexRecords } from './family-links.ts'

const links = (...lines: string[]) => familyLinks(indexRecords(parse('7.0', ...lines).records).byId)

describe('liens de famille', () => {
  it('réunit les deux côtés d’un même lien', () => {
    expect(
      links(
        '0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMC @F1@', '2 PEDI ADOPTED',
        '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@',
      ),
    ).toEqual([
      { family: '@F1@', individual: '@I1@', role: 'partner', side: 'HUSB', inFamily: true, inIndividual: true },
      { family: '@F1@', individual: '@I2@', role: 'child', pedigree: 'ADOPTED', inFamily: true, inIndividual: true },
    ])
  })

  it('garde un lien noté d’un seul côté', () => {
    expect(
      links('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMC @F1@', '0 @I3@ INDI', '0 @F1@ FAM', '1 WIFE @I3@'),
    ).toEqual([
      { family: '@F1@', individual: '@I3@', role: 'partner', side: 'WIFE', inFamily: true, inIndividual: false },
      { family: '@F1@', individual: '@I1@', role: 'partner', inFamily: false, inIndividual: true },
      { family: '@F1@', individual: '@I2@', role: 'child', inFamily: false, inIndividual: true },
    ])
  })

  it('ignore un lien vide, cassé ou vers un autre type, et ne compte pas deux fois un doublon', () => {
    expect(
      links(
        '0 @I1@ INDI', '1 FAMC @VOID@', '1 FAMC @F9@', '1 FAMC @S1@', '0 @S1@ SOUR',
        '0 @F1@ FAM', '1 CHIL @I1@', '1 CHIL @I1@', '1 HUSB @S1@',
      ),
    ).toHaveLength(1)
  })
})
