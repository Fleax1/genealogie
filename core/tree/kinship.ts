import { displayName } from '../text/names.ts'

/** Mots de parenté : proches d'une personne, puis lien entre deux personnes quelconques. */

type Words = readonly [male: string, female: string, unknown: string]
const pick = (sex: string | undefined, [male, female, unknown]: Words) => (sex === 'M' ? male : sex === 'F' ? female : unknown)

/** « Arrière-arrière-grand-père » : la majuscule reste au début. */
const withGreats = (count: number, word: string) =>
  count <= 0 ? word : word.split(' ou ').map((one, index) => `${index === 0 ? 'A' : 'a'}rrière-${'arrière-'.repeat(count - 1)}${one.toLowerCase()}`).join(' ou ')

const PARENT: Words = ['Père', 'Mère', 'Parent']
const GRANDPARENT: Words = ['Grand-père', 'Grand-mère', 'Grand-parent']
const SIBLING: Words = ['Frère', 'Sœur', 'Frère ou sœur']
const HALF_SIBLING: Words = ['Demi-frère', 'Demi-sœur', 'Demi-frère ou demi-sœur']
const UNCLE: Words = ['Oncle', 'Tante', 'Oncle ou tante']
const GREAT_UNCLE: Words = ['Grand-oncle', 'Grand-tante', 'Grand-oncle ou grand-tante']
const CHILD: Words = ['Fils', 'Fille', 'Enfant']
const GRANDCHILD: Words = ['Petit-fils', 'Petite-fille', 'Petit-enfant']
const PARTNER: Words = ['Mari ou conjoint', 'Femme ou conjointe', 'Conjoint']
const DESCENDANT_PARTNER: Words = ['Conjoint d’un descendant', 'Conjointe d’un descendant', 'Conjoint d’un descendant']

export const ancestorLabel = (level: number, sex?: string) =>
  level === 1 ? pick(sex, PARENT) : withGreats(level - 2, pick(sex, GRANDPARENT))
/** Frère ou sœur d'un ascendant du niveau donné, 0 étant la personne elle-même. */
export const siblingLabel = (level: number, sex?: string) =>
  level === 0 ? pick(sex, SIBLING) : level === 1 ? pick(sex, UNCLE) : withGreats(level - 2, pick(sex, GREAT_UNCLE))
export const halfSiblingLabel = (sex?: string) => pick(sex, HALF_SIBLING)
export const descendantLabel = (level: number, sex?: string) =>
  level === 1 ? pick(sex, CHILD) : withGreats(level - 2, pick(sex, GRANDCHILD))
export const partnerLabel = (sex?: string) => pick(sex, PARTNER)
export const descendantPartnerLabel = (sex?: string) => pick(sex, DESCENDANT_PARTNER)
export const otherPartnerLabel = (parentSex?: string) =>
  `Autre conjoint ${pick(parentSex, ['du père', 'de la mère', 'd’un parent'])}`

const NEPHEW: Words = ['Neveu', 'Nièce', 'Neveu ou nièce']
const GREAT_NEPHEW: Words = ['Petit-neveu', 'Petite-nièce', 'Petit-neveu ou petite-nièce']
/** Descendant d'un frère ou d'une sœur, 1 pour un neveu. */
const nephewLabel = (level: number, sex?: string) => (level === 1 ? pick(sex, NEPHEW) : withGreats(level - 2, pick(sex, GREAT_NEPHEW)))

const COUSINS: Record<number, Words> = {
  2: ['Cousin germain', 'Cousine germaine', 'Cousin germain ou cousine germaine'],
  3: ['Cousin issu de germain', 'Cousine issue de germain', 'Cousin issu de germain ou cousine issue de germain'],
  4: ['Cousin issu d’issu de germain', 'Cousine issue d’issu de germain', 'Cousin issu d’issu de germain ou cousine issue d’issu de germain'],
}
const FAR_COUSIN: Words = ['Cousin éloigné', 'Cousine éloignée', 'Cousin éloigné ou cousine éloignée']
const BRETON = ' à la mode de Bretagne'

/**
 * Ce qu'une personne est pour une autre. `up` et `down` sont leurs nombres de générations jusqu'à l'ancêtre commun.
 * « Petit-cousin » est évité : il désigne des liens différents selon les auteurs.
 */
export function bloodLabel(up: number, down: number, sex?: string, isHalf = false): string {
  if (up === 0) return ancestorLabel(down, sex)
  if (down === 0) return descendantLabel(up, sex)
  if (up === 1) return down === 1 && isHalf ? halfSiblingLabel(sex) : siblingLabel(down - 1, sex)
  if (down === 1) return nephewLabel(up - 1, sex)
  if (up === down) return pick(sex, COUSINS[up] ?? FAR_COUSIN)
  if (up === 2) return siblingLabel(down - 2, sex) + BRETON
  if (down === 2) return nephewLabel(up - 2, sex) + BRETON
  return pick(sex, FAR_COUSIN)
}

const HUSBAND: Words = ['Mari', 'Femme', 'Conjoint']
const COMPANION: Words = ['Conjoint', 'Conjointe', 'Conjoint']
export const spouseLabel = (isMarried: boolean, sex?: string) => pick(sex, isMarried ? HUSBAND : COMPANION)

const PARENT_IN_LAW: Words = ['Beau-père', 'Belle-mère', 'Beau-parent']
const SIBLING_IN_LAW: Words = ['Beau-frère', 'Belle-sœur', 'Beau-frère ou belle-sœur']
const CHILD_IN_LAW: Words = ['Gendre', 'Belle-fille', 'Gendre ou belle-fille']
const STEP_CHILD: Words = ['Beau-fils', 'Belle-fille', 'Beau-fils ou belle-fille']

/**
 * Lien par un mariage. `up` et `down` situent le conjoint face à l'autre personne, ou la personne face au conjoint de l'autre.
 * `isSpouse` : c'est la personne elle-même qui est mariée, pas celle à qui on la compare.
 */
export function inLawLabel(up: number, down: number, isSpouse: boolean, sex?: string): string {
  if (up === 0 && down === 1) return pick(sex, PARENT_IN_LAW)
  if (up === 1 && down === 0) return pick(sex, isSpouse ? CHILD_IN_LAW : STEP_CHILD)
  if (up === 1 && down === 1) return pick(sex, SIBLING_IN_LAW)
  return `${bloodLabel(up, down, sex)} par alliance`
}

/** Sous un enfant adopté : « par adoption » chez qui l'adopte, « adopté par Paul Fictif » chez l'autre parent. */
export function adoptedLabel(sex: string | undefined, adopters: readonly { id: number; given: string; surname: string }[] | undefined, parentId: number): string | undefined {
  if (!adopters) return undefined
  if (adopters.length === 0 || adopters.some(({ id }) => id === parentId)) return 'par adoption'
  return `${pick(sex, ['adopté', 'adoptée', 'adopté(e)'])} par ${adopters.map(displayName).join(' et ')}`
}

export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
/** « le cousin germain », « l’oncle ou la tante ». */
export const withArticle = (label: string, sex?: string) =>
  lowerFirst(label)
    .split(' ou ')
    .map((word, index) => (/^[aeiouâéèêœ]/.test(word) ? `l’${word}` : `${sex === 'F' || (sex !== 'M' && index === 1) ? 'la' : 'le'} ${word}`))
    .join(' ou ')
