import type { GedcomStructure } from '../gedcom/model.ts'
import { noteText } from '../tree/person-details.ts'
import { readText } from './edit.ts'

/** Une note telle qu'elle se lit : propre à une ligne, mise en forme, ou partagée entre plusieurs fiches. */
export interface ShownNote {
  /** Rang parmi les lignes qui la portent. */
  at: number
  text: string
  /** Identifiant de la note partagée. */
  shared?: string
}

/** Notes d'une fiche ou d'un événement. Leur texte est celui qui est montré, sans les caractères que la norme interdit. */
export function notesIn(parent: GedcomStructure, find: (xref: string) => GedcomStructure | undefined): ShownNote[] {
  return parent.children.flatMap((child, at) => {
    const shared = child.tag === 'SNOTE' && child.pointer !== undefined ? child.pointer : undefined
    const target = shared === undefined ? undefined : find(shared)
    const note = child.tag === 'NOTE' ? child : target?.tag === 'SNOTE' ? target : undefined
    const text = note && readText(noteText(note), Infinity)
    return text ? [{ at, text, ...(shared !== undefined && { shared }) }] : []
  })
}
