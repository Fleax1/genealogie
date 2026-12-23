import { describe, expect, it } from 'vitest'
import { family, file, person } from '../../tests/support/family.ts'
import { parse, toLines } from '../../tests/support/gedcom.ts'
import { familyLinks, indexRecords } from '../gedcom/family-links.ts'
import type { GedcomStructure } from '../gedcom/model.ts'
import { projectTree } from '../gedcom/project.ts'
import { mergeTree, type MergeSource, type PlacedRecord } from './merge-tree.ts'
import type { ImportAnswers, ImportChoices } from '../tree/trees.ts'

const read = (lines: string[]) => parse('7.0', ...lines).records.filter(({ tag }) => tag !== 'HEAD' && tag !== 'TRLR')

interface Setup extends Partial<Omit<MergeSource, 'records' | 'file'>> {
  answers?: ImportAnswers
  choices?: ImportChoices
}
/** Compare trois versions d'un arbre. Une fiche de l'arbre garde l'identifiant du fichier précédent. */
function merge(base: string[], mine: string[], next: string[], { answers, choices, ...more }: Setup = {}) {
  const [was, is] = [read(base), read(mine)]
  const xrefs = [...new Set([...was, ...is].map(({ xref }) => xref))]
  const records = xrefs.map((xref, rank): PlacedRecord => ({
    id: rank + 1, base: was.find((one) => one.xref === xref) ?? null, mine: is.find((one) => one.xref === xref) ?? null,
  }))
  const idOf = (xref: string) => xrefs.indexOf(`@${xref}@`) + 1
  const merged = mergeTree({
    records, file: projectTree({ records: read(next) }), rootId: null, marked: new Set(), sought: new Set(), pictured: new Set(), photos: new Set(), isLiving: () => false, ...more,
  }, answers, choices)
  const structures = merged.records.map(({ structure }) => structure)
  return { ...merged, idOf, lines: toLines(structures), items: merged.items, keys: merged.items.map(({ key }) => key), structures }
}
const linesOf = (structures: GedcomStructure[], xref: string) => toLines(structures.filter((one) => one.xref === `@${xref}@`))
const sorted = (lines: string[]) => [...lines].sort()
/** Tout lien se lit des deux côtés, et vise une fiche présente. */
function expectWhole(structures: GedcomStructure[]) {
  const known = new Set(structures.map(({ xref }) => xref))
  expect(known.size).toBe(structures.length)
  const visit = (one: GedcomStructure): void => {
    if (one.pointer !== undefined && one.pointer !== '@VOID@') expect(known, `${one.tag} ${one.pointer}`).toContain(one.pointer)
    one.children.forEach(visit)
  }
  structures.forEach(visit)
}
const replace = (lines: string[], from: string, ...to: string[]) => lines.flatMap((line) => (line === from ? to : [line]))
const without = (lines: string[], ...gone: string[]) => lines.filter((line) => !gone.includes(line))
/** Retire une fiche et les liens qui la visent. */
const drop = (lines: string[], id: string) => {
  let isIn = false
  return lines.filter((line) => {
    if (line.startsWith('0 ')) isIn = line.startsWith(`0 @${id}@`)
    return !isIn && !line.endsWith(` @${id}@`)
  })
}

describe('sans changement', () => {
  it('le même fichier garde toutes les saisies, sans rien demander', () => {
    const mine = [...replace(family, '2 DATE 1770', '2 DATE 3 MAR 1770'), '1 MARR', '2 DATE 1800']
    const { lines, items, counts, edited, records } = merge(family, mine, family)
    expect(lines).toEqual(toLines(read(mine)))
    expect(items).toEqual([])
    expect(counts).toEqual({ kept: 3, added: 0, removed: 0 })
    expect(edited.size).toBe(2)
    // Ce que le fichier disait est retenu pour la fois suivante.
    expect(records.filter(({ base }) => base !== undefined).map(({ structure }) => structure.xref)).toEqual(['@I1@', '@F1@'])
  })
  it('un fichier renuméroté ne se voit pas', () => {
    const renamed = family.map((line) => line.replace(/@I(\d)@/, '@P$1@').replace('@F1@', '@U1@'))
    const mine = replace(family, '2 DATE 1770', '2 DATE 1771')
    const { lines, items, records } = merge(family, mine, renamed)
    expect(items).toEqual([])
    expect(lines).toEqual(replace(renamed, '2 DATE 1770', '2 DATE 1771'))
    expect(records.map(({ id }) => id)).toEqual([1, 2, 3, 4])
  })
})

describe('personnes', () => {
  const rose = person('I4', 'Rose /Modèle/', '1780')
  it('une personne modifiée dans le fichier se montre, et se refuse', () => {
    const next = replace(family, '2 DATE 1770', '2 DATE 3 MAR 1770')
    const { items, structures, idOf } = merge(family, family, next)
    expect(items).toMatchObject([{ key: `~${idOf('I1')}`, kind: 'changed', about: 'person', title: 'Pierre Témoin', default: 'file', choice: 'file', lines: [{ before: '1770', after: '3 mars 1770' }] }])
    expect(linesOf(structures, 'I1')).toContain('2 DATE 3 MAR 1770')
    expect(merge(family, family, next, { choices: { [`~${idOf('I1')}`]: 'mine' } }).lines).toEqual(family)
    expect(merge(family, family, next, { choices: { changed: 'mine' } }).lines).toEqual(family)
  })
  it('un conflit garde l’appli tant que rien n’est choisi', () => {
    const [mine, next] = ['2 DATE 1771', '2 DATE 1772'].map((date) => replace(family, '2 DATE 1770', date)) as [string[], string[]]
    const { items, lines } = merge(family, mine, next)
    expect(items).toMatchObject([{ kind: 'conflict', key: '!1.0', default: 'mine', lines: [{ before: '1771', after: '1772' }] }])
    expect(lines).toEqual(mine)
    expect(merge(family, mine, next, { choices: { conflict: 'file' } }).lines).toEqual(next)
    expect(merge(family, mine, next, { choices: { conflict: 'file', '!1.0': 'mine' } }).lines).toEqual(mine)
  })
  it('une personne nouvelle arrive avec sa famille, ou pas du tout', () => {
    const next = [...family, '1 CHIL @I4@', ...rose]
    const { items, lines, counts, structures } = merge(family, family, next)
    expect(items).toMatchObject([{ kind: 'added', about: 'person', title: 'Rose Modèle', relation: 'Enfant de Pierre Témoin et Anne Fictif' }])
    expect(lines).toEqual(next)
    expect(counts).toEqual({ kept: 3, added: 1, removed: 0 })
    expectWhole(structures)
    const refused = merge(family, family, next, { choices: { [items[0]!.key]: 'mine' } })
    expect(refused.lines).toEqual(family)
    // Retenue : le même fichier ne la proposera pas de nouveau.
    expect(refused.leftOut.map(({ structure }) => structure.xref)).toEqual(['@I4@'])
  })
  it('une personne ajoutée dans l’appli reste, même absente du fichier', () => {
    const mine = [...family, '1 CHIL @N1@', ...person('N1', 'Rose /Témoin/', '1805')]
    const { items, lines, structures, edited } = merge(family, mine, family)
    expect(items).toEqual([])
    expect(sorted(lines)).toEqual(sorted(mine))
    expect(edited.size).toBe(2)
    expectWhole(structures)
  })
  it('ajoutée des deux côtés, elle se rattache après une réponse', () => {
    const own = [...family, '1 CHIL @N1@', ...person('N1', 'Rose /Témoin/', '1805')]
    const next = [...family, '1 CHIL @I4@', ...person('I4', 'Rose /Témoin/', '5 MAY 1805')]
    const first = merge(family, own, next)
    if (first.questions.length > 0) {
      const [question] = first.questions
      const settled = merge(family, own, next, { answers: { [question!.personId]: question!.candidates[0]! } })
      expect(settled.isPending).toBe(false)
      expect(settled.structures.filter(({ tag }) => tag === 'INDI')).toHaveLength(4)
      expectWhole(settled.structures)
    } else {
      expect(first.structures.filter(({ tag }) => tag === 'INDI')).toHaveLength(4)
    }
  })
  it('un identifiant déjà pris par le fichier change de nom dans l’arbre', () => {
    const mine = [...family, '1 CHIL @I4@', ...person('I4', 'Zoé /Témoin/', '1806')]
    const next = [...family, ...person('I4', 'Marc /Voisin/', '1760')]
    const { structures, idOf } = merge(family, mine, next)
    expect(structures.filter(({ tag }) => tag === 'INDI')).toHaveLength(5)
    expect(linesOf(structures, 'F1')).toContain(`1 CHIL @NI${idOf('I4')}@`)
    expect(linesOf(structures, 'I4')).toContain('1 NAME Marc /Voisin/')
    expectWhole(structures)
  })
})

describe('disparitions', () => {
  const next = drop(family, 'I3')
  it('suit le fichier pour une fiche intacte, garde une fiche modifiée ou qui a des photos', () => {
    const plain = merge(family, family, next)
    expect(plain.items).toMatchObject([{ kind: 'removed', title: 'Jean Témoin', default: 'file' }])
    expect(plain.lines).toEqual(next)
    expect(plain.counts.removed).toBe(1)
    const mine = replace(family, '2 DATE 12 MAR 1802', '2 DATE 13 MAR 1802')
    const edited = merge(family, mine, next)
    expect(edited.items).toMatchObject([{ kind: 'removed', default: 'mine', isEdited: true }])
    expect(sorted(edited.lines)).toEqual(sorted(mine))
    expectWhole(edited.structures)
    expect(merge(family, family, next, { pictured: new Set([3]) }).items).toMatchObject([{ default: 'mine', hasPhotos: true }])
    expect(merge(family, family, next, { rootId: 3 }).items).toMatchObject([{ default: 'file', isRoot: true }])
  })
  it('garder la personne garde sa place dans la famille', () => {
    const { lines, structures } = merge(family, family, next, { choices: { removed: 'mine' } })
    expect(sorted(lines)).toEqual(sorted(family))
    expectWhole(structures)
  })
  it('garder quelqu’un dont toute la famille a disparu garde l’union', () => {
    const { structures } = merge(family, family, person('I1', 'Pierre /Témoin/', '1770'), { choices: { removed: 'mine' } })
    expect(sorted(toLines(structures))).toEqual(sorted(family))
  })
  it('un témoin supprimé reste cité par son nom, sauf s’il est vivant', () => {
    const witness = [...family, '1 MARR', '2 ASSO @I4@', '3 ROLE WITN', ...person('I4', 'Rose /Modèle/', '1780')]
    // Le lien est noté dans une saisie de l'appli : le fichier ne l'a pas.
    const base = without(witness, '1 MARR', '2 ASSO @I4@', '3 ROLE WITN')
    const run = (isLiving: boolean) => merge(base, witness, family, { isLiving: () => isLiving })
    const { structures, lines } = run(false)
    expectWhole(structures)
    expect(lines).toContain('3 PHRASE Rose Modèle')
    expect(run(true).lines.join()).not.toContain('Rose')
  })
})

describe('suppressions dans l’appli', () => {
  const mine = drop(family, 'I3')
  it('une personne supprimée ne revient pas avec le même fichier', () => {
    const { items, lines, leftOut } = merge(family, mine, family)
    expect(items).toEqual([])
    expect(lines).toEqual(mine)
    expect(leftOut).toMatchObject([{ id: 3 }])
  })
  it('modifiée depuis dans le fichier, la question se pose', () => {
    const next = replace(family, '2 DATE 12 MAR 1802', '2 DATE 14 MAR 1802')
    const { items, lines } = merge(family, mine, next)
    expect(items).toMatchObject([{ kind: 'conflict', isDeletedHere: true, default: 'mine', title: 'Jean Témoin' }])
    expect(lines).toEqual(mine)
    const back = merge(family, mine, next, { choices: { conflict: 'file' } })
    expect(sorted(back.lines)).toEqual(sorted(next))
    expectWhole(back.structures)
  })
  it('un lien retiré ne revient pas', () => {
    const apart = without(family, '1 CHIL @I3@')
    expect(merge(family, apart, family)).toMatchObject({ items: [], lines: apart })
  })
})

describe('familles', () => {
  it('réunit un enfant ajouté de chaque côté', () => {
    const mine = [...family, '1 CHIL @N1@', ...person('N1', 'Zoé /Témoin/', '1805')]
    const next = [...family, '1 CHIL @I4@', ...person('I4', 'Luc /Témoin/', '1809')]
    const { structures } = merge(family, mine, next)
    expect(linesOf(structures, 'F1').filter((line) => line.startsWith('1 CHIL'))).toHaveLength(3)
    expectWhole(structures)
  })
  it('deux pères différents : la question se pose', () => {
    const base = without(family, '1 HUSB @I1@')
    const other = person('I4', 'Marc /Témoin/', '1765')
    const [mine, next] = [[...base, '1 HUSB @I1@', ...other], [...base, '1 HUSB @I4@', ...other]]
    const { items, structures } = merge([...base, ...other], mine, next)
    expect(items.filter(({ kind }) => kind === 'conflict')).toMatchObject([{ about: 'union', lines: [{ label: 'Conjoint', before: 'Pierre Témoin', after: 'Marc Témoin' }] }])
    expect(linesOf(structures, 'F1').filter((line) => line.startsWith('1 HUSB'))).toEqual(['1 HUSB @I1@'])
    const taken = merge([...base, ...other], mine, next, { choices: { conflict: 'file' } })
    expect(linesOf(taken.structures, 'F1').filter((line) => line.startsWith('1 HUSB'))).toEqual(['1 HUSB @I4@'])
  })
  it('des parents ajoutés chacun de leur côté : un seul couple reste', () => {
    const base = [...person('I3', 'Jean /Témoin/', '1802'), ...person('I1', 'Pierre /Témoin/', '1770'), ...person('I4', 'Marc /Voisin/', '1765')]
    const mine = [...base, '0 @N1@ FAM', '1 HUSB @I1@', '1 CHIL @I3@']
    const next = [...base, '0 @F1@ FAM', '1 HUSB @I4@', '1 CHIL @I3@']
    const parentsOf = (structures: GedcomStructure[]) => familyLinks(indexRecords(structures).byId).filter(({ role }) => role === 'child').map(({ family: xref }) => xref)
    const { items, structures } = merge(base, mine, next)
    expect(items.some(({ kind, lines }) => kind === 'conflict' && lines[0]?.label === 'Parents')).toBe(true)
    expect(parentsOf(structures)).toEqual(['@N1@'])
    expect(parentsOf(merge(base, mine, next, { choices: { conflict: 'file' } }).structures)).toEqual(['@F1@'])
  })
  it('un lien noté d’un seul côté dans le fichier ne se perd pas', () => {
    const half = [...person('I1', 'Pierre /Témoin/', '1770'), '1 FAMS @F1@', ...person('I3', 'Jean /Témoin/', '1802'), '1 FAMC @F1@', '0 @F1@ FAM', '1 MARR']
    const { lines, structures } = merge(half, replace(half, '2 DATE 1770', '2 DATE 1771'), replace(half, '2 DATE 1802', '2 DATE 1803'))
    expect(lines).toContain('2 DATE 1771')
    expect(lines).toContain('2 DATE 1803')
    expect(familyLinks(indexRecords(structures).byId)).toHaveLength(2)
  })
})

describe('actes, images et photos', () => {
  const base = [...person('I1', 'Jean /Témoin/', '1802'), '2 SOUR @S1@', '0 @S1@ SOUR', '1 TITL Naissance de Jean']
  it('un acte saisi dans l’appli reste attaché', () => {
    const mine = [...replace(base, '2 SOUR @S1@', '2 SOUR @S1@', '2 SOUR @NS1@', '3 QUAY 3'), '0 @NS1@ SOUR', '1 TITL Baptême de Jean', '1 OBJE @NO1@', '0 @NO1@ OBJE', '1 FILE photos/a.jpg', '2 FORM image/jpeg']
    const { lines, structures, items } = merge(base, mine, base)
    expect(sorted(lines)).toEqual(sorted(mine))
    expect(items).toEqual([])
    expectWhole(structures)
  })
  it('une citation ne glisse pas vers un autre acte quand les identifiants sont décalés', () => {
    const mine = replace(base, '2 SOUR @S1@', '2 PLAC Testigny', '2 SOUR @S1@')
    const next = [...person('I1', 'Jean /Témoin/', '1802'), '2 SOUR @S2@', '1 SOUR @S1@', '0 @S1@ SOUR', '1 TITL Recensement', '0 @S2@ SOUR', '1 TITL Naissance de Jean']
    const { structures } = merge(base, mine, next)
    expect(linesOf(structures, 'I1')).toEqual(['0 @I1@ INDI', '1 NAME Jean /Témoin/', '1 BIRT', '2 DATE 1802', '2 PLAC Testigny', '2 SOUR @S2@', '1 SOUR @S1@'])
    expect(linesOf(structures, 'S2')).toContain('1 TITL Naissance de Jean')
  })
  it('un acte retiré du fichier part, sauf s’il est encore cité ici', () => {
    const next = person('I1', 'Jean /Témoin/', '1802')
    expect(merge(base, base, next).lines).toEqual(next)
    const kept = merge(base, base, next, { choices: { changed: 'mine' } })
    expect(sorted(kept.lines)).toEqual(sorted(base))
  })
  it('une photo ajoutée suit la personne', () => {
    const mine = [...replace(base, '1 NAME Jean /Témoin/', '1 NAME Jean /Témoin/', '1 OBJE @P1@'), '0 @P1@ OBJE', '1 FILE photos/b.jpg', '2 FORM image/jpeg']
    const photo = { photos: new Set([3]), pictured: new Set([1]) }
    const kept = merge(base, mine, base, photo)
    expect(sorted(kept.lines)).toEqual(sorted(mine))
    // Une photo n'est pas une modification de la fiche.
    expect(kept.edited.size).toBe(0)
    expect(merge(base, mine, ['0 @S1@ SOUR', '1 TITL Naissance de Jean'], { ...photo, choices: { removed: 'file' } }).lines).not.toContain('0 @P1@ OBJE')
  })
  it('un acte corrigé dans le fichier se montre', () => {
    const { items } = merge(base, base, replace(base, '1 TITL Naissance de Jean', '1 TITL Naissance de Jean', '1 AUTH Mairie'))
    expect(items).toMatchObject([{ about: 'act', kind: 'changed', title: 'Naissance de Jean' }])
  })
})

it('deux passages de suite ne changent plus rien', () => {
  const mine = [...replace(family, '2 DATE 1770', '2 DATE 1771'), '1 CHIL @N1@', ...person('N1', 'Zoé /Témoin/', '1805')]
  const next = [...replace(family, '2 DATE 1770', '2 DATE 1772'), '1 CHIL @I4@', ...person('I4', 'Luc /Témoin/', '1809')]
  const first = merge(family, mine, next)
  const source = { file: projectTree({ records: read(next) }), rootId: null, marked: new Set<number>(), sought: new Set<number>(), pictured: new Set<number>(), photos: new Set<number>(), isLiving: () => false }
  const records = first.records.map(({ structure, base }, rank): PlacedRecord => ({ id: rank + 1, mine: structure, base: base === undefined ? structure : base }))
  const second = mergeTree({ ...source, records })
  expect(second.items).toEqual([])
  expect(toLines(second.records.map(({ structure }) => structure))).toEqual(first.lines)
  expect(file(...first.lines)).toContain('Zoé')
})
