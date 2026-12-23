import type { CompactSign } from './compact.ts'
import { FAMILY_EVENTS, INDIVIDUAL_EVENTS } from '../gedcom/project.ts'
import { childOf, VOID_POINTER, type GedcomStructure } from '../gedcom/model.ts'

/**
 * Événements d'une personne qui la montrent en vie. Un métier n'en fait pas partie : il est souvent daté d'un acte
 * postérieur au décès, « en son vivant cultivateur » au mariage d'un enfant.
 */
export const LIFE_TAGS = ['CENS', 'RESI', 'CHRA', 'CONF', 'FCOM', 'BARM', 'BASM', 'GRAD', 'ORDN', 'RETI', 'EMIG', 'IMMI', 'NATU', 'WILL']

/** Rôles que seule une personne vivante peut tenir. Un père cité dans un acte peut être déjà mort. */
const LIVING_ROLES = ['WITN', 'GODP', 'CLERGY', 'OFFICIATOR']

/** Ligne propre à l'application, sous une personne citée par un acte : « ALIVE » ou « DEAD » à la date de l'événement. */
export const LIFE_TAG = '_LIFE'

export function readLife(associate: GedcomStructure): 'alive' | 'dead' | undefined {
  const life = childOf(associate, LIFE_TAG)?.payload
  return life === 'ALIVE' ? 'alive' : life === 'DEAD' ? 'dead' : undefined
}

/** Personnes que les événements datés d'une fiche montrent en vie, ou disent décédées. `hostId` est la personne ou la famille dont c'est la fiche. */
export function presencesIn(record: GedcomStructure, hostId: number): { xref: string; sign: CompactSign; isDead?: true }[] {
  const events = record.tag === 'FAM' ? FAMILY_EVENTS : INDIVIDUAL_EVENTS
  return record.children.flatMap((event) => {
    const date = childOf(event, 'DATE')?.payload
    if (!date || !events.has(event.tag)) return []
    return event.children.flatMap((child) => {
      const role = childOf(child, 'ROLE')?.payload
      const life = readLife(child)
      if (child.tag !== 'ASSO' || !child.pointer || child.pointer === VOID_POINTER || !role) return []
      if (!life && !LIVING_ROLES.includes(role)) return []
      return [{ xref: child.pointer, sign: { tag: event.tag, date, role, of: hostId }, ...(life === 'dead' && { isDead: true as const }) }]
    })
  })
}
