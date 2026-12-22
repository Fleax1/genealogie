import type { GedcomStructure } from './model.ts'
import { childOf } from './model.ts'

/** Lien entre une personne et une famille, qu'il soit noté d'un côté ou des deux. */
export interface FamilyLink {
  family: string
  individual: string
  role: 'partner' | 'child'
  /** Rôle donné par la famille. Absent si seule la personne note le lien. */
  side?: 'HUSB' | 'WIFE'
  /** Type de filiation donné par le fichier, lu par `pedigreeOf`. */
  pedigree?: string
  inFamily: boolean
  inIndividual: boolean
}

/** Filiations qui ne sont pas du sang, selon la norme. */
export const NOT_BY_BLOOD = ['ADOPTED', 'FOSTER', 'SEALING']

/**
 * Type de filiation d'un lien FAMC : celui de la norme (BIRTH, ADOPTED, FOSTER…), ou l'un de deux ajouts de l'appli.
 * RECOGNIZED : enfant reconnu, que la norme n'exprime que par « OTHER » et une phrase.
 * CHALLENGED : filiation mise en doute. Une adoption le reste, même contestée.
 */
export function pedigreeOf(link: GedcomStructure): string | undefined {
  const type = childOf(link, 'PEDI')
  const pedigree = type?.payload
  if (pedigree && NOT_BY_BLOOD.includes(pedigree)) return pedigree
  if (childOf(link, 'STAT')?.payload === 'CHALLENGED') return 'CHALLENGED'
  return pedigree === 'OTHER' && /\breconnu/i.test(childOf(type!, 'PHRASE')?.payload ?? '') ? 'RECOGNIZED' : pedigree
}

/** Range les enregistrements par identifiant. En cas de doublon, le premier l'emporte. */
export function indexRecords(records: readonly GedcomStructure[]) {
  const byId = new Map<string, GedcomStructure>()
  let duplicateIds = 0
  for (const record of records) {
    if (!record.xref) continue
    if (byId.has(record.xref)) duplicateIds++
    else byId.set(record.xref, record)
  }
  return { byId, duplicateIds }
}

/** Tous les liens de famille, une fois chacun : ceux des familles d'abord, dans l'ordre du fichier. */
export function familyLinks(byId: ReadonlyMap<string, GedcomStructure>): FamilyLink[] {
  const links = new Map<string, FamilyLink>()
  const keyOf = (family: string, individual: string, role: string) => `${family} ${role} ${individual}`
  const targets = (record: GedcomStructure, type: string) =>
    record.children.filter(({ pointer }) => pointer !== undefined && byId.get(pointer)?.tag === type)

  for (const [family, record] of byId) {
    if (record.tag !== 'FAM') continue
    for (const { tag, pointer } of targets(record, 'INDI')) {
      if (tag !== 'HUSB' && tag !== 'WIFE' && tag !== 'CHIL') continue
      const individual = pointer!
      const role = tag === 'CHIL' ? 'child' : 'partner'
      const key = keyOf(family, individual, role)
      if (links.has(key)) continue
      links.set(key, { family, individual, role, ...(tag !== 'CHIL' && { side: tag }), inFamily: true, inIndividual: false })
    }
  }
  for (const [individual, record] of byId) {
    if (record.tag !== 'INDI') continue
    for (const structure of targets(record, 'FAM')) {
      if (structure.tag !== 'FAMC' && structure.tag !== 'FAMS') continue
      const family = structure.pointer!
      const role = structure.tag === 'FAMC' ? 'child' : 'partner'
      const key = keyOf(family, individual, role)
      const link = links.get(key) ?? { family, individual, role, inFamily: false, inIndividual: true }
      link.inIndividual = true
      const pedigree = pedigreeOf(structure)
      if (pedigree && role === 'child' && !link.pedigree) link.pedigree = pedigree
      links.set(key, link)
    }
  }
  return [...links.values()]
}
