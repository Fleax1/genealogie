import { computed, ref, shallowRef } from 'vue'
import { formatNumber, plural } from '../../../core/text/numbers.ts'
import type { ShareBranchKind } from '../../../core/tree/branch.ts'
import type { DownloadFormat, TreeAccess } from '../../../core/sharing/sharing.ts'
import { TREE_STATUSES, type TreeStatus, type TreeSummary } from '../../../core/tree/trees.ts'
import { api, messageOf } from '../api.ts'

const POLL_DELAY = 400
const LAST_TREE = 'genealogie.dernier-arbre'

const all = shallowRef<TreeSummary[]>([])
const isLoaded = ref(false)
const loadError = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let latestRequest = 0

const isBusy = ({ job }: TreeSummary) => job?.state === 'queued' || job?.state === 'running'

/** Tant qu'un import avance, la liste est relue régulièrement, quel que soit l'écran. */
function schedule() {
  clearTimeout(timer)
  if (all.value.some(isBusy)) timer = setTimeout(refresh, POLL_DELAY)
}

async function refresh(): Promise<void> {
  const request = ++latestRequest
  try {
    const list = await api.listTrees()
    // Une réponse plus récente est déjà arrivée ou attendue.
    if (request !== latestRequest) return
    all.value = list
    isLoaded.value = true
    loadError.value = ''
  } catch (error) {
    if (request !== latestRequest) return
    loadError.value = messageOf(error)
  }
  schedule()
}

/** Prend en compte un arbre renvoyé par le serveur, sans relire toute la liste. */
function put(tree: TreeSummary) {
  latestRequest++
  const isKnown = all.value.some(({ id }) => id === tree.id)
  all.value = isKnown ? all.value.map((one) => (one.id === tree.id ? tree : one)) : [...all.value, tree]
  schedule()
}

function remove(treeId: number) {
  latestRequest++
  all.value = all.value.filter(({ id }) => id !== treeId)
  schedule()
}

/** Ceux en cours d'abord, puis par nom. */
const sorted = computed(() =>
  all.value.toSorted(
    (a, b) =>
      TREE_STATUSES.indexOf(a.status) - TREE_STATUSES.indexOf(b.status) ||
      a.name.localeCompare(b.name, 'fr', { numeric: true }),
  ),
)

const lastTreeId = ref(Number(localStorage.getItem(LAST_TREE)) || 0)
function remember(treeId: number) {
  lastTreeId.value = treeId
  localStorage.setItem(LAST_TREE, String(treeId))
}

export const useTrees = () => ({ trees: sorted, isLoaded, loadError, lastTreeId, refresh, put, remove, remember })

/** Un arbre de la liste. À lire dans un calcul : la réponse suit chaque changement. */
export const summaryOf = (treeId: number | undefined): TreeSummary | undefined => all.value.find(({ id }) => id === treeId)
/** Vrai si l'utilisateur a ce droit dans cet arbre : `may(treeId, canModify)`. */
export function may(treeId: number, right: (access: TreeAccess) => boolean): boolean {
  const access = summaryOf(treeId)?.access
  return access !== undefined && right(access)
}

export { formatNumber, messageOf, plural }

export const ACCESS_LABELS: Record<TreeAccess['role'], string> = { owner: 'Propriétaire', editor: 'Modification', contributor: 'Contribution', reader: 'Lecture' }
export const SHARE_BRANCH_LABELS: Record<ShareBranchKind, string> = { both: 'Ses ancêtres et ses descendants', ancestors: 'Ses ancêtres', descendants: 'Ses descendants' }
export const FORMAT_LABELS: Record<DownloadFormat, string> = { gdz: 'GDZ', ged7: 'GEDCOM 7', ged551: 'GEDCOM 5.5.1', pdf: 'PDF' }
export const STATUS_LABELS: Record<TreeStatus, string> = { active: 'En cours', paused: 'En pause', archived: 'Archivé' }

/** « 12,5 Mo », ou « 53 ko » pour un petit fichier. */
export const formatSize = (bytes: number) => (bytes < 1e5 ? `${formatNumber(Math.max(1, Math.round(bytes / 1000)))} ko` : `${(bytes / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`)

const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' })
export const formatDate = (time: number) => date.format(time)
