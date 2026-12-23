import { isWebAddress } from '../edit/acts.ts'
import { EditError, isFields, isRank, readLine, readText } from '../edit/edit.ts'
import type { Reading } from './journal.ts'
import { ofPerson } from '../text/names.ts'
import { searchKey } from '../text/text.ts'

/**
 * Dossiers d'énigme : une question, des hypothèses, et les indices qui pèsent pour ou contre chacune. Ils sont privés, réservés
 * au propriétaire, comme le journal de recherche. Les registres déjà vus viennent de ce journal : ils ne sont pas recopiés ici.
 */

export const CASE_STATES = ['open', 'paused', 'solved'] as const
export type CaseState = (typeof CASE_STATES)[number]
export const CASE_STATE_LABELS: Record<CaseState, string> = { open: 'En cours', paused: 'En pause', solved: 'Résolue' }

export const VERDICTS = ['open', 'kept', 'dropped'] as const
export type Verdict = (typeof VERDICTS)[number]
export const VERDICT_LABELS: Record<Verdict, string> = { open: 'À l’étude', kept: 'Retenue', dropped: 'Écartée' }

export const SIDES = ['for', 'against'] as const
export type Side = (typeof SIDES)[number]
export const SIDE_LABELS: Record<Side, string> = { for: 'Pour', against: 'Contre' }

/** Numéro positif : écrit à la main. Négatif : celui de la proposition de Claude dont l'élément vient. */
export interface Hypothesis {
  id: number
  text: string
  /** Personne de l'arbre qu'elle désigne. */
  personId: number | null
  verdict: Verdict
}
export interface Weight { hypothesisId: number; side: Side }
export interface Clue {
  id: number
  text: string
  /** Où il a été lu, en toutes lettres. */
  reference: string
  link: string
  /** Acte de l'arbre qui le montre. */
  actId: number | null
  /** Au plus un poids par hypothèse. Vide : à classer. */
  weights: Weight[]
}

export interface CaseInput {
  question: string
  state: CaseState
  /** Où en est la recherche, pour la reprendre. */
  note: string
  /** Personnes de l'énigme. Une personne supprimée y reste, pour que sa remise en place retrouve tout. */
  personIds: number[]
  hypotheses: Hypothesis[]
  clues: Clue[]
}
export interface Case extends CaseInput {
  id: number
  /** Change à chaque écriture : une copie ancienne ne remplace pas une plus récente. */
  revision: number
  updatedAt: number
}

export const CASE_NOTE_MAX = 10_000
export const CASE_TEXT_MAX = 2000
export const MAX_CASE_PEOPLE = 20
export const MAX_HYPOTHESES = 30
export const MAX_CLUES = 300

export const blankCase = (): CaseInput => ({ question: '', state: 'open', note: '', personIds: [], hypotheses: [], clues: [] })
export const isFromClaude = ({ id }: { id: number }): boolean => id < 0
/** Numéro d'un élément ajouté à la main. */
export const nextId = (list: readonly { id: number }[]): number => Math.max(0, ...list.map(({ id }) => id)) + 1

export function questionAbout(name: string, wanted: readonly ('father' | 'mother')[]): string {
  if (wanted.length === 0) return ''
  return `Qui ${wanted.length > 1 ? 'sont les parents' : wanted[0] === 'father' ? 'est le père' : 'est la mère'} ${ofPerson(name)} ?`
}

// Lecture d'une saisie

const isItemId = (value: unknown): value is number => Number.isSafeInteger(value) && value !== 0
const isPerson = (value: unknown): value is number | null => value === null || isRank(value)
export const isSide = (value: unknown): value is Side => SIDES.includes(value as Side)

function readItems<T extends { id: number }>(value: unknown, max: number, read: (one: Record<string, unknown>, id: number) => T | undefined): T[] | undefined {
  if (!Array.isArray(value) || value.length > max) return undefined
  const found = value.map((one: unknown) => (isFields(one) && isItemId(one.id) ? read(one, one.id) : undefined))
  if (found.includes(undefined) || new Set(found.map((one) => one!.id)).size < found.length) return undefined
  return found as T[]
}

function readHypothesis({ text: raw, personId, verdict }: Record<string, unknown>, id: number): Hypothesis | undefined {
  const text = readText(raw, CASE_TEXT_MAX)?.trim()
  if (text === undefined || !isPerson(personId) || !VERDICTS.includes(verdict as Verdict)) return undefined
  return { id, text, personId, verdict: verdict as Verdict }
}
function readClue({ text: raw, reference: rawReference, link: rawLink, actId, weights: list }: Record<string, unknown>, id: number): Clue | undefined {
  const [text, reference, link] = [readText(raw, CASE_TEXT_MAX)?.trim(), readLine(rawReference), readLine(rawLink)]
  if (text === undefined || reference === undefined || link === undefined || !isPerson(actId) || !Array.isArray(list)) return undefined
  const weights = new Map<number, Weight>()
  for (const one of list as unknown[]) {
    if (!isFields(one) || !isItemId(one.hypothesisId) || !isSide(one.side)) return undefined
    if (!weights.has(one.hypothesisId)) weights.set(one.hypothesisId, { hypothesisId: one.hypothesisId, side: one.side })
  }
  return { id, text, reference, link, actId, weights: [...weights.values()] }
}

/** undefined si la demande n'a pas la bonne forme. `caseProblem` dit ensuite si elle est complète. */
export function readCase(value: unknown): CaseInput | undefined {
  if (!isFields(value)) return undefined
  const { state, personIds } = value
  const [question, note] = [readLine(value.question), readText(value.note, CASE_NOTE_MAX)?.trim()]
  const [hypotheses, clues] = [readItems(value.hypotheses, MAX_HYPOTHESES, readHypothesis), readItems(value.clues, MAX_CLUES, readClue)]
  if (question === undefined || note === undefined || !hypotheses || !clues || !CASE_STATES.includes(state as CaseState)) return undefined
  if (!Array.isArray(personIds) || personIds.length > MAX_CASE_PEOPLE || !personIds.every(isRank)) return undefined
  const known = new Set(hypotheses.map(({ id }) => id))
  return {
    question, note, state: state as CaseState, personIds: [...new Set(personIds)], hypotheses,
    clues: clues.map((clue) => ({ ...clue, weights: clue.weights.filter(({ hypothesisId }) => known.has(hypothesisId)) })),
  }
}

/** Ce qui manque pour enregistrer, prêt à afficher. */
export function caseProblem({ question, hypotheses, clues }: CaseInput): string | undefined {
  if (question.trim() === '') return 'Écris la question à résoudre.'
  if (hypotheses.some(({ text, personId }) => text.trim() === '' && personId === null)) return 'Écris l’hypothèse, ou choisis une personne de l’arbre.'
  if (clues.some(({ text }) => text.trim() === '')) return 'Écris ce que dit cet indice.'
  if (clues.some(({ link }) => link.trim() !== '' && !isWebAddress(link.trim()))) return 'Le lien doit commencer par https:// ou http://.'
  return undefined
}

// Lecture d'un dossier

export const cluesFor = ({ clues }: Pick<CaseInput, 'clues'>, hypothesisId: number, side: Side): Clue[] =>
  clues.filter(({ weights }) => weights.some((one) => one.hypothesisId === hypothesisId && one.side === side))
/** Indices encore sans effet sur une hypothèse. */
export const looseClues = ({ clues }: Pick<CaseInput, 'clues'>): Clue[] => clues.filter(({ weights }) => weights.length === 0)

/** Personnes du dossier et de ses hypothèses. */
export const peopleOfCase = ({ personIds, hypotheses }: Pick<CaseInput, 'personIds' | 'hypotheses'>): number[] =>
  [...new Set([...personIds, ...hypotheses.flatMap(({ personId }) => personId ?? [])])]

/** Registres du journal lus pour ces personnes. Une lecture faite pour toute la famille n'est rattachée à aucun dossier. */
export function readingsOf(one: Pick<CaseInput, 'personIds' | 'hypotheses'>, readings: readonly Reading[]): Reading[] {
  const people = new Set(peopleOfCase(one))
  return readings.filter(({ personIds }) => personIds.some((id) => people.has(id)))
}

// Changements

export const withoutHypothesis = <T extends CaseInput>(one: T, id: number): T => ({
  ...one, hypotheses: one.hypotheses.filter((hypothesis) => hypothesis.id !== id),
  clues: one.clues.map((clue) => ({ ...clue, weights: clue.weights.filter(({ hypothesisId }) => hypothesisId !== id) })),
})

/** Le dossier avec une hypothèse proposée par Claude. Lève une EditError s'il la contient déjà. */
export function addHypothesis<T extends CaseInput>(one: T, proposalId: number, { text, personId }: Pick<Hypothesis, 'text' | 'personId'>): T {
  if (one.hypotheses.some((known) => known.personId === personId && searchKey(known.text) === searchKey(text))) throw new EditError('Cette hypothèse est déjà dans le dossier.')
  if (one.hypotheses.length >= MAX_HYPOTHESES) throw new EditError(`Un dossier porte ${MAX_HYPOTHESES} hypothèses au plus.`)
  return { ...one, hypotheses: [...one.hypotheses, { id: -proposalId, text, personId, verdict: 'open' }] }
}
/** Le dossier avec un indice proposé par Claude. */
export function addClue<T extends CaseInput>(one: T, proposalId: number, clue: Omit<Clue, 'id'>): T {
  if (one.clues.some(({ text }) => searchKey(text) === searchKey(clue.text))) throw new EditError('Cet indice est déjà dans le dossier.')
  if (one.clues.length >= MAX_CLUES) throw new EditError(`Un dossier porte ${MAX_CLUES} indices au plus.`)
  if (!clue.weights.every(({ hypothesisId }) => one.hypotheses.some(({ id }) => id === hypothesisId))) throw new EditError('Une hypothèse citée n’est plus dans ce dossier.')
  const { text, reference, link, actId, weights } = clue
  return { ...one, clues: [...one.clues, { id: -proposalId, text, reference, link, actId, weights }] }
}
