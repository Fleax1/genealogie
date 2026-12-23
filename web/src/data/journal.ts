import { useToast } from '@nuxt/ui/composables'
import { computed } from 'vue'
import { checkJournal, type Journal, type JournalCheck, type Reading, type ReadingInput } from '../../../core/research/journal.ts'
import { isOwner } from '../../../core/sharing/sharing.ts'
import { api } from '../api.ts'
import { errorNotice, undoableNotice } from '../ui/notices.ts'
import { treeCache } from './tree-cache.ts'
import { may, summaryOf } from './trees.ts'

interface Loaded { journal: Journal; check: JournalCheck }
const checked = (journal: Journal): Loaded => ({ journal, check: checkJournal(journal.readings) })
const saved = treeCache(async (treeId): Promise<Loaded> => checked(await api.readJournal(treeId)))

/** Aujourd'hui, « 2026-12-23 », à l'heure de cet appareil. */
export function todayText(): string {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}
const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' })
/** « 3 déc. 2026 » */
export const readingDate = (readOn: string) => day.format(new Date(`${readOn}T00:00`))

/** Lecture à saisir, ou à corriger si elle a un numéro. */
export interface ReadingTarget { reading: ReadingInput; id?: number }

/** Journal de recherche d'un arbre. Seul son propriétaire l'a : pour un invité, rien n'est demandé au serveur. */
export function useJournal(treeId: () => number) {
  const toast = useToast()
  const isMine = computed(() => may(treeId(), isOwner))
  const version = () => summaryOf(treeId())?.version
  const { value, error: problem, retry } = saved.use(treeId, version, () => isMine.value)
  const current = computed(() => (isMine.value ? value.value : undefined))
  const error = computed(() => (isMine.value ? problem.value : undefined))
  const keep = (journal: Journal) => saved.keep(treeId(), version() ?? '', checked(journal))

  async function save(reading: ReadingInput, id?: number): Promise<void> {
    keep(await api.saveReading(treeId(), reading, id))
  }
  async function remove({ id, ...reading }: Reading): Promise<void> {
    try {
      keep(await api.deleteReading(treeId(), id))
      const again = () => save(reading).catch((cause: unknown) => toast.add(errorNotice(cause)))
      toast.add(undoableNotice('Lecture supprimée du journal', again))
    } catch (cause) {
      toast.add(errorNotice(cause))
    }
  }
  return {
    /** Vrai pour le propriétaire de l'arbre. */
    isMine,
    journal: computed(() => current.value?.journal),
    check: computed(() => current.value?.check),
    /** Pas encore lu, sans erreur : un calcul qui en dépend attend, pour ne pas changer sous les yeux. */
    isPending: computed(() => isMine.value && !current.value && !error.value),
    error, retry, save, remove,
  }
}
