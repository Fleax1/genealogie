import { and, eq } from 'drizzle-orm'
import type { LinkState } from '../../../core/merge/same-person.ts'
import type { AppDatabase } from '../../db/database.ts'
import { personLinks } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { arePresent, checkGroups, type PersonRef, readGroup, readStoredLinks } from '../person-links.ts'
import type { Writer } from './shared.ts'

/** Efface les liens entre deux fiches, dans les deux arbres, y compris ceux écrits avant une fusion. */
export function clearLinks(tx: Writer, one: PersonRef, others: readonly PersonRef[]): void {
  const isIn = new Set(others.map(({ treeId, id }) => `${treeId}.${id}`))
  for (const { personId, other, row } of readStoredLinks(tx, one)) {
    if (personId !== one.id || !isIn.has(`${other.treeId}.${other.id}`)) continue
    for (const [treeId, mine, otherTreeId, theirs] of [[one.treeId, row.personId, row.otherTreeId, row.otherId], [row.otherTreeId, row.otherId, one.treeId, row.personId]] as const) {
      tx.delete(personLinks).where(and(eq(personLinks.treeId, treeId), eq(personLinks.personId, mine), eq(personLinks.otherTreeId, otherTreeId), eq(personLinks.otherId, theirs))).run()
    }
  }
}
export function insertLink(tx: Writer, userId: string, one: PersonRef, other: PersonRef, state: LinkState): void {
  const base = { state, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() } as const
  for (const [a, b] of [[one, other], [other, one]] as const) tx.insert(personLinks).values({ treeId: a.treeId, personId: a.id, otherTreeId: b.treeId, otherId: b.id, ...base }).run()
}
/**
 * Dit que deux fiches de deux arbres sont la même personne, deux personnes, ou l'oublie. Relier deux fiches relie aussi celles
 * qui le sont déjà à l'une ou à l'autre ; délier détache la seconde de toutes. Faux si l'une d'elles n'est plus dans son arbre.
 */
export function linkPeople(db: AppDatabase, scope: TreeScope, personId: number, otherScope: TreeScope, otherId: number, state: LinkState | null): boolean {
  return db.transaction(
    (tx) => {
      if (!arePresent(tx, [[scope, personId], [otherScope, otherId]])) return false
      const [one, other] = [{ treeId: scope.treeId, id: personId }, { treeId: otherScope.treeId, id: otherId }]
      const group = readGroup(tx, one)
      const isLinked = group.some(({ treeId, id }) => treeId === other.treeId && id === otherId)
      if (state === 'same') {
        if (isLinked) return true
        const others = readGroup(tx, other)
        checkGroups(tx, group, others)
        for (const a of group) {
          clearLinks(tx, a, others)
          for (const b of others) insertLink(tx, scope.userId, a, b, 'same')
        }
        return true
      }
      clearLinks(tx, other, isLinked ? group : [one])
      if (state === 'different') insertLink(tx, scope.userId, one, other, 'different')
      return true
    },
    { behavior: 'immediate' },
  )
}
