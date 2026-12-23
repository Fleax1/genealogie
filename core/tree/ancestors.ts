import type { CompactFamily, TreeIndex } from './compact.ts'
import { isDraftLink } from './drafts.ts'
import { NOT_BY_BLOOD } from '../gedcom/family-links.ts'
import { formatNumber, plural } from '../text/numbers.ts'

export interface Parentage {
  family: CompactFamily
  father: number | undefined
  mother: number | undefined
  /** Aucune autre filiation connue : elle s'affiche, mais ne donne pas de numéro Sosa. */
  isAdoptive: boolean
  /** Filiation mise en doute, ou plusieurs possibles sans que l'on sache laquelle est celle de naissance. */
  isUncertain: boolean
}

/** Sûreté d'une filiation. « possible » : elle est mise en doute, ou le fichier en donne plusieurs sans dire que celle-ci est celle de naissance. */
export type FiliationKind = 'known' | 'possible' | 'adoptive'
export interface Filiation {
  family: CompactFamily
  kind: FiliationKind
}

/** Toutes les filiations d'une personne, la plus sûre d'abord, puis dans l'ordre du fichier. */
export function filiationsOf({ parentFamilies }: TreeIndex, id: number): Filiation[] {
  const families = parentFamilies.get(id) ?? []
  const pedigree = (family: CompactFamily) => family.pedigrees?.[id] ?? ''
  const isByBlood = (family: CompactFamily) => !NOT_BY_BLOOD.includes(pedigree(family))
  const byBlood = families.filter(isByBlood)
  const byBirth = byBlood.filter((family) => pedigree(family) === 'BIRTH')
  const sure = byBlood.filter((family) => pedigree(family) !== 'CHALLENGED')
  const first = byBirth.length > 0 ? byBirth : sure.length > 0 ? sure : byBlood
  const kindOf = (family: CompactFamily): FiliationKind =>
    !isByBlood(family) ? 'adoptive' : first.length === 1 && family === first[0] && pedigree(family) !== 'CHALLENGED' ? 'known' : 'possible'
  const rest = byBlood.filter((family) => !first.includes(family))
  return [...first, ...rest.filter((family) => sure.includes(family)), ...rest.filter((family) => !sure.includes(family)), ...families.filter((family) => !isByBlood(family))]
    .map((family) => ({ family, kind: kindOf(family) }))
}

/** Filiation suivie par les numéros Sosa et les arbres : celle de naissance, sinon la première du fichier, sinon une adoption. */
export function parentageOf(tree: TreeIndex, id: number): Parentage | undefined {
  const filiations = filiationsOf(tree, id)
  // Une filiation seulement proposée ne remplace jamais celle de l'arbre.
  const filiation = filiations.find(({ family }) => !isDraftLink(tree, family.id, id)) ?? filiations[0]
  if (!filiation) return undefined
  const { family, kind } = filiation
  const { personOf } = tree

  const [first, second] = family.partners
  const sexOf = (one: number | undefined) => (one === undefined ? undefined : personOf.get(one)?.sex)
  const isReversed = sexOf(first) === 'F' && (second === undefined || sexOf(second) === 'M')
  return {
    family,
    father: isReversed ? second : first,
    mother: isReversed ? first : second,
    isAdoptive: kind === 'adoptive',
    isUncertain: kind === 'possible',
  }
}

export type Side = 'paternal' | 'maternal'

/** Branche de l'un des quatre grands-parents : « father-mother » est la mère du père. */
export const BRANCHES = ['father-father', 'father-mother', 'mother-father', 'mother-mother'] as const
export type Branch = (typeof BRANCHES)[number]
export const BRANCH_LABELS: Record<Branch, string> = {
  'father-father': 'Père du père',
  'father-mother': 'Mère du père',
  'mother-father': 'Père de la mère',
  'mother-mother': 'Mère de la mère',
}

/** La racine est la génération 1. */
export const generationOf = (sosa: bigint) => sosa.toString(2).length
export const sideOf = (sosa: bigint): Side | undefined =>
  sosa === 1n ? undefined : sosa.toString(2)[1] === '0' ? 'paternal' : 'maternal'
/** Le père porte la branche de son père, la mère celle du sien. */
export function branchOf(sosa: bigint): Branch | undefined {
  const [, parent, grandparent = '0'] = sosa.toString(2)
  return parent === undefined ? undefined : BRANCHES[Number(parent) * 2 + Number(grandparent)]
}

export interface Ancestors {
  rootId: number
  /** Numéros Sosa de la racine et de ses ancêtres, du plus petit au plus grand. */
  numbers: ReadonlyMap<number, readonly bigint[]>
  /** Personnes dont la filiation suivie est un choix par défaut. */
  uncertain: ReadonlySet<number>
}

/** Au-delà, un ancêtre garde ses plus petits numéros : leur nombre peut doubler à chaque génération. */
const MAX_NUMBERS_BY_SIDE = 64

interface Step {
  id: number
  sosa: bigint
  child: Step | undefined
}

/** Ascendance complète, génération par génération. Un chemin s'arrête à la première personne déjà rencontrée sur lui-même. */
export function ancestorsOf(tree: TreeIndex, rootId: number): Ancestors {
  const numbers = new Map<number, bigint[]>()
  const uncertain = new Set<number>()
  const counts = { paternal: new Map<number, number>(), maternal: new Map<number, number>() }
  const isLoop = ({ id, child }: Step) => {
    for (let step = child; step; step = step.child) if (step.id === id) return true
    return false
  }

  const steps: Step[] = tree.personOf.has(rootId) ? [{ id: rootId, sosa: 1n, child: undefined }] : []
  for (const step of steps) {
    const { id, sosa } = step
    const known = numbers.get(id)
    // Une personne du chemin a forcément déjà un numéro.
    if (known && isLoop(step)) continue
    const side = sideOf(sosa)
    if (side) {
      const count = counts[side].get(id) ?? 0
      if (count === MAX_NUMBERS_BY_SIDE) continue
      counts[side].set(id, count + 1)
    }
    if (known) known.push(sosa)
    else numbers.set(id, [sosa])

    const parentage = parentageOf(tree, id)
    if (!parentage || parentage.isAdoptive) continue
    if (parentage.isUncertain) uncertain.add(id)
    if (parentage.father !== undefined) steps.push({ id: parentage.father, sosa: sosa * 2n, child: step })
    if (parentage.mother !== undefined) steps.push({ id: parentage.mother, sosa: sosa * 2n + 1n, child: step })
  }
  return { rootId, numbers, uncertain }
}

const SHOWN_NUMBERS = 3
/** « Sosa 12 et 20 ». Vide pour qui n'est pas un ancêtre de la racine. */
export function formatSosa(numbers: readonly bigint[] | undefined): string {
  if (!numbers || numbers.length === 0) return ''
  const shown = numbers.slice(0, SHOWN_NUMBERS).map(formatNumber)
  const others = numbers.length - shown.length
  if (others > 0) return `Sosa ${shown.join(', ')} et ${plural(others, 'autre')}`
  return `Sosa ${[shown.slice(0, -1).join(', '), shown.at(-1)].filter(Boolean).join(' et ')}`
}

export interface AncestorFilter {
  /** Absent : les deux côtés. */
  side?: Side | undefined
  /** Générations gardées, bornes comprises. */
  from?: number | undefined
  to?: number | undefined
}

/** Vrai si le filtre garde ce numéro. La racine n'est d'aucun côté : elle reste avec l'un comme avec l'autre. */
export function keepsNumber(sosa: bigint, { side, from = 1, to = Infinity }: AncestorFilter = {}): boolean {
  const generation = generationOf(sosa)
  return generation >= from && generation <= to && (!side || sosa === 1n || sideOf(sosa) === side)
}

/** Personnes gardées par le filtre « Ancêtres directs ». Seule définition de l'appli : tous les écrans l'utilisent. */
export function directAncestors({ numbers }: Ancestors, filter: AncestorFilter = {}): ReadonlySet<number> {
  return new Set([...numbers].flatMap(([id, list]) => (list.some((sosa) => keepsNumber(sosa, filter)) ? [id] : [])))
}
