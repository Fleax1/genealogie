import { describe, expect, it } from 'vitest'
import { describeActChange, describeChange } from './changes.ts'
import { structure } from './edit.ts'
import type { GedcomStructure } from '../gedcom/model.ts'

const link = (tag: string, pointer: string, children: GedcomStructure[] = []) => ({ ...structure(tag, undefined, children), pointer })
const names = (pointer: string) => ({ '@I1@': 'Pierre Témoin', '@I2@': 'Jean Témoin' })[pointer]

describe('liens de famille dans l’historique', () => {
  it('la famille cite ses membres par leur nom', () => {
    const family = structure('FAM', undefined, [link('HUSB', '@I1@'), link('CHIL', '@I2@'), link('CHIL', '@I9@')])
    expect(describeChange(null, family, names)).toEqual([
      { label: 'Conjoint', after: 'Pierre Témoin' }, { label: 'Enfant', after: 'Jean Témoin' }, { label: 'Enfant', after: 'personne absente de l’arbre' },
    ])
  })
  it('la fiche ne répète pas un lien ajouté ou retiré, mais dit quand sa nature change', () => {
    const person = (...children: GedcomStructure[]) => structure('INDI', undefined, children)
    const [birth, adopted] = [link('FAMC', '@F1@'), link('FAMC', '@F1@', [structure('PEDI', 'ADOPTED')])]
    expect(describeChange(person(), person(birth, link('FAMS', '@F2@')), names)).toEqual([])
    expect(describeChange(person(birth), person(), names)).toEqual([])
    expect(describeChange(person(birth), person(adopted), names)).toEqual([{ label: 'Filiation', before: 'de naissance', after: expect.stringMatching(/adopti/) }])
  })
})

describe('actes dans l’historique', () => {
  const titles = (pointer: string) => names(pointer) ?? ({ '@S1@': 'Acte 43', '@R1@': 'Archives de Testigny' })[pointer]
  const birth = (...children: GedcomStructure[]) => structure('INDI', undefined, [structure('BIRT', undefined, [structure('DATE', '1802'), ...children])])
  const source = link('SOUR', '@S1@', [structure('QUAY', '3')])
  const father = link('ASSO', '@I1@', [structure('ROLE', 'FATH'), structure('_LIFE', 'DEAD')])

  it('un événement dit la source et les personnes qu’il cite', () => {
    const lines = [{ label: 'Naissance, source', after: 'Acte 43, prouvé' }, { label: 'Naissance, personne citée', after: 'Pierre Témoin, père, décédé' }]
    expect(describeChange(birth(), birth(source, father), titles)).toEqual(lines)
    expect(describeChange(structure('INDI'), birth(source, father), titles)).toEqual([{ label: 'Naissance', after: '1802' }])
    expect(describeChange(birth(source), birth(), titles)).toEqual([{ label: 'Naissance, source', before: 'Acte 43, prouvé' }])
  })

  it('un acte dit chaque champ changé', () => {
    const act = (...children: GedcomStructure[]) => structure('SOUR', undefined, children)
    const long = 'mot '.repeat(60)
    expect(describeActChange(
      act(structure('TITL', 'A'), structure('TEXT', `${long}un`)),
      act(structure('TITL', 'B'), structure('TEXT', `${long}deux`), link('REPO', '@R1@', [structure('CALN', '3 E 12')]), link('OBJE', '@O1@')), titles,
    )).toEqual([
      { label: 'Titre', before: 'A', after: 'B' }, { label: 'Dépôt', after: 'Archives de Testigny' }, { label: 'Cote', after: '3 E 12' },
      { label: 'Transcription', before: 'ancien texte', after: 'nouveau texte' }, { label: 'Images', after: '1 image' },
    ])
  })
})
