import { createHash } from 'node:crypto'
import { readEditable, structure, type EventInput } from '../../core/edit/edit.ts'
import { notesIn } from '../../core/edit/notes.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import type { Shield } from '../../core/sharing/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import type { TreeScope } from '../trees/access.ts'
import { openRecordReader } from '../trees/record-reader.ts'
import { findRecord } from '../trees/record-store.ts'

/**
 * Numéro d'un événement, que Claude lit sur une fiche et redonne pour le corriger. Il porte une empreinte de ce qui lui a
 * été montré : un événement changé depuis ne se retrouve plus. Les événements retirés à cette connexion n'en ont pas.
 * Une note a le sien, de la même façon : « fiche-rang-empreinte », ou « fiche-rang.rang-empreinte » si un événement la porte.
 */

const PATTERN = /^(\d{1,15})-(\d{1,6})-([\w-]{8})$/
/** Le numéro de ligne change à chaque import, pas l'événement. */
const NOTE_PATTERN = /^(\d{1,15})-(\d{1,6})(?:\.(\d{1,6}))?-([\w-]{8})$/

export interface FoundNote {
  recordId: number
  /** Événement qui la porte. null : la fiche ou l'union entière. */
  event: EventInput | null
  text: string
  /** Rang parmi les notes de même texte au même endroit. */
  copy: number
}

const printOf = (event: unknown) => createHash('sha256').update(JSON.stringify(event, (key, value: unknown) => (key === 'line' || key === 'lineCount' ? undefined : value))).digest('base64url').slice(0, 8)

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
  const reader = openRecordReader(db, scope)
  const notesOf = (parent: GedcomStructure) => notesIn(parent, (xref) => reader.find(xref)?.structure)
  const recordNotes = (recordId: number) => notesOf({ ...structure('INDI'), children: linesOf(recordId).map(({ line }) => line) })
  /** Une note et ce qui la porte. L'empreinte couvre le texte, qui peut être dans une fiche partagée. */
  const noteAt = (recordId: number, rank: number, inner: number | undefined) => {
    const line = linesOf(recordId)[rank]?.line
    // « N'a pas eu lieu » ne se modifie pas.
    if (!line || (inner !== undefined && line.tag === 'NO')) return undefined
    const list = inner === undefined ? recordNotes(recordId) : notesOf(line)
    const note = list.find(({ at }) => at === (inner ?? rank))
    return note && { text: note.text, print: printOf([line, inner, note.text]), copy: list.filter(({ at, text }) => text === note.text && at < note.at).length }
  }
  return {
    /** `inner` : rang dans l'événement qui la porte. undefined si elle ne se retire pas. */
    noteIdOf(recordId: number, rank: number, inner?: number): string | undefined {
      const note = noteAt(recordId, rank, inner)
      return note && `${recordId}-${rank}${inner === undefined ? '' : `.${inner}`}-${note.print}`
    },
    /** undefined si la note n'est plus comme elle a été montrée. */
    findNote(id: string): FoundNote | undefined {
      const [, record, first, second, print] = NOTE_PATTERN.exec(id) ?? []
      if (record === undefined) return undefined
      const [recordId, inner] = [Number(record), second === undefined ? undefined : Number(second)]
      // Une ligne ajoutée plus haut dans la fiche a pu la décaler.
      for (const rank of [Number(first), ...linesOf(recordId).keys()]) {
        const note = noteAt(recordId, rank, inner)
        if (note?.print !== print) continue
        const { text, copy } = note!
        if (inner === undefined) return { recordId, event: null, text, copy }
        const event = readEditable(findRecord(db, scope, recordId)!.structure).events.find(({ at }) => at === linesOf(recordId)[rank]!.at)?.input
        return event && { recordId, event, text, copy }
      }
      return undefined
    },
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
