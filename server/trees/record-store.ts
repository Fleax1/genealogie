import { and, asc, eq, gt, inArray, max, sql } from 'drizzle-orm'
import { indexTree } from '../../core/tree/compact.ts'
import { familyLinks, pedigreeOf, type FamilyLink } from '../../core/gedcom/family-links.ts'
import { childOf, type GedcomStructure } from '../../core/gedcom/model.ts'
import { livingPeople } from '../../core/tree/privacy.ts'
import type { ActStore } from '../../core/edit/act-entry.ts'
import type { CopyTarget } from '../../core/merge/copy-people.ts'
import type { AppDatabase } from '../db/database.ts'
import { familyMembers, records } from '../db/schema.ts'
import { findPhoto } from './photos.ts'
import type { TreeScope } from './access.ts'
import { readFullTree } from './person-queries.ts'
import { today } from './shields.ts'

/** Lectures dont une modification de la famille a besoin. L'écriture est dans writer.ts. */

export type Reader = Pick<AppDatabase, 'select' | 'get'>

export const findRecord = (tx: Reader, { treeId }: TreeScope, id: number) =>
  tx.select().from(records).where(and(eq(records.treeId, treeId), eq(records.id, id))).get()

/** Un identifiant en double désigne la première fiche, comme à l'import. */
export const findXref = (tx: Reader, { treeId }: TreeScope, xref: string) =>
  tx.select({ id: records.id, kind: records.kind }).from(records)
    .where(and(eq(records.treeId, treeId), eq(records.xref, xref))).orderBy(asc(records.position)).limit(1).get()

/** Dépôts d'archives de l'arbre. */
export const readRepositories = (tx: Pick<AppDatabase, 'select'>, { treeId }: TreeScope) =>
  tx.select({ xref: records.xref, structure: records.structure }).from(records)
    .where(and(eq(records.treeId, treeId), eq(records.kind, 'REPO'))).orderBy(asc(records.position)).all()
    .flatMap(({ xref, structure }) => (xref === null ? [] : [{ xref, name: childOf(structure, 'NAME')?.payload?.trim() ?? '' }]))

export function openRecordStore(tx: Reader, scope: TreeScope): ActStore & CopyTarget {
  const { treeId } = scope
  const idOf = (xref: string) => findXref(tx, scope, xref)?.id
  /** « N » pour les fiches nées dans l'appli : le logiciel d'origine ne donnera pas le même identifiant à quelqu'un d'autre. */
  const freeXref = (kind: string, id: number) => {
    const base = `N${kind[0]}${id}`
    for (let rank = 1; ; rank++) {
      const xref = `@${rank === 1 ? base : `${base}X${rank}`}@`
      if (idOf(xref) === undefined) return xref
    }
  }
  // SQLite ne redonne jamais un numéro déjà servi : celui d'une fiche supprimée reste libre pour son retour.
  let last: number | undefined
  let living: ReadonlySet<number> | undefined
  return {
    read: (id) => findRecord(tx, scope, id)?.structure,
    idOf,
    reserve(kind) {
      last ??= tx.get<{ seq: number } | undefined>(sql`SELECT seq FROM sqlite_sequence WHERE name = 'records'`)?.seq ?? 0
      last++
      return { id: last, xref: freeXref(kind, last) }
    },
    freeXref,
    members: (familyId) =>
      tx.select({ id: familyMembers.individualId, role: familyMembers.role }).from(familyMembers)
        .where(and(eq(familyMembers.treeId, treeId), eq(familyMembers.familyId, familyId))).orderBy(asc(familyMembers.position)).all(),
    familiesOf: (personId) =>
      tx.select({ id: familyMembers.familyId, role: familyMembers.role }).from(familyMembers)
        .where(and(eq(familyMembers.treeId, treeId), eq(familyMembers.individualId, personId))).orderBy(asc(familyMembers.position)).all(),
    citing: (xref) =>
      tx.select({ id: records.id }).from(records)
        .where(and(eq(records.treeId, treeId), sql`instr(${records.structure}, ${`"pointer":${JSON.stringify(xref)}`}) > 0`))
        .orderBy(asc(records.position)).all().map(({ id }) => id),
    ofKind: (tag) =>
      tx.select({ id: records.id, structure: records.structure }).from(records)
        .where(and(eq(records.treeId, treeId), eq(records.kind, tag))).orderBy(asc(records.position)).all(),
    repositories: () => readRepositories(tx, scope),
    photoOf: (xref) => findPhoto(tx, scope, xref),
    isLiving(personId) {
      living ??= livingPeople(indexTree(readFullTree(tx, scope)!), today())
      return living.has(personId)
    },
  }
}

/** Ce qui, dans une fiche, relie une personne à une famille. Deux fiches de même empreinte donnent les mêmes liens. */
export const linkPrint = (structure: GedcomStructure | null) =>
  JSON.stringify([structure?.xref, ...(structure?.children ?? []).flatMap((child) =>
    (['HUSB', 'WIFE', 'CHIL', 'FAMC', 'FAMS'].includes(child.tag) ? [[child.tag, child.pointer, child.tag === 'FAMC' && pedigreeOf(child)]] : []))])

/** Liens d'une famille, dans l'ordre d'un import. `alsoIn` : personnes qui peuvent être seules à noter le lien. */
export function readFamilyLinks(tx: Reader, { treeId }: TreeScope, familyId: number, alsoIn: readonly number[]): (Omit<FamilyLink, 'individual'> & { individualId: number })[] {
  const family = tx.select().from(records).where(and(eq(records.treeId, treeId), eq(records.id, familyId))).get()
  if (family?.xref == null) return []
  const cited = family.structure.children.flatMap(({ pointer }) => pointer ?? [])
  const isPerson = and(eq(records.treeId, treeId), eq(records.kind, 'INDI'))
  const people = [
    ...tx.select().from(records).where(and(isPerson, inArray(records.xref, cited))).all(),
    ...tx.select().from(records).where(and(isPerson, inArray(records.id, [...alsoIn]))).all(),
  ].sort((a, b) => a.position - b.position)
  const byId = new Map<string, GedcomStructure>([[family.xref, family.structure]])
  const ids = new Map<string, number>()
  for (const { id, xref, structure } of people) {
    if (xref === null || ids.has(xref)) continue
    ids.set(xref, id)
    byId.set(xref, structure)
  }
  return familyLinks(byId).flatMap(({ individual, ...link }) => (link.family === family.xref ? [{ ...link, individualId: ids.get(individual)! }] : []))
}

/** Rang où placer les liens d'une famille : juste avant ceux de la suivante dans le fichier. */
export function memberRank(tx: Reader, { treeId }: TreeScope, familyId: number): number {
  const own = tx.select({ position: records.position }).from(records).where(and(eq(records.treeId, treeId), eq(records.id, familyId))).get()!
  const next = tx.select({ position: familyMembers.position }).from(records)
    .innerJoin(familyMembers, and(eq(familyMembers.treeId, records.treeId), eq(familyMembers.familyId, records.id)))
    .where(and(eq(records.treeId, treeId), eq(records.kind, 'FAM'), gt(records.position, own.position)))
    .orderBy(asc(records.position), asc(familyMembers.position)).limit(1).get()
  if (next) return next.position
  return (tx.select({ last: max(familyMembers.position) }).from(familyMembers).where(eq(familyMembers.treeId, treeId)).get()?.last ?? -1) + 1
}
