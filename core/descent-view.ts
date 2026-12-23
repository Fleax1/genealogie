import { branchOf, type Ancestors } from './ancestors.ts'
import type { TreeIndex } from './compact.ts'
import { isDraftLink } from './drafts.ts'
import type { Descendant, Descent } from './descendants.ts'
import { addUnions, Block, finish, type DrawnUnion, type FamilyLayout } from './family-block.ts'
import { descendantLabel, descendantPartnerLabel, partnerLabel } from './kinship.ts'

/** Le dessin se fait étage par étage, par appels imbriqués : au-delà, on repart d'un descendant. */
export const MAX_DESCENT = 30

export interface DescentOptions {
  /** Personne de départ comprise. */
  generations: number
  /** Personnes gardées par le filtre « Ancêtres directs », quand il est actif. La personne de départ reste affichée. */
  kept?: ReadonlySet<number> | undefined
  /** Ascendance de l'individu racine : ses ascendants directs portent la couleur de leur branche. */
  ancestors?: Ancestors | undefined
}

/** Descendance de haut en bas, avec les conjoints, dans la même disposition que la vue famille. */
export function layoutDescent(tree: TreeIndex, { places, root }: Descent, { generations, kept, ancestors }: DescentOptions): FamilyLayout {
  const { personOf } = tree
  const last = Math.min(generations, MAX_DESCENT)
  const isKept = (id: number) => personOf.has(id) && (!kept || kept.has(id))
  const sexOf = (id: number) => personOf.get(id)?.sex
  const isDirect = (id: number) => ancestors?.numbers.has(id) ?? false
  const branchFor = (id: number) => {
    const sosa = ancestors?.numbers.get(id)?.[0]
    return sosa === undefined ? undefined : branchOf(sosa)
  }

  // Des plus jeunes vers la personne de départ : une place reste si elle est gardée ou mène à une place gardée.
  const shown = new Set<Descendant>([root])
  for (const place of places.toReversed()) {
    if (!shown.has(place) && !isKept(place.id)) continue
    shown.add(place)
    if (place.parent) shown.add(place.parent)
  }

  function draw(place: Descendant): Block {
    const { id, generation, number, filiation, firstNumber } = place
    const level = 1 - generation
    const block = new Block()
    const isLeaf = generation >= last
    const relation = place === root ? 'Personne de départ' : descendantLabel(generation - 1, sexOf(id))
    block.add({
      id, level, x: 0, sex: sexOf(id), number, branch: branchFor(id),
      relation: number !== undefined ? relation : `${relation}, ${filiation === 'adoptive' ? 'par adoption' : 'filiation possible'}`,
      ...(place === root && { isCenter: true }),
      ...(firstNumber !== undefined && { firstNumber }),
      ...(isLeaf && place.unions.some(({ children }) => children.some((child) => shown.has(child))) && { hasMore: true }),
      ...(kept && !kept.has(id) && place !== root && { isOutside: true }),
    })
    const unions = place.unions.flatMap(({ family, children: all }): DrawnUnion[] => {
      const others = family.partners.filter((one) => one !== id)
      const partner = others.find(isKept)
      const children = all.filter((child) => shown.has(child))
      // Un conjoint masqué par le filtre ne compte pas comme inconnu, et une union sans rien à montrer disparaît.
      if (partner === undefined && (isLeaf || children.length === 0)) return []
      return [{
        isDraft: isDraftLink(tree, family.id, id) || (partner !== undefined && isDraftLink(tree, family.id, partner)),
        children: isLeaf ? [] : children.map((child) => ({
          block: draw(child),
          branch: child.number === undefined ? undefined : branchFor(child.id),
          isDashed: child.number === undefined,
          isDraft: isDraftLink(tree, family.id, child.id),
        })),
        ...(partner !== undefined
          ? { partner: { id: partner, relation: (place === root ? partnerLabel : descendantPartnerLabel)(sexOf(partner)), sex: sexOf(partner), branch: branchFor(partner) } }
          : others.length === 0 && { partner: { relation: 'Conjoint inconnu' } }),
        ...(all.some((child) => child.number !== undefined && isDirect(child.id)) && {
          branches: { own: branchFor(id), partner: partner === undefined ? undefined : branchFor(partner) },
        }),
      }]
    })
    addUnions(block, { x: 0, level }, unions, 1)
    return block
  }
  return finish(draw(root))
}
