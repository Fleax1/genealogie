import type { ActEdit, ActEntry, CitedPerson } from '../../core/edit/act-entry.ts'
import { blankAct } from '../../core/edit/acts.ts'

const nothing = { date: '', place: '' }

/** Saisie d'un acte qui concerne une personne de l'arbre. */
export const actEntry = (personId: number, event: Partial<ActEntry['event']>, change: Partial<ActEntry> = {}): ActEdit => ({
  kind: 'enter',
  entry: {
    actId: null, fields: blankAct(), other: nothing, people: [{ who: { id: personId }, job: '' }], familyId: null, cited: [], quality: '3', ...change,
    event: { tag: 'BIRT', type: '', ...nothing, at: null, mode: 'cite', ...event },
  },
})
export const cited = (who: CitedPerson['who'], role: CitedPerson['role'], change: Partial<CitedPerson> = {}): CitedPerson =>
  ({ who, role, of: 0, life: '', job: '', words: '', ...change })
export const someone = (given: string, surname = 'Témoin') =>
  ({ person: { given, surname, sex: '', birth: nothing, isDead: false, death: nothing } })
