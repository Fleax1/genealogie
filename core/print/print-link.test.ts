import { describe, expect, it } from 'vitest'
import { allTexts, cardsOf, checkDrawing, fakeRuler, textsOf } from '../../tests/support/drawing.ts'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import type { DrawingSetup } from './print-drawing.ts'
import { prepareLink } from './print-link.ts'
import { PRINT_CONTENTS, type LinkSubject, type PrintContent } from './print.ts'

const setup = (more: Partial<DrawingSetup> = {}): DrawingSetup => ({ paper: 'a4', theme: 'sober', textSize: 'normal', ruler: fakeRuler, tree: 'Arbre fictif', day: '1 mai 2026', ...more })
const treeOf = (...families: Omit<CompactFamily, 'id'>[]) => indexTree({
  importedAt: 1, places: ['Testigny, Seine-Maritime'], families: families.map((family, id) => ({ id, ...family })),
  people: Array.from({ length: 200 }, (_, id): CompactPerson => ({ id, given: `P${id}`, surname: 'Fictif', sex: id % 2 === 0 ? 'M' : 'F', birth: { date: '1 MAR 1800', place: 0 } })),
})
type Tree = ReturnType<typeof treeOf>
const print = (tree: Tree, personId: number, otherId: number, more: Partial<LinkSubject> = {}, layout: Partial<DrawingSetup> = {}, contents: readonly PrintContent[] = PRINT_CONTENTS) => {
  const document = prepareLink({ tree, rootId: 12, contents }, { kind: 'link', personId, otherId, ...more }, setup(layout))
  if (document.kind !== 'drawing') throw new Error('Mauvais document')
  return document
}
const cousins = treeOf({ partners: [2, 3], children: [10, 20], marriage: { date: '1825' } }, { partners: [10, 11], children: [12] }, { partners: [20, 21], children: [22] })
/** Deux lignées de `length` générations sous un même couple. */
const far = (length: number) => treeOf(
  { partners: [2, 3], children: [10, 11] },
  ...Array.from({ length: length - 1 }, (_, rank) => [{ partners: [10 + 2 * rank], children: [12 + 2 * rank] }, { partners: [11 + 2 * rank], children: [13 + 2 * rank] }]).flat(),
)

describe('PDF du lien de parenté', () => {
  it('donne la phrase, les degrés et le schéma, sur une page', () => {
    const { title, subtitle, drawing } = print(cousins, 12, 22)
    expect([title, subtitle]).toEqual(['P12 Fictif et P22 Fictif', 'Lien de parenté'])
    expect(drawing.pages).toHaveLength(1)
    checkDrawing(drawing)
    const text = allTexts(drawing).join(' ')
    for (const word of ['P12 Fictif est le cousin germain de P22 Fictif, par P2 Fictif et P3 Fictif.', '4e degré', '2e degré', 'Ancêtre commun', '× 1825', '° 1er mars 1800, Testigny', 'Sosa 1', 'Page 1 sur 1']) expect(text).toContain(word)
    expect(cardsOf(drawing.pages[0]!)).toHaveLength(6)
    expect(cardsOf(drawing.pages[0]!).filter(({ isCenter }) => isCenter)).toHaveLength(2)
    expect(drawing.pages[0]!.filter((mark) => mark.kind === 'line').length).toBeGreaterThanOrEqual(5)
    expect(allTexts(print(cousins, 12, 22, {}, {}, []).drawing).join(' ')).not.toMatch(/1800|1825|Testigny|Sosa/)
  })

  it('coupe deux longues lignées entre deux générations, avec des renvois', () => {
    const { drawing } = print(far(14), 36, 37)
    expect(drawing.pages.length).toBeGreaterThan(1)
    checkDrawing(drawing)
    const count = drawing.pages.length
    drawing.pages.forEach((marks, index) => {
      const texts = textsOf(marks)
      expect(texts.filter((text) => text === `Suite page ${index + 2}`)).toHaveLength(index < count - 1 ? 2 : 0)
      expect(texts.filter((text) => text === `Suite de la page ${index}`)).toHaveLength(index > 0 ? 2 : 0)
      for (const mark of marks) if (mark.kind === 'line') for (const [x, y] of mark.points) expect(x > 0 && y > 0 && x < drawing.width && y < drawing.height).toBe(true)
    })
    expect(drawing.pages.flatMap(cardsOf)).toHaveLength(30)
    expect(allTexts(drawing).join()).not.toContain('Sommaire')
    expect(print(far(14), 36, 37, {}, { paper: 'a0' }).drawing.pages).toHaveLength(1)
  })

  it('annonce les autres liens, en dessine un au choix, ou tous avec un sommaire', () => {
    // 30 et 31 sont cousins par leurs pères et par leurs mères.
    const double = treeOf({ partners: [2, 3], children: [10, 12] }, { partners: [4, 5], children: [11, 13] }, { partners: [10, 11], children: [30] }, { partners: [12, 13], children: [31] })
    const first = allTexts(print(double, 30, 31).drawing).join(' ')
    expect(first).toContain('2 liens')
    expect(first).toContain('par P4 Fictif et P5 Fictif')
    expect(allTexts(print(double, 30, 31, { link: 1 }).drawing).join(' ')).toContain('P30 Fictif est le cousin germain de P31 Fictif, par P4 Fictif et P5 Fictif.')
    const { drawing } = print(double, 30, 31, { link: 'all' })
    checkDrawing(drawing)
    expect(drawing.pages).toHaveLength(3)
    expect(textsOf(drawing.pages[0]!)).toContain('Sommaire')
    expect(textsOf(drawing.pages[2]!).join(' ')).toContain('Lien 2 sur 2')
    expect(() => print(double, 30, 31, { link: 7 })).toThrow('n’existe plus')
  })

  it('dessine un ascendant direct, une fratrie sans parents, une filiation incertaine et une alliance', () => {
    const direct = print(cousins, 12, 2).drawing
    checkDrawing(direct)
    expect(cardsOf(direct.pages[0]!)).toHaveLength(3)
    const siblings = print(treeOf({ partners: [], children: [1, 2] }), 1, 2).drawing
    checkDrawing(siblings)
    for (const mark of siblings.pages[0]!) if (mark.kind === 'line') for (const [, y] of mark.points) expect(y).toBeGreaterThan(0)
    const unsure = print(treeOf({ partners: [2], children: [4] }, { partners: [6], children: [4] }), 4, 2).drawing
    expect(unsure.pages[0]!.some((mark) => mark.kind === 'line' && mark.isDashed)).toBe(true)
    const alliance = treeOf({ partners: [2, 3], children: [10, 20] }, { partners: [10, 11], children: [12] }, { partners: [20, 21], children: [22] }, { partners: [22, 23], children: [], marriage: { date: '1850' } }, { partners: [40, 41], children: [23, 25] }, { partners: [25, 24], children: [26] })
    const drawn = print(alliance, 12, 26).drawing
    checkDrawing(drawn)
    const text = allTexts(drawn).join(' ')
    for (const word of ['Aucun lien de sang connu', 'liés par alliance', '× 1850']) expect(text).toContain(word)
  })

  it('refuse deux personnes sans lien, la même personne ou une personne absente', () => {
    expect(() => print(cousins, 12, 90)).toThrow('Aucun lien connu entre P12 Fictif et P90 Fictif')
    expect(() => print(cousins, 12, 12)).toThrow('deux personnes différentes')
    expect(() => print(cousins, 12, 999)).toThrow('plus dans l’arbre')
  })

  it('garde un texte lisible sur chaque papier et avec des noms longs', () => {
    const tree = treeOf({ partners: [2, 3], children: [10, 20] }, { partners: [10, 11], children: [12] }, { partners: [20, 21], children: [22] })
    for (const one of tree.people) Object.assign(one, { given: 'Marie Antoinette Joséphine Philomène', surname: 'de la Tour-Fictive-du-Bourg' })
    for (const paper of ['a4', 'a3', 'a1'] as const) for (const textSize of ['normal', 'large'] as const) for (const theme of ['sober', 'decorative'] as const) checkDrawing(print(tree, 12, 22, {}, { paper, textSize, theme }).drawing)
  })
})
