import type { CompactSign } from './compact.ts'
import { FAMILY_EVENTS, INDIVIDUAL_EVENTS } from './gedcom/project.ts'
import { childOf, VOID_POINTER, type GedcomStructure } from './gedcom/model.ts'

/**
 * Événements d'une personne qui la montrent en vie. Un métier n'en fait pas partie : il est souvent daté d'un acte
 * postérieur au décès, « en son vivant cultivateur » au mariage d'un enfant.
 */
export const LIFE_TAGS = ['CENS', 'RESI', 'CHRA', 'CONF', 'FCOM', 'BARM', 'BASM', 'GRAD', 'ORDN', 'RETI', 'EMIG', 'IMMI', 'NATU', 'WILL']

/** Rôles que seule une personne vivante peut tenir. Un père cité dans un acte peut être déjà mort. */
const LIVING_ROLES = ['WITN', 'GODP', 'CLERGY', 'OFFICIATOR']

/** Personnes présentes aux événements datés d'une fiche. `hostId` est la personne ou la famille dont c'est la fiche. */
export function presencesIn(record: GedcomStructure, hostId: number): { xref: string; sign: CompactSign }[] {
  const events = record.tag === 'FAM' ? FAMILY_EVENTS : INDIVIDUAL_EVENTS
  return record.children.flatMap((event) => {
    const date = childOf(event, 'DATE')?.payload
    if (!date || !events.has(event.tag)) return []
    return event.children.flatMap((child) => {
      const role = childOf(child, 'ROLE')?.payload
      if (child.tag !== 'ASSO' || !child.pointer || child.pointer === VOID_POINTER || !role || !LIVING_ROLES.includes(role)) return []
      return [{ xref: child.pointer, sign: { tag: event.tag, date, role, of: hostId } }]
    })
  })
}
