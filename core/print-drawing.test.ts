import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson, type TreeIndex } from './compact.ts'
import { PAGE, wrap, writeLines, type DrawingSetup, type Run } from './print-drawing.ts'
import { prepareDrawing } from './print-lineage.ts'
import { MIN_POINTS, PRINT_CONTENTS, type DrawnSubject, type Paper, type PrintContent, type PrintedDrawing, type PrintMark } from './print.ts'

/** Police fictive : chaque signe occupe la moitié de sa hauteur. */
const ruler = (text: string) => [...text].length * 0.5
const setup = (more: Partial<DrawingSetup> = {}): DrawingSetup => ({ paper: 'a4', theme: 'sober', textSize: 'normal', ruler, tree: 'Arbre fictif', day: '1 mai 2026', ...more })
const person = (id: number, more: Partial<CompactPerson> = {}): CompactPerson =>
  ({ id, given: `P${id}`, surname: 'Fictif', sex: id % 2 === 0 ? 'M' : 'F', life: '1800 – 1870', birth: { date: '1 MAR 1800', place: 0 }, death: { date: '1870' }, ...more })
const treeOf = (people: CompactPerson[], families: CompactFamily[]) => indexTree({ importedAt: 1, people, families, places: ['Testigny, Seine-Maritime, France'] })
/** Ascendance complète : le père de n est 2n, sa mère 2n + 1. */
const complete = (generations: number, more?: (id: number) => Partial<CompactPerson>) => {
  const count = 2 ** generations - 1
  return treeOf(
    Array.from({ length: count }, (_, index) => person(index + 1, more?.(index + 1))),
    Array.from({ length: (count - 1) / 2 }, (_, index) => ({ id: 10_000 + index, partners: [2 * index + 2, 2 * index + 3], children: [index + 1], marriage: { date: '1825' } })),
  )
}
/** Mêmes numéros, pour les seuls ancêtres donnés. */
const ancestorsOf = (known: readonly number[]) => treeOf(known.map((id) => person(id)), known.flatMap((id) => {
  const partners = [2 * id, 2 * id + 1].filter((one) => known.includes(one))
  return partners.length > 0 ? [{ id: 10_000 + id, partners, children: [id] }] : []
}))
const draw = (tree: TreeIndex, subject: DrawnSubject, more: Partial<DrawingSetup> = {}, contents: readonly PrintContent[] = PRINT_CONTENTS, max?: number) => {
  const document = prepareDrawing({ tree, rootId: 1, contents }, subject, setup(more), max)
  if (document.kind !== 'drawing') throw new Error('Mauvais document')
  return document
}
const textsOf = (marks: readonly PrintMark[]) => marks.flatMap((mark) => (mark.kind === 'text' ? [mark.text.replaceAll('\u00A0', ' ')] : []))
const allTexts = ({ pages }: PrintedDrawing) => pages.flatMap(textsOf)
const cardsOf = (marks: readonly PrintMark[]) => marks.flatMap((mark) => (mark.kind === 'card' ? [mark] : []))

/** Un document imprimable : lisible, dans la page, et dont chaque renvoi mène quelque part. */
function check({ pages, width, height }: PrintedDrawing) {
  for (const [index, marks] of pages.entries()) {
    const words = marks.filter((mark) => mark.kind === 'text')
    for (const { x, y, text, size, angle = 0, page } of words) {
      expect(size).toBeGreaterThanOrEqual(MIN_POINTS)
      expect(text).not.toContain('000')
      const length = ruler(text) * size * 25.4 / 72
      const [endX, endY] = [x + length * Math.cos((angle * Math.PI) / 180), y + length * Math.sin((angle * Math.PI) / 180)]
      for (const value of [x, endX]) expect(value > 0 && value < width).toBe(true)
      for (const value of [y, endY]) expect(value > 0 && value < height).toBe(true)
      if (page !== undefined) {
        expect(page).toBeLessThanOrEqual(pages.length)
        expect(page).not.toBe(index + 1)
      }
    }
    const cards = cardsOf(marks)
    for (const [rank, a] of cards.entries()) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= width && a.y + a.height <= height).toBe(true)
      for (const b of cards.slice(rank + 1)) {
        const isApart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
        expect(isApart).toBe(true)
      }
    }
  }
}

describe('retour à la ligne', () => {
  const run = (text: string, more: Partial<Run> = {}): Run => ({ text, role: 'body', size: 10, ...more })
  const lines = (runs: Run[], room: number) => wrap([runs], room, ruler).lines.map((line) => line.runs.map(({ text }) => text).join('|'))
  it('passe à la ligne entre les mots, sans en perdre', () => {
    expect(lines([run('Jean Baptiste Marie Témoin')], 30)).toEqual(['Jean Baptiste', 'Marie Témoin'])
    expect(lines([run('12', { role: 'accent' }), run('Jean Témoin')], 60)).toEqual(['12|Jean Témoin'])
  })
  it('ne coupe un mot que s’il est plus large que la place, d’abord après un trait d’union', () => {
    const cut = wrap([[run('Marie-Philomène-Bernadette')]], 30, ruler)
    expect(cut.isForced).toBe(true)
    expect(cut.lines.map(({ runs }) => runs[0]!.text)).toEqual(['Marie-Philomène-', 'Bernadette'])
    expect(lines([run('a'.repeat(40))], 30).join('')).toBe('a'.repeat(40))
  })
  it('écrit le numéro de page d’un renvoi, ou des mots s’il est sur la même page', () => {
    const { lines: [line] } = wrap([[run(`Voir le numéro 8 (${PAGE})`, { to: 'a' })]], 200, ruler)
    const text = (page?: number) => textsOf(writeLines([line!], 0, 0, () => page))
    expect(text(12)).toEqual(['Voir le numéro 8 (page 12)'])
    expect(text()).toEqual(['Voir le numéro 8'])
  })
})

describe('arbre d’ascendance', () => {
  it('tient sur une page quand il est petit, et grandit pour la remplir', () => {
    const { title, subtitle, drawing } = draw(complete(3), { kind: 'ascent', personId: 1 })
    expect([title, subtitle]).toEqual(['Ascendance de P1 Fictif', '7 personnes, 3 générations'])
    expect(drawing.pages[0]!.filter(({ kind }) => kind === 'swatch')).toHaveLength(4)
    expect(drawing.pages).toHaveLength(1)
    expect(drawing.points.body).toBeGreaterThan(10)
    check(drawing)
    const texts = allTexts(drawing)
    for (const word of ['Personne de départ', 'Grands-parents', 'P7 Fictif', '° 1er mars 1800, Testigny', '× 1825', 'Père du père', 'Page 1 sur 1']) expect(texts.join(' ')).toContain(word)
    expect(texts.join()).not.toMatch(/Suite|Seine-Maritime|Sommaire/)
  })

  it('se découpe en pages sans perdre personne, avec un sommaire et des renvois justes', () => {
    const { drawing } = draw(complete(8), { kind: 'ascent', personId: 1 })
    check(drawing)
    expect(textsOf(drawing.pages[0]!)).toContain('Sommaire')
    const names = new Set(allTexts(drawing).filter((text) => /^P\d+ Fictif$/.test(text)))
    expect(names.size).toBe(255)
    // Chaque « Suite page N » mène à une page où la personne est reprise.
    let count = 0
    for (const [index, marks] of drawing.pages.entries()) {
      for (const mark of marks) {
        if (mark.kind !== 'text' || !mark.text.startsWith('Suite\u00A0page')) continue
        count++
        const card = cardsOf(marks).find(({ x, y, width, height }) => mark.x > x && mark.x < x + width && mark.y > y && mark.y < y + height)!
        const name = marks.find((one) => one.kind === 'text' && /^P\d+ Fictif$/.test(one.text) && one.x > card.x && one.x < card.x + card.width && one.y > card.y && one.y < card.y + card.height) as { text: string }
        const target = drawing.pages[mark.page! - 1]!
        expect(textsOf(target)).toContain(name.text)
        expect(textsOf(target).join('\n')).toContain(`Suite de la page ${index + 1}`)
      }
    }
    expect(count).toBeGreaterThan(5)
  })

  it('tient sur une seule affiche là où il faut plusieurs pages à la maison', () => {
    const pages = (paper: Paper) => draw(complete(6), { kind: 'ascent', personId: 1 }, { paper }).drawing
    expect(pages('a4').pages.length).toBeGreaterThan(3)
    const poster = pages('a0')
    expect(poster.pages).toHaveLength(1)
    expect([poster.width, poster.height].toSorted((a, b) => a - b)).toEqual([841, 1189])
    check(poster)
  })

  it('ne répète pas un ancêtre présent deux fois', () => {
    const tree = treeOf([1, 2, 3, 4, 5, 6, 7, 8].map((id) => person(id)), [
      { id: 20, partners: [2, 3], children: [1] }, { id: 21, partners: [4, 5], children: [2, 3] }, { id: 22, partners: [6, 7], children: [4] },
    ])
    const texts = allTexts(draw(tree, { kind: 'ascent', personId: 1 }).drawing)
    expect(texts.filter((text) => text === 'P4 Fictif')).toHaveLength(2)
    expect(texts.filter((text) => text === 'P6 Fictif')).toHaveLength(1)
    expect(texts).toContain('Voir le numéro 4')
  })

  it('suit le côté, les générations et le contenu demandés', () => {
    const texts = (subject: object, contents?: readonly PrintContent[], theme: DrawingSetup['theme'] = 'sober') =>
      allTexts(draw(complete(4), { kind: 'ascent', personId: 1, ...subject }, { theme }, contents).drawing).join('\n')
    expect(texts({ side: 'maternal' })).toMatch(/P3 Fictif/)
    expect(texts({ side: 'maternal' })).not.toMatch(/P2 Fictif/)
    expect(texts({ to: 2 })).not.toMatch(/P4 Fictif|Suite/)
    expect(texts({}, [])).not.toMatch(/18\d\d|Testigny|Père du père/)
    expect(texts({}, PRINT_CONTENTS, 'ink')).not.toContain('Père du père')
    const branches = draw(complete(3), { kind: 'ascent', personId: 1 }, {}, []).drawing.pages.flat().filter((mark) => 'branch' in mark && mark.branch)
    expect(branches).toEqual([])
  })

  it('ajoute les frères et sœurs, sans répéter le nom de famille ni montrer une personne masquée', () => {
    const tree = treeOf([person(1), person(2), person(3), person(4, { given: 'Rose' }), person(5, { given: 'Luce', surname: 'Autre' }), person(6, { given: 'Secret', isHidden: true })], [
      { id: 20, partners: [2, 3], children: [1, 4, 6] }, { id: 21, partners: [3], children: [5] },
    ])
    const texts = (contents?: readonly PrintContent[]) => allTexts(draw(tree, { kind: 'ascent', personId: 1 }, { paper: 'a2' }, contents).drawing).join(' ')
    expect(texts()).toMatch(/Frères et sœurs : Rose \(1800 – 1870\)/)
    expect(texts()).toMatch(/demi-sœurs : Luce Autre/)
    expect(texts()).not.toContain('Secret')
    expect(texts(PRINT_CONTENTS.filter((one) => one !== 'siblings'))).not.toMatch(/Rose|Luce/)
  })

  it('élargit les cases plutôt que de couper un nom', () => {
    const surname = 'Fictifandrianampoinimerina'
    const { drawing } = draw(complete(3, (id) => (id === 5 ? { surname } : {})), { kind: 'ascent', personId: 1 }, { paper: 'a2' })
    check(drawing)
    expect(allTexts(drawing).join(' ')).toContain(surname)
  })

  it('glisse une petite branche à côté d’une grande', () => {
    // Le père n'a pas de parents connus. Ceux de la mère sont connus sur trois générations.
    const known = [1, 2, 3, 6, 7, 12, 13, 14, 15, ...Array.from({ length: 8 }, (_, index) => 24 + index)]
    const { drawing } = draw(ancestorsOf(known), { kind: 'ascent', personId: 1 }, { paper: 'a2' })
    check(drawing)
    expect(drawing.pages).toHaveLength(1)
    const cards = cardsOf(drawing.pages[0]!)
    expect(cards).toHaveLength(known.length)
    const columns = [...new Set(cards.map(({ x }) => x))].toSorted((x, y) => x - y)
    const [father] = cards.filter(({ x }) => x === columns[1]).toSorted((one, other) => one.y - other.y)
    // Le haut de la dernière colonne dépasse la case du père : aucune rangée ne lui est réservée.
    expect(Math.min(...cards.filter(({ x }) => x === columns.at(-1)).map(({ y }) => y))).toBeLessThan(father!.y)
  })

  it('garde un nom très long en entier, et refuse ce qui ne tiendra jamais', () => {
    const long = 'Marie Antoinette Joséphine Philomène Bernadette Catherine Marguerite de la Tour Fictive'
    const { drawing } = draw(complete(3, (id) => (id === 5 ? { given: long } : {})), { kind: 'ascent', personId: 1 })
    check(drawing)
    expect(allTexts(drawing).join(' ')).toContain(long.split(' ').slice(0, 2).join(' '))
    for (const word of long.split(' ')) expect(allTexts(drawing).join(' ')).toContain(word)
    expect(() => draw(complete(2, () => ({ job: 'laboureur et '.repeat(900) })), { kind: 'ascent', personId: 1 })).toThrow('Une case ne tient pas')
    expect(() => draw(complete(4), { kind: 'ascent', personId: 1 }, {}, PRINT_CONTENTS, 10)).toThrow('15 cases')
    expect(() => draw(complete(2), { kind: 'ascent', personId: 99 })).toThrow('plus dans l’arbre')
  })
})

describe('arbre de descendance', () => {
  it('donne les conjoints, les unions et les numéros d’Aboville', () => {
    const tree = treeOf([1, 2, 3, 4, 5].map((id) => person(id)), [
      { id: 20, partners: [2, 3], children: [4], marriage: { date: '1825', place: 0 } }, { id: 21, partners: [2, 5], children: [1] },
    ])
    const { title, drawing } = draw(tree, { kind: 'descent', personId: 2 })
    expect(title).toBe('Descendance de P2 Fictif')
    const texts = allTexts(drawing)
    for (const word of ['1.1', '1.2', '1. avec', '2. × 1825, Testigny,', 'P3 Fictif', 'P5 Fictif', 'Union 1', 'Union 2', 'Enfants']) expect(texts.join(' ')).toContain(word)
    check(drawing)
  })

  it('partage entre plusieurs pages une fratrie plus haute que la feuille', () => {
    const children = Array.from({ length: 60 }, (_, index) => index + 3)
    const tree = treeOf([1, 2, ...children].map((id) => person(id)), [{ id: 900, partners: [2], children }])
    const { drawing } = draw(tree, { kind: 'descent', personId: 2 })
    check(drawing)
    const texts = allTexts(drawing)
    for (const id of children) expect(texts).toContain(`P${id} Fictif`)
    expect(texts.join('\n')).toMatch(/Autres enfants (page \d|plus loin)/)
  })

  it('peut ne garder que la lignée de l’individu racine', () => {
    const tree = treeOf([1, 2, 3, 4, 5, 6].map((id) => person(id)), [{ id: 20, partners: [4, 5], children: [2, 6] }, { id: 21, partners: [2, 3], children: [1] }])
    const texts = allTexts(draw(tree, { kind: 'descent', personId: 4, isDirect: true }).drawing)
    expect(texts).toContain('P1 Fictif')
    expect(texts).not.toContain('P6 Fictif')
    expect(allTexts(draw(tree, { kind: 'descent', personId: 4 }).drawing)).toContain('P6 Fictif')
  })
})

describe('roue imprimée', () => {
  it('dessine un secteur par ancêtre, sans texte qui déborde', () => {
    for (const theme of ['sober', 'decorative', 'ink'] as const) {
      const { drawing } = draw(complete(4), { kind: 'wheel', personId: 1 }, { theme })
      check(drawing)
      expect(drawing.pages).toHaveLength(1)
      expect(drawing.pages[0]!.filter(({ kind }) => kind === 'shape')).toHaveLength(15)
    }
  })
  it('garde chaque texte dans son secteur', () => {
    const { drawing } = draw(complete(6), { kind: 'wheel', personId: 1 }, { paper: 'a1' })
    const marks = drawing.pages[0]!
    const shapes = marks.flatMap((mark) => (mark.kind === 'shape' ? [mark] : []))
    const points = shapes[0]!.steps.map((step) => step.slice(-2))
    const [cx, cy] = [0, 1].map((axis) => (Math.min(...points.map((one) => one[axis]!)) + Math.max(...points.map((one) => one[axis]!))) / 2) as [number, number]
    const polar = (x: number, y: number) => ({ radius: Math.hypot(x - cx, y - cy), angle: (Math.atan2(x - cx, cy - y) * 180) / Math.PI })
    for (const mark of marks) {
      const sosa = mark.kind === 'text' ? /^P(\d+) Fictif/.exec(mark.text)?.[1] : undefined
      if (mark.kind !== 'text' || !sosa || Number(sosa) < 2) continue
      const generation = Number(sosa).toString(2).length
      const step = 360 / 2 ** (generation - 1)
      const start = -180 + (Number(sosa) - 2 ** (generation - 1)) * step
      const length = ruler(mark.text) * mark.size * 25.4 / 72
      const turn = ((mark.angle ?? 0) * Math.PI) / 180
      for (const part of [0, 0.5, 1]) {
        const { angle } = polar(mark.x + part * length * Math.cos(turn), mark.y + part * length * Math.sin(turn))
        expect(angle).toBeGreaterThan(start - 0.01)
        expect(angle).toBeLessThan(start + step + 0.01)
      }
      expect(Math.abs(mark.angle ?? 0)).toBeLessThanOrEqual(90)
    }
  })
  it('donne la place des ancêtres inconnus aux branches connues, sur une seule roue', () => {
    // Le père n'a pas de parents connus. Une seule lignée monte jusqu'à la huitième génération.
    const known = [1, 2, 3, 6, 7, 14, 15, 28, 29, 56, 57, 112, 113, 224, 225]
    const tree = ancestorsOf(known)
    for (const paper of ['a2', 'a0'] as const) {
      const { drawing } = draw(tree, { kind: 'wheel', personId: 1 }, { paper })
      check(drawing)
      expect(drawing.pages).toHaveLength(1)
      expect(drawing.pages[0]!.filter(({ kind }) => kind === 'shape')).toHaveLength(known.length)
      expect(allTexts(drawing).join()).not.toContain('Suite')
      // La roue grandit jusqu'au plus grand texte permis, ou presque.
      expect(drawing.points.body).toBeGreaterThan(20)
    }
  })
  it('continue sur d’autres roues, avec les numéros de tout l’arbre', () => {
    const { drawing } = draw(complete(8), { kind: 'wheel', personId: 1 })
    check(drawing)
    expect(drawing.pages.length).toBeGreaterThan(3)
    const texts = allTexts(drawing)
    for (const word of ['Sommaire', '255', 'P255 Fictif']) expect(texts).toContain(word)
    expect(texts.join('\n')).toMatch(/Suite page \d/)
    // Au centre, le nom peut tenir sur deux lignes.
    expect(new Set(texts.flatMap((text) => /^P\d+/.exec(text) ?? [])).size).toBe(255)
  })
  it('dessine une personne sans parents connus', () => {
    check(draw(complete(1), { kind: 'wheel', personId: 1 }).drawing)
    check(draw(complete(1), { kind: 'ascent', personId: 1 }).drawing)
    check(draw(complete(1), { kind: 'descent', personId: 1 }).drawing)
  })
})
