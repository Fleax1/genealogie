/** Mots de parenté des proches dessinés autour d'une personne. */

type Words = readonly [male: string, female: string, unknown: string]
const pick = (sex: string | undefined, [male, female, unknown]: Words) => (sex === 'M' ? male : sex === 'F' ? female : unknown)

/** « Arrière-arrière-grand-père » : la majuscule reste au début. */
const withGreats = (count: number, word: string) =>
  count <= 0 ? word : `Arrière-${'arrière-'.repeat(count - 1)}${word.toLowerCase()}`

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
