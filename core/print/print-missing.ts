import { ancestorsOf, directAncestors, formatSosa } from '../tree/ancestors.ts'
import { assess, FIELD_LABELS, isSought } from '../research/missing.ts'
import { listMissing, statusDetail } from '../research/missing-list.ts'
import { displayName } from '../text/names.ts'
import { formatNumber, plural } from '../text/numbers.ts'
import { PERIOD_FIELDS, searchPeriods, type PeriodField } from '../tree/periods.ts'
import { describeAncestors, describeMissing, describePeople } from './print-selection.ts'
import type { PrintInput } from './print-sheet.ts'
import { breakable, PrintError, type MissingSubject, type PrintedDocument, type PrintedGap } from './print.ts'
import { buildSearchIndex } from '../tree/search.ts'
import { communeOf } from '../statistics/statistics.ts'

/** Un tableau plus long demanderait trop de mémoire au serveur, et personne ne l'emporterait aux archives. */
export const MAX_ROWS = 2000

/** Huit colonnes laissent peu de place à un mot. */
const NARROW_WORD = 14

export interface WholeTreeSetup {
  /** Jour julien. */
  today: number
  /** Nom de l'arbre. */
  name: string
}

/** Tableau des informations manquantes, avec les règles et les filtres de l'onglet « Lacunes ». */
export function prepareMissing({ tree, rootId, contents }: PrintInput, { filter, sort, fields, kept, isSought: isSoughtOnly }: MissingSubject, { today, name }: WholeTreeSetup, max = MAX_ROWS): PrintedDocument {
  const statusesOf = assess(tree, today)
  const search = searchPeriods(tree, today)
  const ancestors = rootId === null ? undefined : ancestorsOf(tree, rootId)
  const shown = kept && ancestors ? directAncestors(ancestors, kept) : undefined
  const everyone = listMissing({ tree, index: buildSearchIndex(tree.people), statusesOf, isKept: shown && ((id) => shown.has(id)) }, filter, sort)
  if (everyone.length === 0) throw new PrintError('Personne ne correspond à ces filtres.')
  const ids = isSoughtOnly ? everyone.filter((id) => fields.some((field) => isSought(statusesOf(id)[field].state))) : everyone
  if (ids.length === 0) throw new PrintError('Rien ne manque dans ces colonnes, pour ces personnes.')
  if (ids.length > max) throw new PrintError(`Ce tableau compterait ${plural(ids.length, 'ligne')}. Filtre l’onglet « Lacunes » : ${formatNumber(max)} personnes au plus.`)

  const rows = ids.map((id) => {
    const [person, statuses] = [tree.personOf.get(id), statusesOf(id)]
    const periods = search(id, statuses)
    const sosa = contents.includes('sosa') ? formatSosa(ancestors?.numbers.get(id)) : ''
    return {
      name: breakable(displayName(person)), ...(person?.life && { life: person.life }), ...(sosa && { sosa }),
      cells: fields.map((field): PrintedGap => {
        const status = statuses[field]
        // Un tableau ne donne que les communes : le lieu entier est sur la fiche.
        const text = field === 'places' ? [...new Set(status.text?.split(' · ').map(communeOf))].join(' · ') : status.text
        const note = isSought(status.state) ? statusDetail(status) : status.state === 'complete' ? status.via : undefined
        const period = isSought(status.state) && PERIOD_FIELDS.includes(field as PeriodField) ? periods[field as PeriodField]?.text : undefined
        return { state: status.state, ...(text && { text: breakable(text, NARROW_WORD) }), ...(note && { note: breakable(note, NARROW_WORD) }), ...(period && { period }) }
      }),
    }
  })
  return {
    kind: 'missing', title: 'Informations manquantes', subtitle: breakable(name), sources: [], images: [], rows,
    details: [
      describePeople(plural(ids.length, 'personne'), [...describeAncestors(shown && kept), ...describeMissing(filter)]),
      ...(isSoughtOnly ? ['Seulement les personnes à qui il manque quelque chose dans ces colonnes.'] : []),
    ].map((text) => breakable(text)),
    columns: fields.map((field, index) => ({ label: FIELD_LABELS[field], count: rows.filter(({ cells }) => isSought(cells[index]!.state)).length })),
  }
}
