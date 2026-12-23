import { describe, expect, it } from 'vitest'
import { parse } from '../../tests/support/gedcom.ts'
import type { GedcomStructure } from '../gedcom/model.ts'
import { projectTree } from '../gedcom/project.ts'
import { citedFacts, describePerson, type StoredRecord } from './person-details.ts'

/** Lit la fiche de @I1@, dont les familles sont toutes celles du fichier. Le rang d'une fiche lui sert d'identifiant. */
function details(...lines: string[]) {
  const tree = projectTree(parse('7.0', ...lines))
  const records = tree.records.map(({ structure }, id): StoredRecord => ({ id, structure }))
  const find = (xref: string) => records.find(({ structure }) => structure.xref === xref)
  const cites = ({ pointer, children }: GedcomStructure): boolean => pointer === '@I1@' || children.some(cites)
  const kinds = (tag: string) => records.filter(({ structure }) => structure.tag === tag)
  return describePerson(
    {
      ...find('@I1@')!,
      families: kinds('FAM'),
      citedIn: kinds('INDI').filter(({ structure }) => structure.xref !== '@I1@' && cites(structure)).map((one) => ({ ...one, personIds: [one.id] })),
    },
    {
      find,
      filesOf: (recordId) =>
        tree.media
          .filter(({ record }) => tree.records[recordId]?.key === record)
          .map(({ position, path, archivePath }) => ({ position, path, state: archivePath ? 'stored' : 'external' })),
    },
  )
}

describe('describePerson', () => {
  it('range les événements de la vie et des unions dans l’ordre', () => {
    const { events } = details(
      '0 @I1@ INDI', '1 BURI', '1 DEAT', '2 DATE 1850', '1 OCCU meunier', '1 RESI', '2 DATE AFT 1840', '1 CHR', '2 DATE 3 MAR 1802',
      '1 BIRT', '2 DATE 3 MAR 1802', '1 EVEN tambour', '2 TYPE Conscription', '2 DATE BEF 1823',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 MARR', '2 TYPE religieux', '2 DATE 1825',
    )
    expect(events.map(({ label }) => label)).toEqual([
      'Naissance', 'Baptême', 'Conscription', 'Mariage (religieux)', 'Résidence', 'Décès', 'Profession', 'Inhumation',
    ])
    expect(events[2]).toMatchObject({ value: 'tambour', date: 'BEF 1823' })
    expect(events[3]!.familyId).toEqual(expect.any(Number))
    expect(events[0]).not.toHaveProperty('familyId')
  })

  it('met une naissance sans date au début et un décès sans date à la fin', () => {
    const { events } = details('0 @I1@ INDI', '1 DEAT Y', '1 OCCU meunier', '1 RESI', '2 DATE 1840', '1 BIRT', '2 PLAC Testigny ,, France', '1 NO MARR')
    expect(events.map(({ label }) => label)).toEqual(['Naissance', 'Résidence', 'Profession', 'N’a pas eu lieu : mariage', 'Décès'])
    expect(events[0]!.place).toBe('Testigny, France')
    expect(events[4]).not.toHaveProperty('value')
  })

  it('lit les noms, le surnom et le type des autres noms', () => {
    const { names } = details('0 @I1@ INDI', '1 NAME Zoé /Modèle/', '2 NICK la Grande', '1 NAME Zoé /Fictif/', '2 TYPE MARRIED', '1 NAME Zoée //')
    expect(names).toMatchObject([
      { text: 'Zoé Modèle', nickname: 'la Grande' }, { text: 'Zoé Fictif', label: 'Nom marital' }, { text: 'Zoée', label: 'Autre nom' },
    ])
    expect(names[0]).not.toHaveProperty('label')
  })

  it('suit notes, notes partagées, sources, dépôts et images', () => {
    const { events, about, unions } = details(
      '0 @I1@ INDI', '1 NOTE Une note', '2 CONT sur deux lignes', '2 SOUR @S1@', '3 PAGE vue 3', '1 SNOTE @N1@', '1 SOUR @S1@', '1 OBJE @O1@', '2 TITL Portrait',
      '1 BIRT', '2 SOUR @S1@', '3 PAGE vue 12', '3 QUAY 3', '3 DATA', '4 TEXT L’an mil huit cent deux', '3 OBJE @O1@', '3 NOTE lisible',
      '0 @F1@ FAM', '1 NOTE Une union', '0 @N1@ SNOTE Partagée',
      '0 @S1@ SOUR', '1 TITL Registre fictif', '1 AUTH Mairie', '1 PUBL En ligne', '1 REPO @R1@', '2 CALN 4 E 12', '1 OBJE @O1@', '1 OBJE @O2@', '1 NOTE Incomplet',
      '0 @R1@ REPO', '1 NAME Archives fictives',
      '0 @O1@ OBJE', '1 FILE acte.jpg', '2 FORM image/jpeg', '2 TITL Acte', '1 FILE acte.PDF', '2 FORM application/pdf',
      '0 @O2@ OBJE', '1 FILE https://exemple.test/a', '2 FORM image/jpeg', '1 FILE file:///C:/a.jpg', '2 FORM image/jpeg',
    )
    expect(about.notes).toMatchObject([{ text: 'Une note\nsur deux lignes', citations: [{ title: 'Registre fictif', page: 'vue 3' }] }, { text: 'Partagée' }])
    expect(about.citations).toHaveLength(1)
    expect(about.media).toMatchObject([{ title: 'Portrait', kind: 'image', position: 0 }, { title: 'Portrait', kind: 'pdf', position: 1 }])
    const [citation] = events[0]!.citations
    expect(citation).toMatchObject({
      title: 'Registre fictif', page: 'vue 12', author: 'Mairie', publication: 'En ligne', repository: 'Archives fictives, 4 E 12',
      quality: 'Preuve directe', text: 'L’an mil huit cent deux', notes: ['lisible', 'Incomplet'],
    })
    // L'image citée par l'événement et par la source n'apparaît qu'une fois.
    expect(citation!.media.map(({ title, state, url }) => [title, state, url])).toEqual([
      ['Acte', 'stored', undefined], ['acte.PDF', 'stored', undefined], ['a', 'external', 'https://exemple.test/a'], ['a.jpg', 'external', undefined],
    ])
    expect(unions).toMatchObject([{ notes: [{ text: 'Une union' }] }])
  })

  it('relie les témoins dans les deux sens', () => {
    const { events, associates, appearances } = details(
      '0 @I1@ INDI', '1 ASSO @I2@', '2 ROLE FRIEND', '1 BIRT', '2 ASSO @I2@', '3 ROLE GODP', '4 PHRASE marraine', '2 ASSO @VOID@', '3 PHRASE Un voisin', '3 ROLE WITN',
      '0 @I2@ INDI', '1 DEAT', '2 DATE 1850', '2 ASSO @I1@', '3 ROLE WITN', '1 ASSO @I1@', '2 ROLE NGHBR',
    )
    expect(events[0]!.associates).toEqual([{ role: 'Marraine', personId: 2 }, { role: 'Témoin', name: 'Un voisin' }])
    expect(associates).toEqual([{ role: 'Ami ou amie', personId: 2 }])
    expect(appearances).toEqual([
      { personIds: [2], role: 'Voisin ou voisine' },
      { personIds: [2], role: 'Témoin', event: 'Décès', date: '1850' },
    ])
  })

  it('supporte des liens cassés, une source qui se cite et une note en HTML', () => {
    const { about } = details(
      '0 @I1@ INDI', '1 SOUR @S9@', '1 SOUR @S1@', '1 OBJE @O9@', '1 SNOTE @N9@', '1 NOTE <p>Un &amp; deux</p><script>x</script>', '2 MIME text/html',
      '0 @S1@ SOUR', '1 NOTE en boucle', '2 SOUR @S1@',
    )
    expect(about.citations.map(({ title }) => title)).toEqual(['Source sans titre', 'Source sans titre'])
    expect(about.media).toEqual([])
    expect(about.notes).toEqual([{ text: 'Un & deux\nx', citations: [] }])
  })

  it('assemble une adresse sans répéter ses lignes', () => {
    const { events } = details('0 @I1@ INDI', '1 RESI', '2 ADDR 3 rue Fictive', '3 ADR1 3 rue Fictive', '3 CITY Testigny', '2 AGE 38y', '2 CAUS inconnue')
    expect(events[0]).toMatchObject({ address: '3 rue Fictive\nTestigny', age: '38y', cause: 'inconnue' })
  })
})

describe('actes', () => {
  const act = ['0 @S1@ SOUR', '1 TITL Acte 43', '1 _REGISTER 1801-1805', '1 _VIEW 43', '1 _LINK https://exemple.fr/43', '1 TEXT L’an dix', '1 REPO @R1@', '2 CALN 3 E 12', '0 @R1@ REPO', '1 NAME Archives de Testigny']

  it('dit la cote, la vue, le lien et le niveau de confiance d’un fait', () => {
    const { events } = details('0 @I1@ INDI', '1 BIRT', '2 DATE 1802', '2 SOUR @S1@', '3 QUAY 2', '2 SOUR @S1@', '3 QUAY 3', ...act)
    expect(events[0]).toMatchObject({ quality: '3' })
    expect(events[0]!.citations[1]).toMatchObject({
      title: 'Acte 43', repository: 'Archives de Testigny, 3 E 12', register: '1801-1805', view: '43', link: 'https://exemple.fr/43', text: 'L’an dix', actId: expect.any(Number),
    })
  })

  it('distingue les versions d’un même fait, et dit qui était en vie', () => {
    const { events } = details(
      '0 @I1@ INDI', '1 BIRT', '2 DATE 1802', '1 BIRT', '2 DATE 1801', '1 CENS', '2 DATE 1836', '1 CENS', '2 DATE 1841', '1 DEAT', '2 DATE 1850', '2 ASSO @VOID@', '3 PHRASE Le père', '3 ROLE FATH', '3 _LIFE DEAD',
    )
    expect(events.map(({ date, isOther }) => [date, isOther])).toEqual([['1801', true], ['1802', undefined], ['1836', undefined], ['1841', undefined], ['1850', undefined]])
    expect(events.at(-1)!.associates).toEqual([{ role: 'Père', name: 'Le père', life: 'dead' }])
  })

  it('liste ce qu’une fiche appuie sur un acte', () => {
    const { records } = parse('7.0', '0 @I1@ INDI', '1 NAME Jean /Témoin/', '2 SOUR @S1@', '1 BIRT', '2 DATE 1802', '2 PLAC Testigny', '2 SOUR @S1@', '3 QUAY 3', '1 OCCU meunier', '2 SOUR @S1@', '1 DEAT', '2 SOUR @S2@', '1 SOUR @S1@')
    expect(citedFacts(records.find(({ xref }) => xref === '@I1@')!, '@S1@')).toEqual([
      { label: 'Nom' }, { label: 'Naissance', date: '1802', place: 'Testigny', quality: '3' }, { label: 'Profession : meunier' }, {},
    ])
  })
})
