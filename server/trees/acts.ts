import { and, asc, eq, inArray, or, sql } from 'drizzle-orm'
import type { ActDetails, ActFact, ActList } from '../../core/edit/acts.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { citedFacts, describeAct } from '../../core/tree/person-details.ts'
import type { AppDatabase } from '../db/database.ts'
import { familyMembers, records } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { revisionOf } from './history.ts'
import { openRecordReader } from './record-reader.ts'
import { readRepositories } from './record-store.ts'

/** Lecture des actes d'un arbre. Ils citent tout le monde, personnes vivantes comprises : l'API ne les donne qu'à qui les voit. */

const cites = sql`instr(${records.structure}, '"tag":"SOUR"') > 0`

function countSources(structure: GedcomStructure, found: Set<string>): Set<string> {
  for (const child of structure.children) {
    if (child.tag === 'SOUR' && child.pointer !== undefined) found.add(child.pointer)
    countSources(child, found)
  }
  return found
}

export function readActs(db: AppDatabase, scope: TreeScope): ActList {
  return db.transaction((tx) => {
    const { treeId } = scope
    const citedBy = new Map<string, number>()
    const hosts = tx.select({ structure: records.structure }).from(records).where(and(eq(records.treeId, treeId), inArray(records.kind, ['INDI', 'FAM']), cites))
    for (const { structure } of hosts.all()) for (const xref of countSources(structure, new Set())) citedBy.set(xref, (citedBy.get(xref) ?? 0) + 1)

    const reader = openRecordReader(tx, scope)
    const rows = tx.select({ id: records.id, xref: records.xref, structure: records.structure }).from(records)
      .where(and(eq(records.treeId, treeId), eq(records.kind, 'SOUR'))).orderBy(asc(records.position)).all()
    const seen = new Set<string>()
    const acts = rows.flatMap(({ id, xref, structure }) => {
      // Sans identifiant, ou avec celui d'une autre, une source ne peut pas être citée.
      if (xref === null || seen.has(xref)) return []
      seen.add(xref)
      const { fields: { title, repository, callNumber, transcription }, media } = describeAct(structure, reader)
      const image = media.find(({ kind, state }) => kind === 'image' && state === 'stored')
      return [{ id, xref, title: title || 'Source sans titre', repository, callNumber, citedBy: citedBy.get(xref) ?? 0, hasText: transcription !== '', ...(image && { image }) }]
    })
    return { acts, repositories: [...new Set(readRepositories(tx, scope).map(({ name }) => name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')) }
  })
}

export function readAct(db: AppDatabase, scope: TreeScope, id: number): ActDetails | undefined {
  return db.transaction((tx) => {
    const { treeId } = scope
    const act = tx.select({ xref: records.xref, structure: records.structure }).from(records)
      .where(and(eq(records.treeId, treeId), eq(records.id, id), eq(records.kind, 'SOUR'))).get()
    if (!act || act.xref === null) return undefined
    const { xref, structure } = act
    const hosts = tx.select({ id: records.id, kind: records.kind, structure: records.structure }).from(records)
      .where(and(eq(records.treeId, treeId), or(eq(records.kind, 'INDI'), eq(records.kind, 'FAM')), sql`instr(${records.structure}, ${JSON.stringify(xref)}) > 0`))
      .orderBy(asc(records.position)).all()
    const partnersOf = (familyId: number) =>
      tx.select({ id: familyMembers.individualId }).from(familyMembers)
        .where(and(eq(familyMembers.treeId, treeId), eq(familyMembers.familyId, familyId), eq(familyMembers.role, 'partner')))
        .orderBy(asc(familyMembers.position)).all().map((partner) => partner.id)
    const facts = hosts.flatMap((host): ActFact[] => {
      const own = citedFacts(host.structure, xref)
      if (own.length === 0) return []
      const personIds = host.kind === 'FAM' ? partnersOf(host.id) : [host.id]
      return own.map((fact) => ({ recordId: host.id, personIds, ...fact }))
    })
    return { id, xref, revision: revisionOf(structure), ...describeAct(structure, openRecordReader(tx, scope)), facts }
  })
}
