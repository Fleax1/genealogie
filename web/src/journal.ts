import { useToast } from '@nuxt/ui/composables'
import { computed, shallowReactive, watch } from 'vue'
import { checkJournal, type Journal, type JournalCheck, type Reading, type ReadingInput } from '../../core/journal.ts'
import { isOwner } from '../../core/sharing.ts'
import { api } from './api.ts'
import { messageOf, useTrees } from './trees.ts'

interface Loaded { version: string; journal: Journal; check: JournalCheck }
const loaded = shallowReactive(new Map<number, Loaded>())
const errors = shallowReactive(new Map<number, string>())
const pending = new Map<string, Promise<void>>()

const keep = (treeId: number, version: string, journal: Journal) => {
  loaded.set(treeId, { version, journal, check: checkJournal(journal.readings) })
  errors.delete(treeId)
}
async function read(treeId: number, version: string): Promise<void> {
  const key = `${treeId}.${version}`
  let request = pending.get(key)
  if (!request) {
    request = api.readJournal(treeId)
      .then((journal) => keep(treeId, version, journal), (cause: unknown) => void errors.set(treeId, messageOf(cause)))
      .finally(() => pending.delete(key))
    pending.set(key, request)
  }
  await request
}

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
  const { trees } = useTrees()
  const toast = useToast()
  const summary = computed(() => trees.value.find(({ id }) => id === treeId()))
  const isMine = computed(() => summary.value !== undefined && isOwner(summary.value.access))
  const version = computed(() => summary.value?.version ?? '')
  const load = () => {
    if (isMine.value && loaded.get(treeId())?.version !== version.value) return read(treeId(), version.value)
  }
  watch([treeId, isMine, version], load, { immediate: true })
  const current = computed(() => (isMine.value ? loaded.get(treeId()) : undefined))
  const error = computed(() => (isMine.value ? errors.get(treeId()) : undefined))

  async function save(reading: ReadingInput, id?: number): Promise<void> {
    keep(treeId(), version.value, await api.saveReading(treeId(), reading, id))
  }
  async function remove({ id, ...reading }: Reading): Promise<void> {
    try {
      keep(treeId(), version.value, await api.deleteReading(treeId(), id))
      const again = () => save(reading).catch((cause: unknown) => toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' }))
      toast.add({ title: 'Lecture supprimée du journal', color: 'success', icon: 'i-lucide-check', duration: 10_000, actions: [{ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void again() }] })
    } catch (cause) {
      toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
    }
  }
  return {
    /** Vrai pour le propriétaire de l'arbre. */
    isMine,
    journal: computed(() => current.value?.journal),
    check: computed(() => current.value?.check),
    /** Pas encore lu, sans erreur : un calcul qui en dépend attend, pour ne pas changer sous les yeux. */
    isPending: computed(() => isMine.value && !current.value && !error.value),
    error, retry: load, save, remove,
  }
}
