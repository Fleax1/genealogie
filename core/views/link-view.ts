import { filiationsOf } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { isDraftId } from '../tree/drafts.ts'
import { FAMILY_CARD, type FamilyLayout, type FamilyNode } from './family-block.ts'
import { ancestorLabel } from '../tree/kinship.ts'
import { displayName, ofPerson } from '../text/names.ts'
import { isDraftFamily, isDraftFiliation, type AllianceLink, type BloodLink } from '../tree/relationship.ts'
import { boundsOf, type TreeLine } from './tree-drawing.ts'

/** D'une génération à la suivante. */
export const LINK_ROW = FAMILY_CARD.height + 48
const ROW = LINK_ROW
const HALF = FAMILY_CARD.width / 2
/** Du milieu du dessin au milieu d'une lignée, et au milieu d'un conjoint du couple d'ancêtres. */
const LINEAGE = 104
const COUPLE = HALF + 18
/** Trait horizontal au-dessus des deux lignées. */
const BAR = 24
/** Hauteur du trait d'union, au centre du portrait. */
const UNION_Y = 42
/** Écart entre les deux moitiés d'un lien par mariage. */
const BETWEEN = 56

type Drawing = Omit<FamilyLayout, 'bounds'>

/** Deux lignées qui descendent côte à côte depuis l'ancêtre commun, ou une seule quand l'une des personnes est cet ancêtre. */
function drawBlood(tree: TreeIndex, link: BloodLink, prefix: string): Drawing {
  const { up, down, ancestors } = link
  const nodes: FamilyNode[] = []
  const lines: TreeLine[] = []
  const isDirect = up.length === 0 || down.length === 0
  const firstRow = ancestors.length > 0 ? 1 : 0
  const add = (id: number, x: number, row: number, relation: string) => {
    nodes.push({ key: `${prefix}.${id}`, id, relation, level: -row, x, y: row * ROW, sex: tree.personOf.get(id)?.sex })
  }
  const isUnsure = (child: number, parents: readonly number[]) =>
    parents.length > 0 && filiationsOf(tree, child).find(({ family }) => parents.every((id) => family.partners.includes(id)))?.kind !== 'known'

  const place = (lineage: readonly number[], x: number) => {
    // Une lignée se lit de l'ancêtre vers la personne, qui est la première de la liste.
    const name = displayName(tree.personOf.get(lineage[0] ?? 0))
    lineage.toReversed().forEach((id, index, all) => {
      const row = firstRow + index
      const level = all.length - 1 - index
      add(id, x, row, level === 0 ? '' : `${ancestorLabel(level, tree.personOf.get(id)?.sex)} ${ofPerson(name)}`)
      const parent = all[index - 1]
      if (parent !== undefined) lines.push({ points: [[x, (row - 1) * ROW + FAMILY_CARD.height], [x, row * ROW]], isDashed: isUnsure(id, [parent]), isDraft: isDraftFiliation(tree, id, [parent]) })
    })
  }

  const [first, second] = ancestors
  const only = up.length > 0 ? up : down
  if (first !== undefined && second !== undefined) {
    add(first, -COUPLE, 0, 'Ancêtre commun')
    add(second, COUPLE, 0, 'Ancêtre commun')
    lines.push({ points: [[HALF - COUPLE, UNION_Y], [COUPLE - HALF, UNION_Y]], isDraft: isDraftFamily(tree, first, second) })
  } else if (first !== undefined) {
    const name = displayName(tree.personOf.get(only[0] ?? 0))
    add(first, 0, 0, isDirect ? `${ancestorLabel(only.length, tree.personOf.get(first)?.sex)} ${ofPerson(name)}` : 'Ancêtre commun')
  }
  if (isDirect) {
    place(only, 0)
    const child = only.at(-1)
    if (child !== undefined) lines.push({ points: [[0, FAMILY_CARD.height], [0, ROW]], isDashed: isUnsure(child, ancestors), isDraft: isDraftFiliation(tree, child, ancestors) })
  } else {
    place(up, -LINEAGE)
    place(down, LINEAGE)
    const [top, bar] = [firstRow * ROW, firstRow * ROW - BAR]
    if (firstRow === 0) lines.push({ points: [[-LINEAGE, top], [-LINEAGE, bar], [LINEAGE, bar], [LINEAGE, top]], isDraft: isDraftFiliation(tree, up.at(-1)!, [], down.at(-1)!) })
    else {
      const from = ancestors.length === 2 ? UNION_Y : FAMILY_CARD.height
      for (const [lineage, x] of [[up, -LINEAGE], [down, LINEAGE]] as const) {
        lines.push({ points: [[0, from], [0, bar], [x, bar], [x, top]], isDashed: isUnsure(lineage.at(-1)!, ancestors), isDraft: isDraftFiliation(tree, lineage.at(-1)!, ancestors) })
      }
    }
  }
  return { nodes, lines, dots: ancestors.length === 2 ? [{ x: 0, y: UNION_Y }] : [] }
}

const alone = (tree: TreeIndex, id: number, prefix: string): Drawing => ({
  nodes: [{ key: `${prefix}.${id}`, id, relation: '', level: 0, x: 0, y: 0, sex: tree.personOf.get(id)?.sex }],
  lines: [],
  dots: [],
})

const moved = ({ nodes, lines, dots }: Drawing, dx: number, dy: number): Drawing => ({
  nodes: nodes.map((node) => ({ ...node, x: node.x + dx, y: node.y + dy })),
  lines: lines.map((line) => ({ ...line, points: line.points.map(([x, y]) => [x + dx, y + dy]) })),
  dots: dots.map(({ x, y }) => ({ x: x + dx, y: y + dy })),
})

/** Met en avant les deux personnes comparées, et mesure le dessin. */
function finish({ nodes, lines, dots }: Drawing, keys: readonly string[]): FamilyLayout {
  const corners = [...nodes.map(({ x, y }) => ({ x: x - HALF, y }))]
  return { nodes: nodes.map((node) => ({ ...node, ...(keys.includes(node.key) && { isCenter: true }), ...(isDraftId(node.id) && { isDraft: true }) })), lines, dots, bounds: boundsOf(corners, FAMILY_CARD) }
}

export const layoutBlood = (tree: TreeIndex, first: number, second: number, link: BloodLink): FamilyLayout =>
  finish(drawBlood(tree, link, 'a'), [`a.${first}`, `a.${second}`])

/** Les deux familles côte à côte, reliées par le couple, dont les deux cartes sont à la même hauteur. */
export function layoutAlliance(tree: TreeIndex, first: number, second: number, { left, right, spouses }: AllianceLink): FamilyLayout {
  const one = left ? drawBlood(tree, left, 'a') : alone(tree, first, 'a')
  const other = right ? drawBlood(tree, right, 'b') : alone(tree, second, 'b')
  const find = (drawing: Drawing, key: string) => drawing.nodes.find((node) => node.key === key)!
  const [mine, theirs] = [find(one, `a.${spouses[0]}`), find(other, `b.${spouses[1]}`)]
  const [edge, start] = [Math.max(...one.nodes.map(({ x }) => x)), Math.min(...other.nodes.map(({ x }) => x))]
  const shifted = moved(other, edge - start + FAMILY_CARD.width + BETWEEN, mine.y - theirs.y)
  const spouse = find(shifted, theirs.key)
  const y = mine.y + UNION_Y
  return finish({
    nodes: [...one.nodes, ...shifted.nodes],
    lines: [...one.lines, ...shifted.lines, { points: [[mine.x + HALF, y], [spouse.x - HALF, y]], isDraft: isDraftFamily(tree, ...spouses) }],
    dots: [...one.dots, ...shifted.dots, { x: (mine.x + spouse.x) / 2, y }],
  }, [`a.${first}`, `b.${second}`])
}
