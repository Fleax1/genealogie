import { describe, expect, it } from 'vitest'
import { parse, toLines } from '../tests/support/gedcom.ts'
import { family, person } from '../tests/support/family.ts'
import { familyLinks, indexRecords, pedigreeOf } from './gedcom/family-links.ts'
import type { GedcomStructure } from './gedcom/model.ts'
import { applyRelativeEdit, readRelativeEdit, type NewPerson, type RecordStore, type RelativeEdit } from './relatives.ts'

/** Un arbre en mémoire. Les fiches portent leur rang : I1 est la fiche 1, et ainsi de suite dans l'ordre du fichier. */
class Tree {
  records: Map<number, GedcomStructure>
  #next = 100
  living = new Set<number>()
  photos = new Map<string, number>()
  /** Fiches écrites par un changement : les autres restent comme dans le fichier, qui peut ne noter un lien que d'un côté. */
  #written = new Set<string | undefined>()
  constructor(...lines: string[]) {
    this.records = new Map(parse('7.0', ...lines).records.filter(({ tag }) => tag !== 'HEAD' && tag !== 'TRLR').map((one, at) => [at + 1, one]))
  }
  idOf = (xref: string) => [...this.records].find(([, one]) => one.xref === xref)?.[0]
  links() {
    return familyLinks(indexRecords([...this.records.values()]).byId).map(({ family: familyXref, individual, role }) => ({ family: this.idOf(familyXref)!, individual: this.idOf(individual)!, role }))
  }
  store(): RecordStore {
    const text = (one: GedcomStructure) => JSON.stringify(one)
    return {
      read: (id) => this.records.get(id),
      idOf: this.idOf,
      reserve: (kind) => ({ id: ++this.#next, xref: `@N${kind[0]}${this.#next}@` }),
      freeXref: (kind, id) => `@X${kind[0]}${id}@`,
      members: (id) => this.links().filter((one) => one.family === id).map(({ individual, role }) => ({ id: individual, role })),
      familiesOf: (id) => this.links().filter((one) => one.individual === id).map(({ family: own, role }) => ({ id: own, role })),
      citing: (xref) => [...this.records].filter(([, one]) => text(one).includes(`"pointer":"${xref}"`)).map(([id]) => id),
      photoOf: (xref) => this.photos.get(xref),
      isLiving: (id) => this.living.has(id),
    }
  }
  apply(edit: RelativeEdit) {
    const change = applyRelativeEdit(this.store(), edit)
    for (const { recordId, before, after } of change.records) {
      expect(this.records.get(recordId) ?? null).toBe(before)
      this.#written.add(after?.xref)
      if (after) this.records.set(recordId, after)
      else this.records.delete(recordId)
    }
    return change
  }
  lines = (id: number) => toLines([this.records.get(id)!])
  /** Chaque lien d'une famille modifiée est noté des deux côtés, et aucun ne vise une fiche absente. */
  expectSound() {
    const known = new Set([...this.records.values()].map(({ xref }) => xref))
    const pointers = (one: GedcomStructure): string[] => one.children.flatMap((child) => [...(child.pointer ? [child.pointer] : []), ...pointers(child)])
    for (const one of this.records.values()) for (const pointer of pointers(one)) expect(pointer === '@VOID@' || known.has(pointer)).toBe(true)
    const links = familyLinks(indexRecords([...this.records.values()]).byId)
    expect(links.filter(({ family: own, inFamily, inIndividual }) => this.#written.has(own) && !(inFamily && inIndividual))).toEqual([])
  }
}

const blank = { date: '', place: '' }
const someone = (given: string, change: Partial<NewPerson> = {}): { person: NewPerson } =>
  ({ person: { given, surname: 'Témoin', sex: '', birth: blank, isDead: false, death: blank, ...change } })
/** Pierre (1), Anne (2), leur fils Jean (3), dans la famille 4. */
const couple = () => new Tree(...family)

describe('ajouter un parent', () => {
  it('crée la famille, le père et les liens des deux côtés', () => {
    const tree = new Tree(...person('I1', 'Jean /Témoin/'))
    const { personId } = tree.apply({ kind: 'parent', of: 1, familyId: null, pedigree: 'birth', who: someone('Paul', { sex: 'M', birth: { date: 'vers 1770', place: 'Testigny' }, isDead: true }) })
    expect(tree.lines(personId!)).toEqual([
      '0 @NI101@ INDI', '1 NAME Paul /Témoin/', '2 GIVN Paul', '2 SURN Témoin', '1 SEX M', '1 BIRT', '2 DATE ABT 1770', '2 PLAC Testigny', '1 DEAT Y', '1 FAMS @NF102@',
    ])
    expect(tree.lines(102)).toEqual(['0 @NF102@ FAM', '1 HUSB @NI101@', '1 CHIL @I1@'])
    expect(tree.lines(1).slice(-2)).toEqual(['1 FAMC @NF102@', '2 PEDI BIRTH'])
    tree.expectSound()
  })

  it('complète la famille où il manque, et laisse la filiation comme elle est', () => {
    const tree = new Tree(...person('I1', 'Anne /Fictif/'), '1 SEX F', ...person('I2', 'Jean /Témoin/'), '0 @F1@ FAM', '1 WIFE @I1@', '1 CHIL @I2@', '1 MARR Y')
    tree.apply({ kind: 'parent', of: 2, familyId: 3, pedigree: 'birth', who: someone('Paul', { sex: 'M' }) })
    expect(tree.lines(3)).toEqual(['0 @F1@ FAM', '1 HUSB @NI101@', '1 WIFE @I1@', '1 CHIL @I2@', '1 MARR Y'])
    expect(tree.lines(2)).toEqual(['0 @I2@ INDI', '1 NAME Jean /Témoin/', '1 FAMC @F1@'])
    tree.expectSound()
    expect(() => tree.apply({ kind: 'parent', of: 2, familyId: 3, pedigree: 'birth', who: someone('Autre') })).toThrow('déjà deux')
  })

  it('prend la place restante, même pour deux parents du même sexe', () => {
    const tree = new Tree(...person('I1', 'Anne /Fictif/'), '1 SEX F', ...person('I2', 'Jean /Témoin/'), '0 @F1@ FAM', '1 WIFE @I1@', '1 HUSB @VOID@', '1 CHIL @I2@')
    tree.apply({ kind: 'parent', of: 2, familyId: 3, pedigree: 'birth', who: someone('Rose', { sex: 'F' }) })
    expect(tree.lines(3)).toEqual(['0 @F1@ FAM', '1 HUSB @NI101@', '1 WIFE @I1@', '1 CHIL @I2@'])
  })

  it('rejoint l’union que les deux parents ont déjà, sans en créer une seconde', () => {
    const tree = new Tree(...family, ...person('I5', 'Zoé /Témoin/', '1799'), '1 FAMC @F2@', '2 PEDI ADOPTED', '0 @F2@ FAM', '1 WIFE @I2@', '1 CHIL @I5@')
    tree.apply({ kind: 'parent', of: 5, familyId: 6, pedigree: 'birth', who: { id: 1 } })
    expect(tree.records.has(6)).toBe(false)
    // Zoé, née avant Jean, passe devant lui, et reste adoptée.
    expect(tree.lines(4)).toEqual(['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I5@', '1 CHIL @I3@'])
    expect(tree.lines(5).slice(-2)).toEqual(['1 FAMC @F1@', '2 PEDI ADOPTED'])
    expect(tree.lines(2).filter((line) => line.includes('FAMS'))).toEqual(['1 FAMS @F1@'])
    tree.expectSound()
  })

  it('garde une seconde union si elle porte une information', () => {
    const tree = new Tree(...family, ...person('I5', 'Zoé /Témoin/'), '0 @F2@ FAM', '1 WIFE @I2@', '1 CHIL @I5@', '1 MARR', '2 DATE 1799')
    tree.apply({ kind: 'parent', of: 5, familyId: 6, pedigree: 'birth', who: { id: 1 } })
    expect(tree.lines(6)).toEqual(['0 @F2@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I5@', '1 MARR', '2 DATE 1799'])
    tree.expectSound()
  })
})

describe('ajouter un conjoint, un enfant, un frère ou une sœur', () => {
  it('un conjoint, avec le mariage', () => {
    const tree = couple()
    tree.apply({ kind: 'partner', of: 3, familyId: null, who: someone('Rose', { sex: 'F' }), marriage: { date: '3 mai 1825', place: 'Testigny' } })
    expect(tree.lines(102)).toEqual(['0 @NF102@ FAM', '1 HUSB @I3@', '1 WIFE @NI101@', '1 MARR', '2 DATE 3 MAY 1825', '2 PLAC Testigny'])
    tree.expectSound()
  })

  it('un enfant se range par date de naissance, sinon à la fin', () => {
    const tree = couple()
    const add = (given: string, date: string) => tree.apply({ kind: 'child', of: 1, familyId: 4, pedigree: 'birth', who: someone(given, { birth: { date, place: '' } }) })
    add('Aîné', '1798')
    add('Inconnu', '')
    add('Cadet', '1805')
    expect(tree.lines(4).filter((line) => line.includes('CHIL'))).toEqual(['1 CHIL @NI101@', '1 CHIL @I3@', '1 CHIL @NI102@', '1 CHIL @NI103@'])
    tree.expectSound()
  })

  it('un enfant sans autre parent connu, puis une fratrie sans parents', () => {
    const tree = new Tree(...person('I1', 'Anne /Fictif/'), '1 SEX F')
    tree.apply({ kind: 'child', of: 1, familyId: null, pedigree: 'recognized', who: someone('Paul') })
    expect(tree.lines(102)).toEqual(['0 @NF102@ FAM', '1 WIFE @I1@', '1 CHIL @NI101@'])
    expect(tree.lines(101).slice(-3)).toEqual(['1 FAMC @NF102@', '2 PEDI OTHER', '3 PHRASE Enfant reconnu'])
    tree.apply({ kind: 'sibling', of: 1, familyId: null, pedigree: 'birth', who: someone('Rose') })
    expect(tree.lines(104)).toEqual(['0 @NF104@ FAM', '1 CHIL @I1@', '1 CHIL @NI103@'])
    tree.expectSound()
  })

  it('relie deux personnes déjà dans l’arbre, sans fiche en double', () => {
    const tree = new Tree(...family, ...person('I5', 'Luc /Témoin/'))
    expect(tree.apply({ kind: 'sibling', of: 3, familyId: 4, pedigree: 'uncertain', who: { id: 5 } }).personId).toBe(5)
    expect(tree.lines(5).slice(-2)).toEqual(['1 FAMC @F1@', '2 STAT CHALLENGED'])
    tree.expectSound()
    expect(() => tree.apply({ kind: 'sibling', of: 3, familyId: 4, pedigree: 'birth', who: { id: 5 } })).toThrow('déjà dans cette famille')
  })

  it('donne un identifiant propre à une fiche qui n’en a pas, ou qui partage le sien', () => {
    const tree = new Tree(...person('I1', 'Jean /Témoin/'), '0 INDI', '1 NAME Sans identifiant', ...person('I1', 'Double //'))
    tree.apply({ kind: 'partner', of: 2, familyId: null, who: { id: 3 }, marriage: blank })
    expect([tree.records.get(2)!.xref, tree.records.get(3)!.xref]).toEqual(['@XI2@', '@XI3@'])
    expect(tree.lines(1)).toEqual(['0 @I1@ INDI', '1 NAME Jean /Témoin/'])
    tree.expectSound()
  })
})

describe('refus', () => {
  it('une personne ne devient pas son propre ancêtre', () => {
    const tree = couple()
    const before = new Map(tree.records)
    expect(() => tree.apply({ kind: 'parent', of: 1, familyId: null, pedigree: 'birth', who: { id: 3 } })).toThrow('Pierre Témoin serait son propre ancêtre')
    expect(() => tree.apply({ kind: 'child', of: 3, familyId: null, pedigree: 'adopted', who: { id: 1 } })).toThrow('propre ancêtre')
    expect(() => tree.apply({ kind: 'child', of: 1, familyId: 4, pedigree: 'birth', who: { id: 2 } })).toThrow('propre ancêtre')
    expect(() => tree.apply({ kind: 'partner', of: 1, familyId: null, who: { id: 1 }, marriage: blank })).toThrow('autre personne')
    expect(tree.records).toEqual(before)
  })

  it('une boucle déjà dans le fichier ne bloque pas', () => {
    const tree = new Tree(...person('I1', 'A //'), ...person('I2', 'B //'), '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@', '0 @F2@ FAM', '1 HUSB @I2@', '1 CHIL @I1@')
    tree.apply({ kind: 'child', of: 1, familyId: 3, pedigree: 'birth', who: someone('C') })
    tree.expectSound()
  })

  it('une fiche vide, absente, ou une famille étrangère', () => {
    const tree = new Tree(...family, ...person('I5', 'Luc /Témoin/'))
    expect(() => tree.apply({ kind: 'child', of: 1, familyId: 4, pedigree: 'birth', who: someone(' '.trim(), { surname: '' }) })).toThrow('au moins')
    expect(() => tree.apply({ kind: 'child', of: 1, familyId: 4, pedigree: 'birth', who: { id: 77 } })).toThrow('plus dans l’arbre')
    expect(() => tree.apply({ kind: 'child', of: 5, familyId: 4, pedigree: 'birth', who: someone('Paul') })).toThrow('plus celle')
    expect(() => tree.apply({ kind: 'child', of: 4, familyId: null, pedigree: 'birth', who: someone('Paul') })).toThrow('plus dans l’arbre')
  })
})

describe('nature de la filiation', () => {
  it('se change sans toucher au reste du lien', () => {
    const tree = new Tree(...family.slice(0, -4), '1 FAMC @F1@', '2 PEDI ADOPTED', '3 PHRASE Pupille', '2 STAT PROVEN', '2 NOTE Vu au tribunal', ...family.slice(-4))
    const set = (pedigree: 'birth' | 'recognized' | 'adopted' | 'uncertain') => {
      tree.apply({ kind: 'pedigree', personId: 3, familyId: 4, pedigree })
      return pedigreeOf(tree.records.get(3)!.children.find(({ tag }) => tag === 'FAMC')!)
    }
    const before = tree.records.get(3)
    expect(set('adopted')).toBe('ADOPTED')
    expect(tree.records.get(3)).toBe(before)
    expect(set('recognized')).toBe('RECOGNIZED')
    expect(tree.lines(3).slice(-5)).toEqual(['1 FAMC @F1@', '2 PEDI OTHER', '3 PHRASE Enfant reconnu', '2 STAT PROVEN', '2 NOTE Vu au tribunal'])
    expect(set('uncertain')).toBe('CHALLENGED')
    expect(set('birth')).toBe('BIRTH')
    expect(tree.lines(3).slice(-3)).toEqual(['1 FAMC @F1@', '2 PEDI BIRTH', '2 NOTE Vu au tribunal'])
    tree.expectSound()
  })
})

describe('détacher', () => {
  it('retire le lien des deux côtés et garde les autres', () => {
    const tree = couple()
    tree.apply({ kind: 'unlink', personId: 3, familyId: 4, role: 'child' })
    expect(tree.lines(4)).toEqual(['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@'])
    expect(tree.lines(3).some((line) => line.includes('FAMC'))).toBe(false)
    tree.expectSound()
    expect(() => tree.apply({ kind: 'unlink', personId: 3, familyId: 4, role: 'child' })).toThrow('plus dans cette famille')
  })

  it('une famille qui ne relie plus personne disparaît, sauf si elle porte une information', () => {
    const tree = couple()
    tree.apply({ kind: 'unlink', personId: 3, familyId: 4, role: 'child' })
    tree.apply({ kind: 'unlink', personId: 1, familyId: 4, role: 'partner' })
    expect(tree.records.has(4)).toBe(false)
    expect(tree.lines(2).some((line) => line.includes('FAMS'))).toBe(false)
    tree.expectSound()

    const married = new Tree(...family.slice(0, -1), '1 MARR', '2 DATE 1800')
    married.apply({ kind: 'unlink', personId: 1, familyId: 4, role: 'partner' })
    expect(married.lines(4)).toEqual(['0 @F1@ FAM', '1 WIFE @I2@', '1 MARR', '2 DATE 1800'])
    married.expectSound()
  })
})

describe('supprimer une fiche', () => {
  const cited = [...family, '1 MARR', '2 ASSO @I5@', '3 ROLE WITN', ...person('I5', 'Rose /Modèle/'), '1 ASSO @I3@', '2 PHRASE son filleul', '1 _LIEN @I3@', '1 ALIA @I3@']
  it('retire ses liens, et la garde citée en toutes lettres', () => {
    const tree = new Tree(...cited)
    tree.apply({ kind: 'delete', personId: 3 })
    expect(tree.records.has(3)).toBe(false)
    expect(tree.lines(5)).toEqual(['0 @I5@ INDI', '1 NAME Rose /Modèle/', '1 ASSO @VOID@', '2 PHRASE son filleul (Jean Témoin)', '1 _LIEN @VOID@', '1 ALIA @VOID@', '2 PHRASE Jean Témoin'])
    tree.apply({ kind: 'delete', personId: 5 })
    expect(tree.lines(4)).toEqual(['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 ASSO @VOID@', '3 PHRASE Rose Modèle', '3 ROLE WITN'])
    tree.expectSound()
  })

  it('le nom d’une personne vivante ne passe pas dans la fiche d’un autre', () => {
    const tree = new Tree(...cited)
    tree.living.add(3)
    tree.apply({ kind: 'delete', personId: 3 })
    expect(tree.lines(5).join()).not.toMatch(/Jean/)
    tree.expectSound()
  })

  it('emporte une famille qui ne relie plus personne', () => {
    const tree = new Tree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Paul /Témoin/'), '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@')
    tree.apply({ kind: 'delete', personId: 2 })
    expect(tree.records.size).toBe(1)
    expect(tree.lines(1)).toEqual(['0 @I1@ INDI', '1 NAME Jean /Témoin/'])
  })
})

describe('readRelativeEdit', () => {
  it('nettoie les textes et refuse le reste', () => {
    const who = someone(' Paul\n', { sex: 'M' })
    const edit = { kind: 'child', of: 1, familyId: null, pedigree: 'birth', who }
    expect(readRelativeEdit(edit)).toMatchObject({ who: { person: { given: 'Paul' } } })
    const bad = [
      null, {}, { kind: 'person', who }, { ...edit, of: -1 }, { ...edit, familyId: undefined }, { ...edit, pedigree: 'autre' }, { ...edit, who: {} }, { ...edit, kind: 'partner' },
      { ...edit, who: someone('Paul', { sex: 'Z' }) }, { ...edit, who: { person: { ...who.person, isDead: 'oui' } } }, { kind: 'delete' }, { kind: 'unlink', personId: 1, familyId: 2, role: 'x' },
      { kind: 'pedigree', personId: 1, familyId: 2 },
    ]
    for (const one of bad) expect(readRelativeEdit(one)).toBeUndefined()
  })
})
