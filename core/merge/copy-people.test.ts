import { describe, expect, it } from 'vitest'
import { family, person } from '../../tests/support/family.ts'
import { MemoryTree as Tree } from '../../tests/support/memory-tree.ts'
import { branchToCopy, prepareCopy, readCopyChoice, type CopiedFile } from './copy-people.ts'
import { indexTree, type CompactTree } from '../tree/compact.ts'

/** Copie ces fiches d'un arbre à l'autre et écrit le résultat. `present` : du premier vers le second. */
function copy(from: Tree, to: Tree, people: number[], present: Record<number, number> = {}, more: { known?: Record<number, number>; files?: Record<string, string> } = {}) {
  const pairs = (list: Record<number, number>) => new Map(Object.entries(list).map(([a, b]) => [Number(a), b]))
  const before = JSON.stringify([...from.records])
  const asked: CopiedFile[] = []
  const nameFile = (one: CopiedFile) => {
    asked.push(one)
    return more.files?.['portrait' in one ? one.portrait : `${one.recordId}.${one.position}`]
  }
  const result = prepareCopy({ source: from.store(), target: to.store(), people, present: pairs(present), known: pairs(more.known ?? {}), nameFile })
  to.write(result.records)
  to.expectSound()
  // L'arbre de départ n'est jamais touché.
  expect(JSON.stringify([...from.records])).toBe(before)
  return { ...result, asked, idOf: new Map(result.created) }
}
const names = (tree: Tree) => [...tree.records.values()].filter(({ tag }) => tag === 'INDI').map((one) => one.children.find(({ tag }) => tag === 'NAME')?.payload)
const families = (tree: Tree) => [...tree.records.values()].filter(({ tag }) => tag === 'FAM').length

describe('copier des personnes', () => {
  it('copie une famille entière dans un arbre vide, avec de nouveaux identifiants', () => {
    const to = new Tree()
    const { counts, idOf } = copy(new Tree(...family, '1 MARR', '2 DATE 1800'), to, [1, 2, 3])
    expect(counts).toEqual({ people: 3, families: 1, sources: 0, media: 0, others: 0, reused: 0 })
    expect(names(to)).toEqual(['Pierre /Témoin/', 'Anne /Fictif/', 'Jean /Témoin/'])
    expect(to.lines(idOf.get(4)!)).toEqual(['0 @NF104@ FAM', '1 HUSB @NI101@', '1 WIFE @NI102@', '1 CHIL @NI103@', '1 MARR', '2 DATE 1800'])
    expect(to.lines(idOf.get(3)!)).toEqual(['0 @NI103@ INDI', '1 NAME Jean /Témoin/', '1 BIRT', '2 DATE 12 MAR 1802', '1 FAMC @NF104@'])
  })

  it('une fiche seule garde ses informations, sans lien vers sa famille', () => {
    const to = new Tree(...person('I1', 'Marcel /Autre/'))
    const { counts, idOf } = copy(new Tree(...family.slice(0, -4), '1 OCCU meunier', '2 _LU oui', '1 FAMC @F1@', ...family.slice(-4)), to, [3])
    expect(counts).toMatchObject({ people: 1, families: 0 })
    expect(to.lines(idOf.get(3)!)).toEqual(['0 @NI101@ INDI', '1 NAME Jean /Témoin/', '1 BIRT', '2 DATE 12 MAR 1802', '1 OCCU meunier', '2 _LU oui'])
  })

  it('garde une union dont l’autre conjoint est inconnu', () => {
    const to = new Tree()
    copy(new Tree(...person('I1', 'Anne /Fictif/'), '0 @F1@ FAM', '1 WIFE @I1@', '1 MARR Y'), to, [1])
    expect(families(to)).toBe(1)
  })

  it('emporte tout ce que la branche cite : sources, dépôts, images et notes partagées', () => {
    const from = new Tree(
      ...person('I1', 'Jean /Témoin/', '1802'), '2 SOUR @S1@', '3 PAGE vue 12', '1 OBJE @O1@', '1 SNOTE @N1@', ...person('I2', 'Paul /Autre/'), '1 SOUR @S2@',
      '0 @S1@ SOUR', '1 TITL Registre fictif', '1 REPO @R1@', '1 OBJE @O1@', '0 @S2@ SOUR', '1 TITL Ailleurs', '0 @R1@ REPO', '1 NAME Archives fictives',
      '0 @O1@ OBJE', '1 FILE acte.jpg', '2 FORM image/jpeg', '2 TITL Vue', '0 @N1@ SNOTE Une note', '1 SOUR @S1@',
    )
    const to = new Tree()
    const name = `${'1'.repeat(24)}.png`
    const { counts, asked, idOf } = copy(from, to, [1], {}, { files: { '6.0': name } })
    expect(counts).toEqual({ people: 1, families: 0, sources: 1, media: 1, others: 2, reused: 0 })
    expect(asked).toEqual([{ recordId: 6, position: 0 }])
    expect(to.lines(idOf.get(6)!).slice(1)).toEqual([`1 FILE photos/${name}`, '2 FORM image/png', '2 TITL Vue'])
    expect(to.lines(idOf.get(1)!)).toContain(`2 SOUR ${to.records.get(idOf.get(3)!)!.xref}`)
    expect([...to.records.values()].some((one) => JSON.stringify(one).includes('Ailleurs'))).toBe(false)
  })

  it('ne se perd pas dans des notes et des sources qui se citent l’une l’autre', () => {
    const to = new Tree()
    const { counts } = copy(new Tree(...person('I1', 'Jean //'), '1 SOUR @S1@', '0 @S1@ SOUR', '1 SNOTE @N1@', '0 @N1@ SNOTE Boucle', '1 SOUR @S1@'), to, [1])
    expect(counts).toMatchObject({ sources: 1, others: 1 })
  })

  it('un témoin resté dans l’autre arbre garde son nom en toutes lettres', () => {
    const from = new Tree(...person('I1', 'Jean /Témoin/', '1802'), '2 ASSO @I2@', '3 ROLE GODP', '1 SOUR @S9@', ...person('I2', 'Rose /Modèle/'))
    const to = new Tree(...person('I1', 'Marcel /Autre/'))
    const { idOf } = copy(from, to, [1])
    expect(to.lines(idOf.get(1)!).slice(4)).toEqual(['2 ASSO @VOID@', '3 PHRASE Rose /Modèle/'.replaceAll('/', ''), '3 ROLE GODP', '1 SOUR @VOID@'])
  })

  it('le portrait suit avec son fichier, ou disparaît sans lui', () => {
    const [old, next] = ['1', '2'].map((digit) => `${digit.repeat(24)}.jpg`)
    const from = new Tree(...person('I1', 'Jean /Témoin/'), `1 _PORTRAIT photos/${old}`)
    const [withFile, without] = [new Tree(), new Tree()]
    expect(withFile.lines(copy(from, withFile, [1], {}, { files: { [old!]: next! } }).idOf.get(1)!)).toContain(`1 _PORTRAIT photos/${next}`)
    expect(without.lines(copy(from, without, [1]).idOf.get(1)!)).toHaveLength(2)
  })
})

describe('personnes déjà présentes', () => {
  it('rattache un enfant au couple déjà là, sans toucher à ce qu’il dit', () => {
    const from = new Tree(...family.slice(0, -4), '1 FAMC @F1@', '2 PEDI ADOPTED', ...family.slice(-4), '1 MARR', '2 DATE 1800')
    const to = new Tree(...person('I1', 'Pierre /Témoin/', '1771'), ...person('I2', 'Anne /Fictif/'), '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1799')
    const { counts, idOf } = copy(from, to, [1, 2, 3], { 1: 1, 2: 2 })
    expect(counts).toMatchObject({ people: 1, families: 0 })
    expect(to.lines(3)).toEqual(['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1799', '1 CHIL @NI101@'])
    expect(to.lines(idOf.get(3)!).slice(-2)).toEqual(['1 FAMC @F1@', '2 PEDI ADOPTED'])
    expect(to.lines(1).slice(0, 4)).toEqual(['0 @I1@ INDI', '1 NAME Pierre /Témoin/', '1 BIRT', '2 DATE 1771'])
  })

  it('donne à un enfant déjà là les parents qui lui manquaient', () => {
    const to = new Tree(...person('I1', 'Jean /Témoin/'))
    const { counts } = copy(new Tree(...family), to, [1, 2, 3], { 3: 1 })
    expect(counts).toMatchObject({ people: 2, families: 1 })
    expect(to.lines(1)).toEqual(['0 @I1@ INDI', '1 NAME Jean /Témoin/', '1 FAMC @NF103@'])
  })

  it('complète sa famille s’il n’a qu’un parent connu, le même', () => {
    const to = new Tree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Pierre /Témoin/'), '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@')
    const { counts } = copy(new Tree(...family, '1 MARR', '2 DATE 1800'), to, [1, 2, 3], { 3: 1, 1: 2 })
    expect(counts).toMatchObject({ people: 1, families: 0 })
    // La famille ne disait rien du couple : son mariage arrive avec la mère.
    expect(to.lines(3)).toEqual(['0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @NI101@', '1 CHIL @I1@', '1 MARR', '2 DATE 1800'])
  })

  it('ne donne pas de seconds parents à qui en a déjà', () => {
    const to = new Tree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Luc /Tout-Autre/'), '1 SEX M', '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@')
    const { counts, apart } = copy(new Tree(...family), to, [1, 2, 3], { 3: 1 })
    expect([counts.people, counts.families, apart]).toEqual([2, 1, [1]])
    expect(to.lines(1).filter((line) => line.includes('FAMC'))).toEqual([])
  })

  it('une famille qui ne relierait plus personne n’est pas créée', () => {
    const from = new Tree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Pierre /Témoin/'), '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@')
    const to = new Tree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Luc /Tout-Autre/'), '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@')
    const { counts, apart } = copy(from, to, [1, 2], { 1: 1 })
    expect([counts.people, counts.families, apart]).toEqual([1, 0, [1]])
  })

  it('rattache une fiche seule à ses frères et sœurs reliés, même hors de la branche', () => {
    const from = new Tree(...family.slice(0, -4), ...person('I4', 'Zoé /Témoin/', '1804'), ...family.slice(-4), '1 CHIL @I4@')
    const to = new Tree(...family)
    copy(from, to, [4], { 3: 3 })
    expect(to.lines(4)).toContain('1 CHIL @NI101@')
    expect(families(to)).toBe(1)
  })

  it('refuse une copie qui ferait d’une personne son propre ancêtre', () => {
    const from = new Tree(...person('I1', 'A //'), ...person('I2', 'B //'), ...person('I3', 'C //'), '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@', '0 @F2@ FAM', '1 HUSB @I2@', '1 CHIL @I3@')
    const to = new Tree(...person('I1', 'C //'), ...person('I2', 'A //'), '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@')
    expect(() => copy(from, to, [1, 2, 3], { 1: 2, 3: 1 })).toThrow('son propre ancêtre')
  })

  it('refuse de copier si tout le monde est déjà là', () => {
    expect(() => copy(new Tree(...family), new Tree(...family), [1, 2, 3], { 1: 1, 2: 2, 3: 3 })).toThrow('déjà')
  })
})

describe('sources déjà présentes', () => {
  const act = ['0 @S1@ SOUR', '1 TITL Registre fictif', '1 REPO @R1@', '0 @R1@ REPO', '1 NAME Archives fictives']
  const from = () => new Tree(...person('I1', 'Jean /Témoin/'), '1 SOUR @S1@', ...act, '1 CHAN', '2 DATE 1 JAN 2020')

  it('reprend une source et un dépôt identiques', () => {
    const to = new Tree(...person('I9', 'Autre //'), ...act)
    const { counts, idOf } = copy(from(), to, [1])
    expect(counts).toEqual({ people: 1, families: 0, sources: 0, media: 0, others: 0, reused: 2 })
    expect(to.lines(idOf.get(1)!)).toContain('1 SOUR @S1@')
  })
  it('reprend une source déjà copiée, même complétée depuis', () => {
    const to = new Tree(...person('I9', 'Autre //'), '0 @S7@ SOUR', '1 TITL Titre corrigé')
    expect(copy(from(), to, [1], {}, { known: { 2: 2 } }).counts).toMatchObject({ sources: 0, reused: 1 })
  })
  it('sinon la copie : même titre, autre contenu', () => {
    const to = new Tree(...person('I9', 'Autre //'), '0 @S1@ SOUR', '1 TITL Registre fictif', '1 PAGE 3')
    expect(copy(from(), to, [1]).counts).toMatchObject({ sources: 1, others: 1, reused: 0 })
  })
})

describe('ce que l’on demande', () => {
  it('lit une demande et refuse le reste', () => {
    expect(readCopyChoice({ kind: 'person', personId: 3, autre: 1 })).toEqual({ kind: 'person', personId: 3 })
    for (const value of [null, {}, { kind: 'all' }, { kind: 'person', personId: 'x' }]) expect(readCopyChoice(value)).toBeUndefined()
  })
  it('une fiche seule, ou une branche', () => {
    const people = [1, 2, 3].map((id) => ({ id, given: '', surname: '' }))
    const tree = indexTree({ people, families: [{ id: 9, partners: [1, 2], children: [3] }], places: [] } as unknown as CompactTree)
    const of = (kind: 'person' | 'ancestors' | 'descendants' | 'both', personId: number) => branchToCopy(tree, { kind, personId })?.toSorted()
    expect([of('person', 3), of('ancestors', 3), of('descendants', 1), of('person', 7)]).toEqual([[3], [1, 2, 3], [1, 2, 3], undefined])
  })
})
