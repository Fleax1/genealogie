import { branchOf, parentageOf } from '../tree/ancestors.ts'
import { childrenOf } from '../tree/birth-order.ts'
import { adoptersOf, type CompactFamily, type TreeIndex } from '../tree/compact.ts'
import { isDraftId, isDraftLink } from '../tree/drafts.ts'
import { addUnions, BAR, Block, COUPLE_HALF, FAMILY_CARD, FAMILY_GAP, finish, HALF, topOf, UNION_Y, type DrawnUnion, type FoldedLayout } from './family-block.ts'
import {
  adoptedLabel, ancestorLabel, descendantLabel, descendantPartnerLabel, halfSiblingLabel, otherPartnerLabel, partnerLabel, siblingLabel,
} from '../tree/kinship.ts'
import type { RelativeTarget } from '../edit/relative-choices.ts'

export { FAMILY_CARD, FAMILY_GAP, type FamilyLayout, type FamilyNode } from './family-block.ts'

const BY_ADOPTION = 'par adoption'
/** Trait d'une adoption, plus haut que la barre d'une fratrie et à côté du trait des parents. */
const ADOPTION_BAR = 40
const ADOPTION_SHIFT = 14

export interface FamilyOptions {
  /** Générations au-dessus et en dessous de la personne centrale. */
  up: number
  down: number
  /** Frères et sœurs, oncles et tantes, autres unions des parents. */
  hasCollaterals: boolean
  /** Fratrie d'un ascendant remplacée par un bouton qui dit combien ils sont. */
  isFolded?: ((id: number) => boolean) | undefined
  /** Filtre « Ancêtres directs ». La personne centrale reste affichée. */
  isKept?: ((id: number) => boolean) | undefined
}

export function layoutFamily(tree: TreeIndex, centerId: number, options: FamilyOptions): FoldedLayout {
  const { personOf, unions } = tree
  const isKept = (id: number) => personOf.has(id) && (!options.isKept || options.isKept(id))
  const sexOf = (id: number) => personOf.get(id)?.sex
  const card = (id: number, level: number, relation: string, x = 0) => ({ id, level, relation, x, sex: sexOf(id) })

  /** Un proche ne s'ajoute qu'à une personne de l'arbre. Une famille seulement proposée reste à créer. */
  const missing = (target: RelativeTarget): { missing?: RelativeTarget } =>
    (isDraftId(target.of) ? {} : { missing: { ...target, familyId: isDraftId(target.familyId ?? undefined) ? null : target.familyId! } })

  function unionsOf(
    id: number,
    families: readonly CompactFamily[],
    draw: { partner: (sex?: string) => string; child?: (id: number, family: CompactFamily) => Block; exclude?: ReadonlySet<number>; isDashed?: boolean },
  ): DrawnUnion[] {
    return families.flatMap((family) => {
      const others = family.partners.filter((one) => one !== id)
      const partner = others.find(isKept)
      const { child } = draw
      const children = child ? childrenOf(tree, family).filter((one) => isKept(one) && !draw.exclude?.has(one)).map((one) => ({ block: child(one, family), isDraft: isDraftLink(tree, family.id, one), isDashed: adoptersOf(tree, family, one) !== undefined })) : []
      // Un conjoint masqué par le filtre ne compte pas comme inconnu, et une union sans rien à montrer disparaît.
      if (partner === undefined && children.length === 0) return []
      return [{
        children,
        isDashed: draw.isDashed ?? false,
        isDraft: isDraftLink(tree, family.id, id) || (partner !== undefined && isDraftLink(tree, family.id, partner)),
        ...(partner !== undefined
          ? { partner: { id: partner, relation: draw.partner(sexOf(partner)), sex: sexOf(partner) } }
          : others.length === 0 && { partner: { relation: 'Conjoint inconnu', ...missing({ kind: 'partner', of: id, familyId: family.id }) } }),
      }]
    })
  }

  /** Ce qui se lit sous un enfant adopté. */
  const adoption = (id: number, family: CompactFamily, parentId: number) => {
    const adopters = adoptersOf(tree, family, id)
    return adoptedLabel(sexOf(id), adopters?.map((one) => personOf.get(one) ?? { id: one, given: '', surname: '' }), parentId)
  }

  function descendants(id: number, level: number, side: 1 | -1, note?: string): Block {
    const block = new Block()
    const depth = options.down + level
    block.add({ ...card(id, level, level === 0 ? 'Personne centrale' : [descendantLabel(-level, sexOf(id)), note].filter(Boolean).join(', ')), ...(level === 0 && { isCenter: true }), ...(note && { note: BY_ADOPTION }) })
    if (level < 0 && depth <= 0) return block
    addUnions(block, { x: 0, level }, unionsOf(id, unions.get(id) ?? [], {
      partner: level === 0 ? partnerLabel : descendantPartnerLabel,
      ...(depth > 0 && { child: (child: number, family: CompactFamily) => descendants(child, level - 1, 1, adoption(child, family, id)) }),
    }), side)
    return block
  }

  interface Parents {
    father?: number
    mother?: number
    family: CompactFamily
  }

  /** Parents d'une personne placée en 0. Renvoie la place des parents connus. */
  function addParents(block: Block, id: number, level: number, sosa: bigint | undefined): Parents | undefined {
    if (level >= options.up) return undefined
    const parentage = parentageOf(tree, id)
    // Sans aucun parent connu, le filtre ne laisse que les personnes qu'il garde.
    if (!parentage && options.isKept) return undefined
    const isAdoptive = parentage?.isAdoptive ?? false
    const adopters = parentage && adoptersOf(tree, parentage.family, id)
    const slot = (parent: number | undefined, side: 1 | -1) => {
      const own = sosa === undefined || isAdoptive ? undefined : sosa * 2n + (side === 1 ? 1n : 0n)
      const branch = own === undefined ? undefined : branchOf(own)
      if (parent !== undefined) return isKept(parent) ? { block: ancestor(parent, level + 1, side, own, isAdoptive && (adopters?.includes(parent) ?? true)), branch, id: parent } : undefined
      if (options.isKept) return undefined
      const sex = side === 1 ? 'F' : 'M'
      const unknown = new Block()
      unknown.add({ level: level + 1, relation: side === 1 ? 'Mère inconnue' : 'Père inconnu', x: 0, sex, ...missing({ kind: 'parent', of: id, familyId: parentage?.family.id ?? null, sex }) })
      return { block: unknown, branch: undefined, id: undefined }
    }
    const father = slot(parentage?.father, -1)
    const mother = slot(parentage?.mother, 1)
    if (!father && !mother) return undefined

    const y = topOf(level + 1) + UNION_Y
    const half = father && mother ? Math.max(father.block.clearance(mother.block, 1) / 2, COUPLE_HALF) : 0
    const isUnknown = !parentage
    const isDraft = (one: number | undefined) => one !== undefined && parentage !== undefined && isDraftLink(tree, parentage.family.id, one)
    if (father) block.absorb(father.block, -half)
    if (mother) block.absorb(mother.block, half)
    if (father && mother) {
      block.lines.push(
        { points: [[-half + HALF, y], [0, y]], branch: father.branch, isDashed: isAdoptive || father.id === undefined, isDraft: isDraft(father.id) },
        { points: [[half - HALF, y], [0, y]], branch: mother.branch, isDashed: isAdoptive || mother.id === undefined, isDraft: isDraft(mother.id) },
      )
      block.dots.push({ x: 0, y })
    }
    block.lines.push({
      points: [[0, father && mother ? y : topOf(level + 1) + FAMILY_CARD.height], [0, topOf(level)]],
      branch: sosa === undefined || isUnknown ? undefined : branchOf(sosa),
      isDashed: isAdoptive || isUnknown,
      // Un parent seul : le trait dit aussi son propre lien.
      isDraft: isDraft(id) || (!(father && mother) && isDraft((father ?? mother)?.id)),
    })
    if (!parentage) return undefined
    return {
      family: parentage.family,
      ...(father?.id !== undefined && { father: -half }),
      ...(mother?.id !== undefined && { mother: half }),
    }
  }

  /** Fratrie, vers l'extérieur, reliée au trait qui descend des parents. */
  function addSiblings(block: Block, id: number, x: number, level: number, side: 1 | -1, family: CompactFamily) {
    if (!options.hasCollaterals) return
    const siblings = childrenOf(tree, family).filter((one) => one !== id && isKept(one))
    if (level > 0 && siblings.length > 0 && options.isFolded?.(id)) return block.fold(id, siblings.length, level, side)
    // Posés du plus proche au plus éloigné : à gauche aussi, la fratrie se lit par ordre de naissance.
    for (const sibling of side === 1 ? siblings : siblings.toReversed()) {
      const place = block.edge(level, side) + side * (FAMILY_GAP + HALF)
      block.add(card(sibling, level, siblingLabel(level, sexOf(sibling)), place))
      const top = topOf(level)
      block.lines.push({ points: [[x, top - BAR], [place, top - BAR], [place, top]], isDraft: isDraftLink(tree, family.id, sibling) })
    }
  }

  /** Un ascendant et tout ce qui est au-dessus. Sa fratrie va vers l'extérieur du couple. */
  function ancestor(id: number, level: number, side: 1 | -1, sosa: bigint | undefined, isAdoptive: boolean): Block {
    const block = new Block()
    const relation = ancestorLabel(level, sexOf(id)) + (isAdoptive ? ', par adoption' : '')
    block.add({ ...card(id, level, relation), ...(isAdoptive && { note: BY_ADOPTION }), branch: sosa === undefined ? undefined : branchOf(sosa) })
    const parents = addParents(block, id, level, sosa)
    // Celle des parents attend leurs autres unions, qui se placent juste à côté d'eux.
    if (parents && level > 1) addSiblings(block, id, 0, level, side, parents.family)
    return block
  }

  const block = descendants(centerId, 0, -1)
  const parents = addParents(block, centerId, 0, 1n)
  if (parents) {
    addSiblings(block, centerId, 0, 0, 1, parents.family)
    const { father, mother } = parentageOf(tree, centerId)!
    const shown = new Set([centerId, ...parents.family.children])
    const parentSides = [
      { id: father, x: parents.father, side: -1 as const },
      { id: mother, x: parents.mother, side: 1 as const },
    ]
    for (const { id, x, side } of parentSides) {
      if (id === undefined || x === undefined) continue
      if (options.hasCollaterals) {
        const others = (unions.get(id) ?? []).filter((family) => family !== parents.family)
        addUnions(block, { x, level: 1 }, unionsOf(id, others, {
          partner: () => otherPartnerLabel(sexOf(id)),
          child: (child) => {
            const leaf = new Block()
            leaf.add(card(child, 0, halfSiblingLabel(sexOf(child))))
            return leaf
          },
          exclude: shown,
          isDashed: true,
        }), side, 1)
      }
      const above = options.up > 1 ? parentageOf(tree, id) : undefined
      if (above && [above.father, above.mother].some((one) => one !== undefined && isKept(one))) {
        addSiblings(block, id, x, 1, side, above.family)
      }
    }
  }

  if (options.up > 0) addAdopters(block)
  return finish(block)

  /** Qui adopte la personne centrale, en plus des parents suivis : le mari de sa mère par exemple. Un trait en pointillé les relie. */
  function addAdopters(block: Block) {
    const followed = parentageOf(tree, centerId)?.family
    for (const family of tree.parentFamilies.get(centerId) ?? []) {
      if (family === followed) continue
      const drawn = new Set(followed?.partners)
      for (const id of adoptersOf(tree, family, centerId) ?? []) {
        if (drawn.has(id) || !isKept(id)) continue
        const relation = `${ancestorLabel(1, sexOf(id))}, par adoption`
        let node = block.nodes.find((one) => one.id === id && one.level === 1)
        if (node) Object.assign(node, { relation, note: BY_ADOPTION })
        else {
          const side = sexOf(id) === 'M' ? -1 : 1
          block.add({ ...card(id, 1, relation, block.edge(block.spans.has(1) ? 1 : 0, side) + side * (FAMILY_GAP + HALF)), note: BY_ADOPTION })
          node = block.nodes.at(-1)!
        }
        // Sous sa carte, puis à côté du trait des parents de naissance.
        const [bar, place] = [topOf(0) - ADOPTION_BAR, Math.sign(node.x) * ADOPTION_SHIFT]
        block.lines.push({ points: [[node.x, topOf(1) + FAMILY_CARD.height], [node.x, bar], [place, bar], [place, topOf(0)]], isDashed: true, isDraft: isDraftLink(tree, family.id, centerId) || isDraftLink(tree, family.id, id) })
      }
    }
  }
}
