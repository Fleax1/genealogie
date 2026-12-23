import { createHash } from 'node:crypto'
import { readEditable, type EventInput } from '../../core/edit/edit.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import type { Shield } from '../../core/sharing/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import type { TreeScope } from '../trees/access.ts'
import { findRecord } from '../trees/record-store.ts'

/**
 * Numéro d'un événement, que Claude lit sur une fiche et redonne pour le corriger. Il porte une empreinte de ce qui lui a
 * été montré : un événement changé depuis ne se retrouve plus. Les événements retirés à cette connexion n'en ont pas.
 */

const PATTERN = /^(\d{1,15})-(\d{1,6})-([\w-]{8})$/
/** Le numéro de ligne change à chaque import, pas l'événement. */
const printOf = (event: GedcomStructure) => createHash('sha256').update(JSON.stringify(event, (key, value: unknown) => (key === 'line' || key === 'lineCount' ? undefined : value))).digest('base64url').slice(0, 8)

/** Lignes d'une fiche que cette connexion voit, avec leur rang dans la fiche entière. */
function shownLines(structure: GedcomStructure, recordId: number, shield: Shield | undefined): { at: number; line: GedcomStructure }[] {
  return structure.children.flatMap((child, at) => (shield ? shield.clean({ ...structure, children: [child] }, recordId).children : [child]).map((line) => ({ at, line })))
}

export function openEvents(db: AppDatabase, scope: TreeScope, shield: Shield | undefined) {
  const known = new Map<number, ReturnType<typeof shownLines>>()
  const linesOf = (recordId: number) => {
    const found = known.get(recordId)
    if (found) return found
    const structure = shield?.hidden.has(recordId) || shield?.hiddenFamilies.has(recordId) ? undefined : findRecord(db, scope, recordId)?.structure
    const lines = structure ? shownLines(structure, recordId, shield) : []
    known.set(recordId, lines)
    return lines
  }
  return {
    /** `rank` : place parmi les lignes que cette connexion voit. */
    idOf: (recordId: number, rank: number) => `${recordId}-${rank}-${printOf(linesOf(recordId)[rank]!.line)}`,
    /** undefined si l'événement n'est plus comme il a été montré. */
    find(id: string): { recordId: number; input: EventInput } | undefined {
      const [, record, rank, print] = PATTERN.exec(id) ?? []
      if (record === undefined) return undefined
      const recordId = Number(record)
      const lines = linesOf(recordId)
      const isIt = (one: (typeof lines)[number] | undefined) => one !== undefined && printOf(one.line) === print
      // Une ligne ajoutée plus haut dans la fiche a pu le décaler.
      const line = isIt(lines[Number(rank)]) ? lines[Number(rank)] : lines.find(isIt)
      const input = line && readEditable(findRecord(db, scope, recordId)!.structure).events.find(({ at }) => at === line.at)?.input
      return input && { recordId, input }
    },
    /** Numéros des événements déjà connus de cette sorte. */
    ofTag: (recordId: number, tag: string) => linesOf(recordId).flatMap(({ line }, rank) => (line.tag === tag ? [`${recordId}-${rank}-${printOf(line)}`] : [])),
  }
}
