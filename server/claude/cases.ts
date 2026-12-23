import { cluesFor, peopleOfCase, readingsOf, type Case, type Clue } from '../../core/research/cases.ts'
import type { ClaudeSource } from '../../core/proposals/claude.ts'
import { READING_RESULT_LABELS, readingTitle } from '../../core/research/journal.ts'
import { displayName } from '../../core/text/names.ts'
import type { Shield } from '../../core/sharing/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import type { TreeScope } from '../trees/access.ts'
import { readCases, readJournal } from '../trees/queries.ts'

/**
 * Dossiers d'énigme que cette connexion peut lire. Un dossier qui cite une personne masquée, ou dont un texte la nomme, ne sort
 * pas du tout : dans le doute, il est retiré.
 */
export function visibleCases(db: AppDatabase, scope: TreeScope, { tree }: ClaudeSource, shield: Shield | undefined): { shown: Case[]; withheld: number } {
  const all = readCases(db, scope)
  if (!shield) return { shown: all, withheld: 0 }
  const isSafe = (one: Case) => peopleOfCase(one).every((id) => !shield.hidden.has(id) && tree.personOf.get(id)?.isHidden !== true)
    && ![one.question, one.note, ...one.hypotheses.map(({ text }) => text), ...one.clues.flatMap(({ text, reference, link }) => [text, reference, link])].some((text) => shield.isRevealing(text))
  const shown = all.filter(isSafe)
  return { shown, withheld: all.length - shown.length }
}

/** Dossiers tels que Claude les lit. Du journal, seuls le registre, le lieu et le résultat : ni les notes, ni les cotes. */
export function describeCases(db: AppDatabase, scope: TreeScope, source: ClaudeSource, shield: Shield | undefined, isKnownAct: (id: number) => boolean, withClosed: boolean) {
  const { shown, withheld } = visibleCases(db, scope, source, shield)
  const { readings } = readJournal(db, scope)
  const person = (id: number) => {
    const one = source.tree.personOf.get(id)
    return one ? [{ id, name: displayName(one), ...(one.life && { life: one.life }) }] : []
  }
  const clueOf = ({ id, text, reference, link, actId }: Clue) => ({ clueId: id, text, ...(reference && { reference }), ...(link && { link }), ...(actId !== null && isKnownAct(actId) && { actId }) })
  const list = shown.filter(({ state }) => withClosed || state === 'open')
  return {
    cases: list.map((one) => ({
      caseId: one.id, question: one.question, state: one.state, people: one.personIds.flatMap(person), ...(one.note && { note: one.note }),
      hypotheses: one.hypotheses.map(({ id, text, personId, verdict }) => ({
        hypothesisId: id, text, ...(personId !== null && { person: person(personId)[0] }), verdict,
        cluesFor: cluesFor(one, id, 'for').map((clue) => clue.id), cluesAgainst: cluesFor(one, id, 'against').map((clue) => clue.id),
      })),
      clues: one.clues.map(clueOf),
      alreadyRead: readingsOf(one, readings).map((reading) => ({ register: readingTitle(reading), ...(reading.place && { place: reading.place }), result: READING_RESULT_LABELS[reading.result] })),
    })),
    ...(!withClosed && shown.length > list.length && { pausedOrSolved: shown.length - list.length }),
    ...(withheld > 0 && { withheld, note: 'Les dossiers retirés citent des personnes vivantes, que cette connexion ne montre pas.' }),
  }
}
