import { indexTree } from '../../core/compact.ts'
import { prepareRoadmap, type RoadmapRequest, type RoadmapTree } from '../../core/print-roadmap.ts'
import { PrintError, printFileTitle, TEXT_SIZES } from '../../core/print.ts'
import { isOwner } from '../../core/sharing.ts'
import type { AppDatabase } from '../db/database.ts'
import { openTree } from '../trees/access.ts'
import { readCompactTree } from '../trees/person-queries.ts'
import { readJournal, readTree } from '../trees/queries.ts'
import { Shields, today } from '../trees/shields.ts'
import { gazetteerFor } from './gazetteer.ts'
import { printDay, type PrintResult } from './run-print.ts'
import { typeset } from './typeset.ts'

export interface RoadmapJob {
  dataDir: string
  userId: string
  roadmap: RoadmapRequest
}

/** Réunit les actes à chercher de plusieurs arbres. Le journal est privé : un arbre qui n'est pas à cette personne arrête tout. */
export function runRoadmap(db: AppDatabase, { userId, roadmap: { subject, paper, theme, textSize } }: RoadmapJob, now = new Date()): PrintResult {
  const trees = db.$client.transaction(() => subject.treeIds.flatMap((treeId): RoadmapTree[] => {
    const scope = openTree(db, userId, treeId)
    if (!scope || !isOwner(scope)) throw new PrintError('Un de ces arbres n’est plus à toi. Recommence.')
    const shields = new Shields()
    const compact = readCompactTree(db, scope, shields)
    if (!compact) return []
    const { name, root } = readTree(db, scope, shields)
    return [{ treeId, name, rootId: root?.id ?? null, tree: indexTree(compact), readings: readJournal(db, scope).readings }]
  }))()
  const gazetteer = gazetteerFor(trees.flatMap(({ tree }) => tree.places))
  if (!gazetteer) throw new Error('Listes de communes absentes')
  const document = prepareRoadmap(trees, subject, { today: today(now), gazetteer })
  const { pdf, pages } = typeset({ document, paper, theme, textSize, tree: 'Feuille de route', day: printDay(now), images: new Map() })
  return { pdf, pages, points: TEXT_SIZES[textSize], leftOut: 0, fileName: printFileTitle(subject.repository === undefined ? 'Feuille de route' : `Feuille de route ${document.title}`) }
}
