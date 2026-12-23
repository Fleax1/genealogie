import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import { assess } from './missing.ts'
import { searchPeriods } from '../tree/periods.ts'
import { citationsIn, collaterals, recurringPeople, type CitedPerson } from './recurring.ts'
import { parse } from '../../tests/support/gedcom.ts'

const TODAY = gregorianToJdn(2026, 12, 23)
const family = (id: number, partners: number[], children: number[], more: Partial<CompactFamily> = {}): CompactFamily => ({ id, partners, children, ...more })
const people = (...list: (Partial<CompactPerson> & { id: number })[]) => list.map((one) => ({ given: `P${one.id}`, surname: 'Fictif', ...one }))
const cited = (hostId: number, who: number | string, more: Partial<CitedPerson> = {}): CitedPerson => ({ hostId, at: 0, tag: 'BIRT', role: 'Témoin', ...(typeof who === 'number' ? { personId: who } : { name: who }), ...more })

describe('personnes citées par les actes', () => {
  const read = (...lines: string[]) => {
    const [, record] = parse('7.0', ...lines).records
    return citationsIn(record!, 1, (xref) => ({ '@I1@': 1, '@I2@': 2 })[xref])
  }

  it('garde les témoins et les parrains, dans l’arbre ou connus par leur seul nom', () => {
    expect(read('0 @I1@ INDI', '1 BIRT', '2 DATE 1802', '2 PLAC Testigny', '2 ASSO @I2@', '3 ROLE GODP', '4 PHRASE marraine', '2 ASSO @VOID@', '3 PHRASE Luc Modèle', '3 ROLE WITN')).toEqual([
      { hostId: 1, at: 0, tag: 'BIRT', date: '1802', place: 'Testigny', role: 'Marraine', personId: 2 },
      { hostId: 1, at: 0, tag: 'BIRT', date: '1802', place: 'Testigny', role: 'Témoin', name: 'Luc Modèle' },
    ])
  })

  it('laisse le prêtre et l’officier, qui signent tout, les parents et la personne elle-même', () => {
    expect(read('0 @I1@ INDI', '1 BIRT', '2 ASSO @I2@', '3 ROLE CLERGY', '2 ASSO @I2@', '3 ROLE OFFICIATOR', '2 ASSO @I2@', '3 ROLE FATH', '2 ASSO @I1@', '3 ROLE WITN', '2 ASSO @VOID@', '3 ROLE WITN')).toEqual([])
  })

  it('lit aussi un lien noté sur la fiche, hors d’un acte', () => {
    expect(read('0 @I1@ INDI', '1 ASSO @I2@', '2 ROLE NGHBR')).toEqual([{ hostId: 1, at: null, tag: '', role: 'Voisin ou voisine', personId: 2 }])
  })
})

describe('qui revient autour d’une énigme', () => {
  // 1 et 2, parents de 3 et 4. 3 et 5 ont un enfant, 6. 7 et 8 sont étrangers à la famille.
  const tree = indexTree({
    importedAt: 1, people: people({ id: 1 }, { id: 2, surname: 'Modèle' }, { id: 3 }, { id: 4 }, { id: 5, surname: 'Exemple' }, { id: 6 }, { id: 7, given: 'Luc', surname: 'Témoin' }, { id: 8, surname: 'Ailleurs' }),
    families: [family(90, [1, 2], [3, 4]), family(91, [3, 5], [6])],
  })
  const around = (...list: CitedPerson[]) => recurringPeople(tree, list, [3])

  it('compte les actes de la personne et de ses proches', () => {
    const [luc, ...rest] = around(cited(3, 7), cited(91, 7, { tag: 'MARR' }), cited(6, 7), cited(4, 8))
    expect(rest).toEqual([])
    expect(luc).toMatchObject({ personId: 7, near: [{ hostId: 3 }, { hostId: 91 }, { hostId: 6 }], elsewhere: 0 })
  })

  it('garde quelqu’un cité une fois ici et ailleurs dans l’arbre, pas seulement ailleurs', () => {
    expect(around(cited(3, 7), cited(8, 7))).toMatchObject([{ personId: 7, near: [{}], elsewhere: 1 }])
    expect(around(cited(8, 7), cited(8, 7, { at: 1 }))).toEqual([])
  })

  it('deux rôles dans un même acte ne font qu’un acte', () => {
    expect(around(cited(3, 7), cited(3, 7, { role: 'Marraine' }))).toEqual([])
  })

  it('réunit un nom écrit et la fiche du même nom, si une seule la porte', () => {
    expect(around(cited(3, 'luc TÉMOIN'), cited(6, 7))).toMatchObject([{ personId: 7, near: [{}, {}] }])
    expect(around(cited(3, 'Paul Inconnu'), cited(6, 'paul inconnu'))).toMatchObject([{ name: 'Paul Inconnu', near: [{}, {}] }])
    const twins = indexTree({ importedAt: 1, people: people({ id: 3 }, { id: 7, given: 'Luc', surname: 'Témoin' }, { id: 8, given: 'Luc', surname: 'Témoin' }), families: [] })
    expect(recurringPeople(twins, [cited(3, 'Luc Témoin'), cited(3, 7, { at: 1 })], [3])).toEqual([])
  })

  it('signale le même nom de famille et un proche connu, les plus présents d’abord', () => {
    const found = around(cited(3, 7), cited(6, 7), cited(3, 4, { at: 1 }), cited(91, 4), cited(6, 4), cited(3, 'Marc Fictif'), cited(6, 'Marc Fictif'))
    expect(found.map(({ personId, name, isNamesake, isKin }) => [personId ?? name, isNamesake, isKin])).toEqual([[4, true, true], ['Marc Fictif', true, false], [7, false, false]])
  })

  it('ne cite pas la personne de l’énigme, ni quelqu’un de masqué', () => {
    const masked = indexTree({ importedAt: 1, people: people({ id: 3 }, { id: 7, isHidden: true }), families: [] })
    expect(recurringPeople(masked, [cited(3, 7), cited(3, 7, { at: 1 })], [3])).toEqual([])
    expect(around(cited(6, 3), cited(4, 3))).toEqual([])
  })
})

describe('proches à explorer', () => {
  const source = (list: CompactPerson[], families: CompactFamily[]) => {
    const tree = indexTree({ importedAt: 1, people: list, families, places: ['Testigny'] })
    const statusesOf = assess(tree, TODAY)
    const periods = searchPeriods(tree, TODAY)
    return { tree, statusesOf, periodsOf: (id: number) => periods(id, statusesOf(id)), today: TODAY }
  }
  const proven = (date: string) => ({ date, place: 0, hasProof: true as const })

  it('donne les frères et sœurs, puis enfants et conjoints, dont un acte manque', () => {
    const list = people({ id: 1, birth: { date: '1770' } }, { id: 3, birth: { date: '1800' } }, { id: 4, sex: 'F', birth: { date: '1803' } }, { id: 5, birth: { date: '1801' } }, { id: 6, birth: { date: '1830' } }, { id: 7, birth: { date: '1795' } })
    const rows = collaterals(source(list, [family(90, [1], [3, 4]), family(91, [1], [7]), family(92, [3, 5], [6])]), [3])
    expect(rows.map(({ id, relation }) => [id, relation])).toEqual([[4, 'sibling'], [7, 'half'], [6, 'child'], [5, 'partner']])
    expect(rows[0]!.acts[0]).toMatchObject({ label: expect.stringMatching(/^Acte/) })
  })

  it('tait ceux dont tout est trouvé, les personnes masquées, sans nom ou de l’énigme', () => {
    const list = people({ id: 1 }, { id: 3 }, { id: 4, birth: proven('4 MAY 1803'), death: proven('5 JAN 1805') }, { id: 5, isHidden: true }, { id: 6, given: '', surname: '' }, { id: 7, birth: { date: '1799' } })
    expect(collaterals(source(list, [family(90, [1], [3, 4, 5, 6, 7])]), [3, 7])).toEqual([])
  })
})
