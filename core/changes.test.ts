import { describe, expect, it } from 'vitest'
import { describeChange } from './changes.ts'
import { structure } from './edit.ts'
import type { GedcomStructure } from './gedcom/model.ts'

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
