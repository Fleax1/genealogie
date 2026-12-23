import type { ActEntry, CitedPerson, CitedRole, Life } from './act-entry.ts'
import { isCoupleAct, planEvent, type EventPlan, type KnownEvent } from './acts.ts'
import { relativesOf, type TreeIndex } from '../tree/compact.ts'
import { formatDate } from '../dates/date-format.ts'
import { readDateInput } from '../dates/date-input.ts'
import { searchKey } from '../text/text.ts'

/** Formulaire de saisie d'un acte : ce que l'écran prépare avant de l'envoyer. */

export const ROLE_LABELS: Record<CitedRole, string> = {
  father: 'Père', mother: 'Mère', spouse: 'Conjoint', witness: 'Témoin', godfather: 'Parrain', godmother: 'Marraine', declarant: 'Déclarant', officiant: 'Officiant', other: 'Autre rôle',
}
/** « absent » : l'acte ne parle pas de cette personne. « cited » : il la nomme, sans dire si elle vit. */
export type CitedState = 'absent' | 'cited' | 'alive' | 'dead'
export const STATE_LABELS: Record<CitedState, string> = { absent: 'Pas cité', cited: 'Cité, sans précision', alive: 'Cité, vivant', dead: 'Cité, décédé' }

export interface CitedRow {
  key: number
  role: CitedRole
  of: number
  who?: CitedPerson['who'] | undefined
  state: CitedState
  job: string
  words: string
  /** Ligne « père » ou « mère » toujours proposée. */
  isParent: boolean
}

const PARENT_TAGS = ['BIRT', 'CHR', 'MARR', 'DEAT', 'BURI', 'MARB', 'MARC']
/** Actes qui nomment d'habitude les parents. */
export const citesParents = (tag: string) => PARENT_TAGS.includes(tag)

/** Les deux parents à chercher dans l'acte, déjà remplis s'ils sont dans l'arbre. Rien n'est coché d'avance. */
export function parentRows(tree: TreeIndex, personId: number | undefined, of: number, nextKey: () => number): CitedRow[] {
  const known = personId === undefined ? [] : (relativesOf(tree, personId).parents[0]?.people ?? [])
  const father = known.find(({ sex }) => sex === 'M') ?? known.find(({ sex }) => sex !== 'F')
  const mother = known.find((one) => one !== father && one.sex === 'F') ?? known.find((one) => one !== father)
  return ([['father', father], ['mother', mother]] as const).map(([role, person]) =>
    ({ key: nextKey(), role, of, ...(person && { who: { id: person.id } }), state: 'absent', job: '', words: '', isParent: true }))
}

/** Personnes que l'acte cite vraiment. */
export const citedFrom = (rows: readonly CitedRow[]): CitedPerson[] =>
  rows.flatMap(({ who, role, of, state, job, words }) =>
    (who && state !== 'absent' ? [{ who, role, of, life: (state === 'cited' ? '' : state) as Life, job, words }] : []))

/** Ce que l'acte peut faire à un fait déjà connu. Le premier choix est celui que l'appli propose. */
export interface PlanChoice {
  plan: EventPlan
  label: string
}
export function planChoices(known: readonly KnownEvent[], event: Pick<ActEntry['event'], 'tag' | 'type' | 'date'>): PlanChoice[] {
  const same = known.filter(({ input }) => input.tag === event.tag && (event.tag !== 'EVEN' || searchKey(input.type) === searchKey(event.type)))
  if (same.length === 0) return []
  const best = planEvent(known, event)
  const nameOf = ({ input: { date, place } }: KnownEvent) => {
    const read = date === '' ? undefined : readDateInput(date)
    return [read === undefined ? date : formatDate(read), place].filter(Boolean).join(', ') || 'sans date ni lieu'
  }
  const choices: PlanChoice[] = [
    ...same.flatMap((one): PlanChoice[] => [
      { plan: { at: one.at, mode: 'cite' }, label: `Garder « ${nameOf(one)} », et citer l’acte` },
      { plan: { at: one.at, mode: 'correct' }, label: `Corriger « ${nameOf(one)} » d’après l’acte` },
    ]),
    { plan: { at: null, mode: 'cite' }, label: 'Ajouter à part, comme autre version' },
  ]
  const isBest = ({ plan }: PlanChoice) => plan.at === best.at && plan.mode === best.mode
  return [...choices.filter(isBest), ...choices.filter((one) => !isBest(one))]
}

/** Union connue de ces deux personnes. */
export function unionOf(tree: TreeIndex, people: readonly (number | undefined)[]): number | null {
  const [first, second] = people
  if (first === undefined || second === undefined) return null
  return (tree.unions.get(first) ?? []).find(({ partners }) => partners.includes(second))?.id ?? null
}

/** Conjoint proposé pour un acte de couple : le seul connu. */
export function onlyPartner(tree: TreeIndex, personId: number, tag: string): number | undefined {
  if (!isCoupleAct(tag)) return undefined
  const partners = (tree.unions.get(personId) ?? []).flatMap((union) => union.partners.filter((id) => id !== personId))
  return partners.length === 1 ? partners[0] : undefined
}

/** « jean paul témoin » : le dernier mot est le nom de famille, sauf si des mots sont en capitales. */
export function splitName(text: string): { given: string; surname: string } {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const isUpper = (word: string) => word.length > 1 && word === word.toLocaleUpperCase('fr') && word !== word.toLocaleLowerCase('fr')
  if (words.some(isUpper) && !words.every(isUpper)) return { given: words.filter((word) => !isUpper(word)).join(' '), surname: words.filter(isUpper).join(' ') }
  return words.length < 2 ? { given: words.join(' '), surname: '' } : { given: words.slice(0, -1).join(' '), surname: words.at(-1)! }
}
