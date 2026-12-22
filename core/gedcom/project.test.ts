import { describe, expect, it } from 'vitest'
import { encode, parse } from '../../tests/support/gedcom.ts'
import { proofs } from '../../tests/support/family.ts'
import { generateTree } from '../../tests/support/tree.ts'
import { parseGedcom } from './parse.ts'
import { projectTree } from './project.ts'

const project = (...lines: string[]) => projectTree(parse('7.0', ...lines))

describe('projectTree', () => {
  it('lit les noms, bruts et normalisés', () => {
    const { individuals } = project(
      '0 @I1@ INDI', '1 NAME Zoé Marie /Le Témoin/ fils', '1 NAME Zoé /Modèle/', '2 TYPE MARRIED', '2 GIVN Zoé Anne', '2 SURN Modèle', '1 SEX F',
      '0 @I2@ INDI', '1 NAME /Fictif/', '0 @I3@ INDI',
    )
    expect(individuals[0]).toMatchObject({
      sex: 'F',
      names: [
        { raw: 'Zoé Marie /Le Témoin/ fils', given: 'Zoé Marie', surname: 'Le Témoin', key: 'zoe marie le temoin' },
        { raw: 'Zoé /Modèle/', type: 'MARRIED', given: 'Zoé Anne', surname: 'Modèle', key: 'zoe anne modele' },
      ],
    })
    expect(individuals[1]).toMatchObject({ names: [{ given: '', surname: 'Fictif' }] })
    expect(individuals[2]).toMatchObject({ names: [] })
  })

  it('lit les événements avec leur texte brut et leur forme normalisée', () => {
    const { individuals, families } = project(
      '0 @I1@ INDI', '1 BIRT', '2 DATE ABT 1802', '2 PLAC Villefictive ,, France',
      '1 DEAT Y', '1 OCCU  Meunier', '2 DATE vers la moisson', '3 PHRASE à la moisson',
      '1 CHAN', '2 DATE 1 JAN 2020', '1 NOTE rien', '1 BAPL', '2 DATE 1 JAN 1990', '2 PLAC ici',
      '0 @F1@ FAM', '1 MARR', '2 TYPE civil', '2 DATE AFT 1830',
    )
    expect(individuals[0]!.events).toEqual([
      {
        tag: 'BIRT', dateRaw: 'ABT 1802', dateKind: 'about', dateMin: expect.any(Number), dateMax: expect.any(Number),
        placeRaw: 'Villefictive ,, France', place: 'Villefictive, France',
      },
      { tag: 'DEAT', value: 'Y' },
      { tag: 'OCCU', value: ' Meunier', valueKey: 'meunier', dateRaw: 'vers la moisson', datePhrase: 'à la moisson' },
    ])
    const [marriage] = families[0]!.events
    expect(marriage).toMatchObject({ tag: 'MARR', type: 'civil', dateKind: 'after', dateMin: expect.any(Number) })
    expect(marriage).not.toHaveProperty('dateMax')
  })

  it('donne à chaque enregistrement une clé unique, même sans identifiant ou en double', () => {
    const { records } = project('0 @I1@ INDI', '0 @I1@ INDI', '0 INDI', '0 INDI', '0 @S1@ SOUR')
    const keys = records.map(({ key }) => key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(records.filter(({ kind }) => kind === 'INDI')).toHaveLength(4)
  })

  it('conserve tous les enregistrements avec leurs tags inconnus, sauf la ligne de fin', () => {
    const { records } = project('0 @I1@ INDI', '1 _CERT oui', '0 @L1@ _LOC', '1 NAME lieu')
    expect(records.map(({ kind }) => kind)).toEqual(['HEAD', 'INDI', '_LOC'])
    expect(records[1]!.structure.children).toMatchObject([{ tag: '_CERT', payload: 'oui' }])
  })

  it('liste les fichiers des médias, et ceux qui sont ailleurs', () => {
    const { media } = project(
      '0 @O1@ OBJE', '1 FILE actes/vue%201.jpg', '2 FORM image/jpeg', '1 FILE https://exemple.test/a.jpg', '2 FORM image/jpeg',
    )
    expect(media).toEqual([
      { record: expect.any(String), position: 0, path: 'actes/vue%201.jpg', archivePath: 'actes/vue 1.jpg' },
      { record: expect.any(String), position: 1, path: 'https://exemple.test/a.jpg' },
    ])
  })

  it('rattache les liens aux clés des enregistrements', () => {
    const { links, records } = project('0 @I1@ INDI', '1 FAMC @F1@', '0 @F1@ FAM', '1 CHIL @I1@')
    const keyOf = (kind: string) => records.find((record) => record.kind === kind)!.key
    expect(links).toMatchObject([{ family: keyOf('FAM'), individual: keyOf('INDI'), role: 'child' }])
  })

  it('liste les personnes citées par une fiche, une fois chacune', () => {
    const { associations, records } = project(
      '0 @I1@ INDI', '1 ASSO @I2@', '1 BIRT', '2 ASSO @I2@', '2 ASSO @VOID@', '2 ASSO @I9@', '0 @I2@ INDI', '0 @F1@ FAM', '1 MARR', '2 ASSO @I2@',
    )
    const [first, second, family] = records.filter(({ kind }) => kind !== 'HEAD').map(({ key }) => key)
    expect(associations).toEqual([{ record: first, individual: second }, { record: family, individual: second }])
  })

  it('signale les événements prouvés et ceux qui n’ont pas eu lieu', () => {
    const tree = project(...proofs)
    const summary = [...tree.individuals, ...tree.families].map(({ events }) => events.map(({ tag, value, hasProof }) => [tag, ...(tag === 'NO' ? [value] : []), ...(hasProof ? ['prouvé'] : [])].join(' ')))
    expect(summary).toEqual([
      ['BIRT prouvé', 'BIRT', 'CHR prouvé', 'OCCU', 'DEAT prouvé', 'RESI prouvé', 'NO MARR'], ['BURI'], ['DIV', 'NO MARR prouvé'],
    ])
  })

  it('compte juste sur un arbre fictif', () => {
    const { gedcom, expected } = generateTree({ individuals: 800 })
    const tree = projectTree(parseGedcom(encode(gedcom)))
    expect(tree.individuals).toHaveLength(expected.individuals)
    expect(tree.families).toHaveLength(expected.families)
    const dates = [...tree.individuals, ...tree.families].flatMap(({ events }) => events).filter((event) => event.dateRaw)
    expect(dates).toHaveLength(expected.dates)
  })
})
