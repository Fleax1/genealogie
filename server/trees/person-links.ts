import { and, desc, eq, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { EditError } from '../../core/edit/edit.ts'
import type { LinkState, PersonLink, TreeLinks } from '../../core/merge/same-person.ts'
import { isOwner } from '../../core/sharing/sharing.ts'
import type { PersonSummary } from '../../core/tree/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import { changeRecords, changes, individuals, personLinks, trees } from '../db/schema.ts'
import { openTree, type TreeScope } from './access.ts'
import { hasIndividual, readPeople } from './queries.ts'
import type { Shields } from './shields.ts'

/**
 * Lecture des liens « même personne » entre arbres. L'écriture est dans writer.ts.
 *
 * Une ligne garde les numéros du jour où elle a été écrite. Si une fusion a retiré une des fiches, la lecture suit la fusion
 * jusqu'à la fiche qui reste : annuler la fusion, ou revenir avant un réimport, rend donc le lien à sa fiche sans rien réécrire.
 */

type Reader = Pick<AppDatabase, 'select'>
type TreeId = Pick<TreeScope, 'treeId'>

/** Fiche que porte aujourd'hui ce numéro. undefined si elle n'est plus dans l'arbre. */
function currentId(tx: Reader, { treeId }: TreeId, id: number): number | undefined {
  const seen = new Set<number>()
  for (let one = id; !seen.has(one);) {
    if (seen.size > 0 && tx.select({ id: individuals.id }).from(individuals).where(and(eq(individuals.treeId, treeId), eq(individuals.id, one))).get()) return one
    seen.add(one)
    const last = tx.select({ isGone: sql<number>`${changeRecords.after} is null`, from: sql<number | null>`${changes.merged} ->> '$.from'`, to: sql<number | null>`${changes.merged} ->> '$.to'` })
      .from(changeRecords).innerJoin(changes, and(eq(changes.treeId, changeRecords.treeId), eq(changes.id, changeRecords.changeId)))
      .where(and(eq(changeRecords.treeId, treeId), eq(changeRecords.recordId, one))).orderBy(desc(changeRecords.changeId)).limit(1).get()
    if (!last?.isGone || last.from !== one || last.to === null) return undefined
    one = last.to
  }
  return undefined
}

export interface PersonRef { treeId: number; id: number }
export interface StoredLink {
  personId: number
  other: PersonRef
  state: LinkState
  /** Numéros écrits dans la base. */
  row: { personId: number; otherTreeId: number; otherId: number }
}
/** Liens d'un arbre dont les deux fiches existent. Privés : `readLinks` retire ce que l'utilisateur ne voit pas. */
export function readStoredLinks(tx: Reader, { treeId }: TreeId): StoredLink[] {
  const others = alias(individuals, 'others')
  return tx.select({ personId: personLinks.personId, otherTreeId: personLinks.otherTreeId, otherId: personLinks.otherId, state: personLinks.state, mine: individuals.id, theirs: others.id })
    .from(personLinks)
    .leftJoin(individuals, and(eq(individuals.treeId, personLinks.treeId), eq(individuals.id, personLinks.personId)))
    .leftJoin(others, and(eq(others.treeId, personLinks.otherTreeId), eq(others.id, personLinks.otherId)))
    .where(eq(personLinks.treeId, treeId)).orderBy(personLinks.personId, personLinks.otherTreeId, personLinks.otherId).all()
    .flatMap(({ state, mine, theirs, ...row }) => {
      const personId = mine ?? currentId(tx, { treeId }, row.personId)
      const id = theirs ?? currentId(tx, { treeId: row.otherTreeId }, row.otherId)
      return personId === undefined || id === undefined ? [] : [{ personId, other: { treeId: row.otherTreeId, id }, state, row }]
    })
}

/** La personne elle-même, puis les fiches qui lui sont reliées dans d'autres arbres. */
export const readGroup = (tx: Reader, { treeId, id }: PersonRef): PersonRef[] => {
  const linked = readStoredLinks(tx, { treeId }).filter((one) => one.state === 'same' && one.personId === id)
  return [{ treeId, id }, ...new Map(linked.map(({ other }) => [other.id, other])).values()]
}

/** Lève une EditError si un même arbre aurait alors deux fiches de cette personne. */
export function checkGroups(tx: Reader, one: readonly PersonRef[], other: readonly PersonRef[]): void {
  const taken = new Set(one.map(({ treeId }) => treeId))
  const clash = other.find(({ treeId }) => taken.has(treeId))
  if (!clash) return
  const name = tx.select({ name: trees.name }).from(trees).where(eq(trees.id, clash.treeId)).get()?.name ?? ''
  throw new EditError(`Une de ces deux personnes est déjà reliée à une autre fiche de l’arbre « ${name} ». Délie-la d’abord, ou fusionne les deux fiches de cet arbre.`)
}

/**
 * Liens que cet utilisateur peut voir. L'autre arbre doit lui être ouvert, et les deux fiches visibles pour lui : sinon rien
 * ne dit qu'un lien existe.
 */
export function readLinks(db: AppDatabase, scope: TreeScope, shields: Shields): TreeLinks {
  return db.transaction((tx) => {
    const known = new Map<string, StoredLink>()
    for (const link of readStoredLinks(tx, scope)) {
      const key = `${link.personId}-${link.other.id}`
      // Après une fusion, deux lignes peuvent parler des mêmes fiches : un lien confirmé l'emporte.
      if (known.get(key)?.state !== 'same') known.set(key, link)
    }
    const own = shields.of(tx, scope)
    const found: TreeLinks = { same: [], different: [] }
    for (const [treeId, links] of Map.groupBy(known.values(), ({ other }) => other.treeId)) {
      const there = openTree(db, scope.userId, treeId)
      if (!there) continue
      const shield = shields.of(tx, there)
      const shown = links.filter(({ personId, other, state }) => !own?.hidden.has(personId) && !shield?.hidden.has(other.id) && (state === 'same' || (isOwner(scope) && isOwner(there))))
      const people = new Map<number, PersonSummary>(readPeople(tx, there, [...new Set(shown.map(({ other }) => other.id))]).map((one) => [one.id, one]))
      for (const { personId, other, state } of shown) {
        const link: PersonLink = { personId, other: { ...people.get(other.id)!, treeId } }
        found[state].push(link)
      }
    }
    return found
  })
}

export const arePresent = (tx: Reader, people: readonly (readonly [TreeScope, number])[]): boolean => people.every(([scope, id]) => hasIndividual(tx, scope, id))
