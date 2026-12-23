import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { ShareBranch } from '../../../core/tree/branch.ts'
import { EditError } from '../../../core/edit/edit.ts'
import { type DownloadFormat, INVITATION_DAYS, type ShareInput } from '../../../core/sharing/sharing.ts'
import type { AppDatabase } from '../../db/database.ts'
import { downloads, shares, users } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { hasIndividual, readUserByEmail } from '../queries.ts'
import { forgetGuestsWithoutTree } from './accounts.ts'
import { DAY, type Writer } from './shared.ts'

const branchColumns = (branch: ShareBranch | null) => ({ branchKind: branch?.kind ?? null, branchPersonId: branch?.personId ?? null })
/** Lève une EditError si ce partage n'est pas possible. */
function checkShare(tx: Writer, scope: TreeScope, { role, branch }: Pick<ShareInput, 'role' | 'branch'>): void {
  if (!branch) return
  if (role !== 'reader') throw new EditError('Une branche se partage en lecture seulement.')
  if (!hasIndividual(tx, scope, branch.personId)) throw new EditError('Cette personne n’est pas dans l’arbre.')
}

/** Ouvre un arbre ou une branche à une adresse, ou change son accès s'il existe. Faux si c'est celle de qui invite. */
export function inviteGuest(db: AppDatabase, scope: TreeScope, email: string, input: ShareInput): boolean {
  return db.transaction(
    (tx) => {
      const { role, seesLiving, canDownload } = input
      checkShare(tx, scope, input)
      const [now, { treeId, userId: hostId }] = [Date.now(), scope]
      const known = readUserByEmail(tx, email)
      if (known?.id === hostId) return false
      const userId = known?.id ?? randomUUID()
      // Le compte existe d'avance : personne ne peut en créer un en se connectant.
      if (!known) tx.insert(users).values({ id: userId, name: 'Invité', email, emailVerified: true, createdAt: new Date(now) }).run()
      const access = { role, seesLiving, canDownload, ...branchColumns(input.branch), expiresAt: now + INVITATION_DAYS * DAY }
      tx.insert(shares).values({ treeId, userId, ...access, createdAt: now }).onConflictDoUpdate({ target: [shares.treeId, shares.userId], set: access }).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Faux si cette personne n'a pas accès à l'arbre. */
export function changeShare(db: AppDatabase, scope: TreeScope, userId: string, { branch, ...change }: Partial<ShareInput>): boolean {
  return db.transaction(
    (tx) => {
      const isIt = and(eq(shares.treeId, scope.treeId), eq(shares.userId, userId))
      const known = tx.select().from(shares).where(isIt).get()
      if (!known) return false
      const role = change.role ?? known.role
      if (branch !== undefined) checkShare(tx, scope, { role, branch })
      // Couper le téléchargement d'une branche dont la personne a disparu reste possible.
      else if (known.branchKind !== null && role !== 'reader') throw new EditError('Une branche se partage en lecture seulement.')
      tx.update(shares).set({ ...change, ...(branch !== undefined && branchColumns(branch)) }).where(isIt).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Note qu'un invité a emporté l'arbre. Le propriétaire n'est pas noté : c'est le sien. */
export function recordDownload(db: AppDatabase, { treeId, userId, seesLiving }: TreeScope, { exportId, format, isBranch }: { exportId: string; format: DownloadFormat; isBranch: boolean }): void {
  db.insert(downloads).values({ treeId, userId, exportId, format, isBranch, seesLiving, createdAt: Date.now() }).onConflictDoNothing().run()
}

/** Retire un accès, avec effet immédiat. Sert aussi à l'invité qui quitte l'arbre. */
export function removeShare(db: AppDatabase, { treeId }: TreeScope, userId: string): boolean {
  return db.transaction(
    (tx) => {
      const isDone = tx.delete(shares).where(and(eq(shares.treeId, treeId), eq(shares.userId, userId))).run().changes > 0
      forgetGuestsWithoutTree(tx)
      return isDone
    },
    { behavior: 'immediate' },
  )
}
