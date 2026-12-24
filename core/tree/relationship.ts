import { filiationsOf, type FiliationKind } from './ancestors.ts'
import { adoptersOf, type CompactFamily, type TreeIndex } from './compact.ts'
import { isDraftLink } from './drafts.ts'
import { bloodLabel, inLawLabel, lowerFirst, spouseLabel, withArticle } from './kinship.ts'
import { displayName, ofPerson } from '../text/names.ts'

/** Chemin de sang entre deux personnes, par un ancêtre ou un couple d'ancêtres communs. */
export interface BloodLink {
  /** De la première personne à l'enfant de l'ancêtre commun. Vide si elle est cet ancêtre. */
  up: readonly number[]
  /** De même pour la seconde personne. */
  down: readonly number[]
  /** Un ancêtre, ou un couple. Vide pour une fratrie dont aucun parent n'est connu. */
  ancestors: readonly number[]
  /** Les deux lignées viennent d'unions différentes de l'ancêtre commun. */
  isHalf: boolean
  /** Filiation la moins sûre du chemin. */
  kind: FiliationKind
}

/** Lien par un seul mariage. `left` relie la première personne à `spouses[0]`, `right` relie `spouses[1]` à la seconde. */
export interface AllianceLink {
  spouses: readonly [number, number]
  family: CompactFamily
  /** Absents quand la personne est elle-même le conjoint. */
  left?: BloodLink
  right?: BloodLink
}

export type Relationship =
  | { type: 'same' }
  | { type: 'none' }
  | {
      type: 'blood'
      /** Du plus proche au plus lointain. Il y en a toujours au moins un. */
      links: readonly [BloodLink, ...BloodLink[]]
      /** D'autres liens, plus lointains, n'ont pas été cherchés. */
      isCut: boolean
      /** Ces deux parents ont aussi formé un couple. */
      couple?: CompactFamily
    }
  | { type: 'alliance'; link: AllianceLink }

const KINDS: readonly FiliationKind[] = ['known', 'possible', 'adoptive']
const weakest = (a: FiliationKind, b: FiliationKind) => (KINDS.indexOf(a) > KINDS.indexOf(b) ? a : b)

/** Le nombre de chemins peut doubler à chaque génération : les plus longs vers un même ancêtre sont laissés de côté. */
const MAX_PATHS_BY_PERSON = 32
/** Au-delà, un ancêtre n'est plus suivi que par son chemin le plus court : le lien le plus proche reste trouvé. */
const MAX_CLIMBS = 20_000
export const MAX_LINKS = 50
const MAX_TESTS = 200_000

/** Montée d'une personne vers un ancêtre. */
interface Climb {
  id: number
  child: Climb | undefined
  /** Personnes du chemin, celle-ci comprise. */
  length: number
  kind: FiliationKind
}
/** Montée jusqu'à une famille où la dernière personne est enfant. */
interface Rise {
  climb: Climb
  family: CompactFamily
  kind: FiliationKind
}

function* chainOf(climb: Climb | undefined) {
  for (let one = climb; one; one = one.child) yield one.id
}
const isInChain = (id: number, climb: Climb | undefined) => {
  for (let one = climb; one; one = one.child) if (one.id === id) return true
  return false
}
const chain = (climb: Climb | undefined) => [...chainOf(climb)].reverse()

function climbFrom(tree: TreeIndex, start: number) {
  const climbs: Climb[] = [{ id: start, child: undefined, length: 1, kind: 'known' }]
  const rises: Rise[] = []
  const counts = new Map<number, number>()
  let isCut = false
  // Génération par génération : le chemin le plus court vers un ancêtre est toujours gardé.
  for (const climb of climbs) {
    const seen = new Set<number>()
    for (const { family, kind: own } of filiationsOf(tree, climb.id)) {
      const kind = weakest(climb.kind, own)
      rises.push({ climb, family, kind })
      // Le conjoint d'un parent adoptif n'adopte pas forcément.
      const adopters = adoptersOf(tree, family, climb.id)
      for (const id of family.partners) {
        if (seen.has(id) || !tree.personOf.has(id) || isInChain(id, climb)) continue
        seen.add(id)
        const count = counts.get(id) ?? 0
        if (count >= (climbs.length > MAX_CLIMBS ? 1 : MAX_PATHS_BY_PERSON)) {
          isCut = true
          continue
        }
        counts.set(id, count + 1)
        climbs.push({ id, child: climb, length: climb.length + 1, kind: adopters?.includes(id) === false ? climb.kind : kind })
      }
    }
  }
  return { climbs, rises, isCut }
}

const degreeOf = ({ up, down }: BloodLink) => up.length + down.length
const compareLinks = (a: BloodLink, b: BloodLink) =>
  degreeOf(a) - degreeOf(b) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || Number(a.isHalf) - Number(b.isHalf) || a.up.length - b.up.length

const keysOf = ({ id, partners }: CompactFamily) => [`famille ${id}`, ...new Set(partners.map(String))]

/** Tous les liens de sang, du plus proche au plus lointain. Le calcul porte sur l'arbre entier, quel que soit le filtre. */
export function bloodLinks(tree: TreeIndex, first: number, second: number): { links: BloodLink[]; isCut: boolean } {
  const [mine, theirs] = [climbFrom(tree, first), climbFrom(tree, second)]
  const found = new Map<string, BloodLink>()
  const add = (link: BloodLink) => {
    const key = [link.up, link.down, link.ancestors.toSorted((a, b) => a - b)].join('|')
    const known = found.get(key)
    if (!known || compareLinks(link, known) < 0) found.set(key, link)
  }
  for (const { id, child, kind } of mine.climbs) if (id === second && child) add({ up: chain(child), down: [], ancestors: [id], isHalf: false, kind })
  for (const { id, child, kind } of theirs.climbs) if (id === first && child) add({ up: [], down: chain(child), ancestors: [id], isHalf: false, kind })

  // Montées de la seconde personne, retrouvées par famille et par parent, puis par longueur.
  const index = new Map<string, Rise[][]>()
  for (const rise of theirs.rises) {
    for (const key of keysOf(rise.family)) {
      let own = index.get(key)
      if (!own) index.set(key, (own = []))
      ;(own[rise.climb.length] ??= []).push(rise)
    }
  }
  /** Montées de la première personne qui peuvent en croiser une, par longueur. */
  const useful: { rise: Rise; matches: (readonly [key: string, Rise[][]])[] }[][] = []
  let highest = 0
  for (const rise of mine.rises) {
    const matches = keysOf(rise.family).flatMap((key) => {
      const own = index.get(key)
      return own ? [[key, own] as const] : []
    })
    if (matches.length === 0) continue
    ;(useful[rise.climb.length] ??= []).push({ rise, matches })
    highest = Math.max(highest, rise.climb.length + Math.max(...matches.map(([, own]) => own.length - 1)))
  }

  let tests = 0
  let isCut = mine.isCut || theirs.isCut
  search: for (let degree = 2; degree <= highest; degree++) {
    for (let length = 1; length < degree; length++) {
      for (const { rise: one, matches } of useful[length] ?? []) {
        for (const [key, own] of matches) for (const other of own[degree - length] ?? []) {
          const isSameFamily = one.family.id === other.family.id
          // Une même famille se retrouve par son identifiant, pas une fois de plus par chaque parent.
          if (isSameFamily !== key.startsWith('famille')) continue
          if (found.size >= MAX_LINKS || ++tests > MAX_TESTS) {
            isCut = true
            break search
          }
          const shared = [...new Set(one.family.partners)].filter((id) => other.family.partners.includes(id))
          const ancestors = shared.filter((id) => !isInChain(id, one.climb) && !isInChain(id, other.climb))
          if (ancestors.length === 0 && shared.length > 0) continue
          // Deux chemins qui se rejoignent plus bas décrivent un lien plus proche.
          if ([...chainOf(one.climb)].some((id) => isInChain(id, other.climb))) continue
          add({
            up: chain(one.climb), down: chain(other.climb), ancestors,
            isHalf: !isSameFamily && shared.length === 1, kind: weakest(one.kind, other.kind),
          })
        }
      }
    }
  }
  return { links: [...found.values()].sort(compareLinks), isCut }
}

/** Distance de sang la plus courte vers chaque parent : montée, puis descente. */
function bloodDistances(tree: TreeIndex, start: number): Map<number, number> {
  const distances = new Map<number, number>()
  const [climbed, descended] = [new Set<number>(), new Set<number>()]
  type Step = { id: number; isClimbing: boolean }
  const levels: Step[][] = [[{ id: start, isClimbing: true }]]
  const reach = (distance: number, id: number, isClimbing: boolean) => (levels[distance] ??= []).push({ id, isClimbing })
  for (let distance = 0; distance < levels.length; distance++) {
    for (const { id, isClimbing } of levels[distance] ?? []) {
      if (climbed.has(id) || (!isClimbing && descended.has(id))) continue
      ;(isClimbing ? climbed : descended).add(id)
      if (!distances.has(id)) distances.set(id, distance)
      for (const { children } of tree.unions.get(id) ?? []) for (const child of children) reach(distance + 1, child, false)
      if (!isClimbing) continue
      for (const { partners, children } of tree.parentFamilies.get(id) ?? []) {
        for (const parent of partners) reach(distance + 1, parent, true)
        // Fratrie dont aucun parent n'est connu.
        if (partners.length === 0) for (const child of children) reach(distance + 2, child, false)
      }
    }
  }
  return distances
}

/** Plus court lien par un mariage : un parent de l'une a formé un couple avec un parent de l'autre. */
function allianceBetween(tree: TreeIndex, first: number, second: number): AllianceLink | undefined {
  const [mine, theirs] = [bloodDistances(tree, first), bloodDistances(tree, second)]
  let best: { spouses: [number, number]; family: CompactFamily; score: number } | undefined
  const seen = new Set<CompactFamily>()
  for (const one of mine.keys()) {
    for (const family of tree.unions.get(one) ?? []) {
      if (seen.has(family)) continue
      seen.add(family)
      for (const left of family.partners) {
        for (const right of family.partners) {
          const [near, far] = [mine.get(left), theirs.get(right)]
          if (left === right || near === undefined || far === undefined) continue
          // À distance égale, un lien où l'une des deux personnes est elle-même mariée a un nom plus simple.
          const score = near + far + (near > 0 && far > 0 ? 0.5 : 0)
          if (!best || score < best.score) best = { spouses: [left, right], family, score }
        }
      }
    }
  }
  if (!best) return undefined
  const { spouses, family } = best
  const left = spouses[0] === first ? undefined : bloodLinks(tree, first, spouses[0]).links[0]
  const right = spouses[1] === second ? undefined : bloodLinks(tree, spouses[1], second).links[0]
  if ((!left && spouses[0] !== first) || (!right && spouses[1] !== second)) return undefined
  return { spouses, family, ...(left && { left }), ...(right && { right }) }
}

export function relationshipBetween(tree: TreeIndex, first: number, second: number): Relationship {
  if (!tree.personOf.has(first) || !tree.personOf.has(second)) return { type: 'none' }
  if (first === second) return { type: 'same' }
  const { links: [nearest, ...others], isCut } = bloodLinks(tree, first, second)
  if (nearest) {
    const couple = (tree.unions.get(first) ?? []).find(({ partners }) => partners.includes(second))
    return { type: 'blood', links: [nearest, ...others], isCut, ...(couple && { couple }) }
  }
  const link = allianceBetween(tree, first, second)
  return link ? { type: 'alliance', link } : { type: 'none' }
}

/** Vrai si aucune filiation officielle ne relie cette personne à ces parents, ou à cette sœur ou ce frère. */
export function isDraftFiliation(tree: TreeIndex, child: number, parents: readonly number[], sibling?: number): boolean {
  if (!tree.draftLinks) return false
  const families = (tree.parentFamilies.get(child) ?? []).filter(({ partners, children }) => parents.every((id) => partners.includes(id)) && (sibling === undefined || children.includes(sibling)))
  return families.every(({ id }) => [child, ...parents, ...(sibling === undefined ? [] : [sibling])].some((one) => isDraftLink(tree, id, one)))
}
/** Vrai si ce couple n'est que proposé. */
export const isDraftFamily = (tree: TreeIndex, first: number, second: number): boolean =>
  tree.draftLinks !== undefined && (tree.unions.get(first) ?? []).filter(({ partners }) => partners.includes(second)).every(({ id }) => [first, second].some((one) => isDraftLink(tree, id, one)))

/** Un lien, de sang ou par alliance, qui passe par une proposition de Claude pas encore validée. */
export function passesDraft(tree: TreeIndex, link: BloodLink | AllianceLink): boolean {
  if (!tree.draftLinks) return false
  if ('spouses' in link) return isDraftFamily(tree, ...link.spouses) || [link.left, link.right].some((one) => one !== undefined && passesDraft(tree, one))
  const { up, down, ancestors } = link
  const isLineageDraft = (lineage: readonly number[]) => lineage.some((id, rank) => {
    const parents = rank + 1 < lineage.length ? [lineage[rank + 1]!] : ancestors
    return parents.length > 0 && isDraftFiliation(tree, id, parents)
  })
  return isLineageDraft(up) || isLineageDraft(down) || (ancestors.length === 0 && isDraftFiliation(tree, up.at(-1)!, [], down.at(-1)!))
}

export interface DraftedRelationship {
  relationship: Relationship
  /** Ce que dit l'arbre sans les brouillons, quand la réponse montrée ne tient que par eux. */
  official?: Relationship
  isDraft: (link: BloodLink | AllianceLink) => boolean
}
/** Lien entre deux personnes, brouillons compris. La réponse officielle passe toujours en premier. */
export function relationshipWithDrafts(official: TreeIndex, drafted: TreeIndex, first: number, second: number): DraftedRelationship {
  const relationship = relationshipBetween(official, first, second)
  const isDraft = (link: BloodLink | AllianceLink) => passesDraft(drafted, link)
  if (!drafted.draftLinks || relationship.type === 'same') return { relationship, isDraft }
  const next = relationshipBetween(drafted, first, second)
  if (relationship.type === 'blood') {
    const added = next.type === 'blood' ? next.links.filter(isDraft) : []
    return { relationship: { ...relationship, links: [...relationship.links, ...added] }, isDraft }
  }
  if (next.type === 'blood' || (next.type === 'alliance' && relationship.type === 'none')) return { relationship: next, official: relationship, isDraft }
  return { relationship, isDraft }
}

/** Droit civil : une génération, un degré, en montant puis en descendant. */
export const civilDegree = ({ up, down }: BloodLink) => up.length + down.length
/** Ancien droit canonique : la plus longue des deux lignées, ou les deux quand elles sont inégales. */
export function canonicalDegree({ up, down }: BloodLink): readonly [number] | readonly [number, number] {
  const [low, high] = [Math.min(up.length, down.length), Math.max(up.length, down.length)]
  return low === 0 || low === high ? [high] : [low, high]
}
const ordinal = (value: number) => (value === 1 ? '1er' : `${value}e`)
export const formatCivil = (link: BloodLink) => `${ordinal(civilDegree(link))} degré`
export function formatCanonical(link: BloodLink): string {
  const [low, high] = canonicalDegree(link)
  return high === undefined ? `${ordinal(low)} degré` : `du ${ordinal(low)} au ${ordinal(high)} degré`
}

/** Ce que la première personne est pour la seconde. */
export const linkLabel = (tree: TreeIndex, first: number, { up, down, isHalf }: BloodLink) =>
  bloodLabel(up.length, down.length, tree.personOf.get(first)?.sex, isHalf)

export const reversed = (link: BloodLink): BloodLink => ({ ...link, up: link.down, down: link.up })

/** Réserves à lire avec le terme de parenté : « cousin germain par adoption ». */
function suffixOf({ up, down, isHalf, kind }: BloodLink): string {
  const isSibling = up.length === 1 && down.length === 1
  return `${kind === 'adoptive' ? ' par adoption' : ''}${isHalf && !isSibling ? ' en demi-parenté' : ''}`
}

export const fullLinkLabel = (tree: TreeIndex, first: number, link: BloodLink) => linkLabel(tree, first, link) + suffixOf(link)

const nameIn = (tree: TreeIndex, id: number) => displayName(tree.personOf.get(id))
const listNames = (names: string[]) => names.join(' et ')

/** « Cousin germain », « Beau-frère »… ou rien quand la langue n'a pas de mot. Aucun nom de personne. */
export function relationshipLabel(tree: TreeIndex, first: number, relationship: Relationship): string | undefined {
  const sex = tree.personOf.get(first)?.sex
  if (relationship.type === 'blood') return fullLinkLabel(tree, first, relationship.links[0])
  if (relationship.type !== 'alliance') return undefined
  const { left, right, family } = relationship.link
  if (left && right) return undefined
  if (!left && !right) return spouseLabel(isMarried(family), sex)
  const { up, down } = (left ?? right)!
  return inLawLabel(up.length, down.length, !left, sex)
}
const isMarried = ({ married, marriage, isUnmarried }: CompactFamily) => !isUnmarried && Boolean(married ?? marriage)

/** Phrase d'un lien de sang : « Jean est le cousin germain de Marie, par Pierre et Anne. » */
export function bloodSentence(tree: TreeIndex, first: number, second: number, link: BloodLink): string {
  const isDirect = link.up.length === 0 || link.down.length === 0
  const label = withArticle(linkLabel(tree, first, link), tree.personOf.get(first)?.sex)
  const by = isDirect ? '' : link.ancestors.length === 0 ? ', parents inconnus' : `, par ${listNames(link.ancestors.map((id) => nameIn(tree, id)))}`
  return `${nameIn(tree, first)} est ${label} ${ofPerson(nameIn(tree, second))}${suffixOf(link)}${by}.`
}

/** Phrase qui répond à « quel est le lien entre ces deux personnes ? ». */
export function relationshipSentence(tree: TreeIndex, first: number, second: number, relationship: Relationship): string {
  const [one, other] = [nameIn(tree, first), nameIn(tree, second)]
  if (relationship.type === 'blood') return bloodSentence(tree, first, second, relationship.links[0])
  if (relationship.type === 'same') return 'C’est la même personne.'
  if (relationship.type === 'none') return `Aucun lien connu entre ${one} et ${other}, ni par le sang, ni par un mariage.`

  const { left, right, family, spouses } = relationship.link
  const sexOf = (id: number) => tree.personOf.get(id)?.sex
  const spouse = (id: number) => spouseLabel(isMarried(family), sexOf(id)).toLowerCase()
  const label = relationshipLabel(tree, first, relationship)
  if (label) {
    const sentence = `${one} est ${withArticle(label, sexOf(first))} ${ofPerson(other)}`
    if (left) return `${sentence}, ${spouse(second)} ${ofPerson(nameIn(tree, spouses[0]))}.`
    return right ? `${sentence}, comme ${spouse(first)} ${ofPerson(nameIn(tree, spouses[1]))}.` : `${sentence}.`
  }
  // Chaque conjoint est présenté par ce qu'il est pour la personne de son côté.
  const present = (id: number, link: BloodLink, person: string) =>
    `${nameIn(tree, id)}, ${lowerFirst(linkLabel(tree, id, link))} ${ofPerson(person)}`
  return `${one} et ${other} sont liés par alliance : ${present(spouses[0], reversed(left!), one)}, et ${present(spouses[1], right!, other)}, ont formé un couple.`
}

export interface LinkFact {
  label: string
  value: string
  hint: string
}
/** Degrés et générations, à lire avec la phrase. */
export function linkFacts(link: BloodLink): LinkFact[] {
  const { up, down, ancestors } = link
  const isDirect = up.length === 0 || down.length === 0
  return [
    { label: 'Degré civil', value: formatCivil(link), hint: 'Nombre de générations en remontant jusqu’à l’ancêtre commun, puis en redescendant.' },
    { label: 'Degré canonique', value: formatCanonical(link), hint: 'Ancien droit de l’Église, celui des dispenses de mariage : la longueur de la plus longue lignée, ou des deux quand elles sont inégales.' },
    ...(isDirect ? [] : [{ label: `Générations jusqu’${ancestors.length === 1 ? 'à l’ancêtre commun' : 'aux ancêtres communs'}`, value: `${up.length} et ${down.length}`, hint: 'Pour la première personne, puis pour la seconde.' }]),
  ]
}
/** Réserves à lire avec le schéma d'un lien. */
export function linkWarnings(link: BloodLink | AllianceLink): string[] {
  const all = 'spouses' in link ? [link.left, link.right].filter((one) => one !== undefined) : [link]
  return [
    ...(all.some(({ isHalf }) => isHalf) ? ['Demi-parenté : les deux lignées viennent d’unions différentes d’un même ancêtre.'] : []),
    ...(all.some(({ kind }) => kind === 'possible') ? ['Lien à vérifier : la filiation d’une personne du chemin est incertaine, en pointillés.'] : []),
    ...(all.some(({ kind }) => kind === 'adoptive') ? ['Le chemin passe par une adoption ou une famille d’accueil, en pointillés.'] : []),
  ]
}
export const COUPLE_NOTE = 'Ces deux personnes ont aussi formé un couple.'
export const ALLIANCE_NOTE = 'Aucun lien de sang connu. C’est le lien le plus court par un mariage ou une union.'
