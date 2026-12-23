<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import type { ShareBranch } from '../../../core/branch.ts'
import { displayName } from '../../../core/names.ts'
import { INVITATION_DAYS, isOwner, SHARE_ROLES, type Download, type Share, type ShareInput, type ShareRole } from '../../../core/sharing.ts'
import { api } from '../api.ts'
import BranchField from '../components/BranchField.vue'
import MissingTree from '../components/MissingTree.vue'
import TreeDot from '../components/TreeDot.vue'
import { useSession } from '../session.ts'
import { useTreeData } from '../tree-data.ts'
import { ACCESS_LABELS, FORMAT_LABELS, formatDate, messageOf, SHARE_BRANCH_LABELS, useTrees } from '../trees.ts'

const { trees } = useTrees()
const { hasAccount } = useSession()
const toast = useToast()
const treeId = Number(useRoute().params.treeId)
const tree = computed(() => trees.value.find(({ id }) => id === treeId))

const ROLE_HELP: Record<ShareRole, string> = {
  reader: 'Consulter les arbres dessinés, les fiches, les photos et la recherche, sans rien changer.',
  contributor: 'La même chose, plus proposer des changements depuis les fiches. Rien n’entre dans l’arbre avant ta validation, ou celle d’une personne qui peut modifier.',
  editor: 'Tout consulter, modifier les fiches, choisir l’individu racine et ignorer une information introuvable. Tu retrouves et annules ses changements dans l’historique.',
}
const roleItems = SHARE_ROLES.map((value) => ({ value, label: ACCESS_LABELS[value], description: ROLE_HELP[value] }))
const roleChoices = SHARE_ROLES.map((value) => ({ value, label: ACCESS_LABELS[value] }))

const shares = shallowRef<Share[]>()
const email = ref('')
const role = ref<ShareRole>('reader')
const seesLiving = ref(true)
const canDownload = ref(true)
/** null : tout l'arbre. undefined : une branche, sans personne encore choisie. */
const branch = ref<ShareBranch | null | undefined>(null)
/** Une branche se partage en lecture seulement. */
const right = computed<ShareRole>(() => (branch.value === null ? role.value : 'reader'))
const downloads = shallowRef<Download[]>([])
const busy = ref('')
const error = ref('')
/** Adresse qui vient d'être invitée : son message est à envoyer. */
const invited = ref('')

async function run(name: string, action: () => Promise<Share[]>): Promise<boolean> {
  busy.value = name
  error.value = ''
  try {
    shares.value = await action()
    return true
  } catch (cause) {
    error.value = messageOf(cause)
    return false
  } finally {
    busy.value = ''
  }
}
onMounted(async () => {
  if (!hasAccount.value || !(await run('load', () => api.listShares(treeId)))) return
  try {
    downloads.value = await api.listDownloads(treeId)
  } catch (cause) {
    error.value = messageOf(cause)
  }
})

async function invite() {
  if (branch.value === undefined) return
  const shown = branch.value
  const address = email.value.trim().toLowerCase()
  if (!(await run('invite', () => api.invite(treeId, { email: address, role: right.value, seesLiving: seesLiving.value, canDownload: canDownload.value, branch: shown })))) return
  invited.value = address
  email.value = ''
}
const change = (share: Share, input: Partial<ShareInput>) => run(share.userId, () => api.changeShare(treeId, share.userId, input))
const renew = ({ email: address, role: known, seesLiving: living, canDownload: takes, branch: shown, userId }: Share) =>
  run(userId, () => api.invite(treeId, { email: address, role: known, seesLiving: living, canDownload: takes, branch: shown }))

const { tree: treeData } = useTreeData(() => (hasAccount.value ? treeId : undefined))
/** Personne d'où part une branche. undefined si elle n'est plus dans l'arbre. */
const startOf = ({ personId }: ShareBranch) => treeData.value?.personOf.get(personId)

/** Partage dont on change l'étendue. */
const resizing = ref<Share>()
const extent = ref<ShareBranch | null | undefined>(null)
function openExtent(share: Share) {
  extent.value = share.branch
  resizing.value = share
}
async function saveExtent() {
  const [share, shown] = [resizing.value, extent.value]
  if (!share || shown === undefined) return
  if (await change(share, { branch: shown, ...(shown && { role: 'reader' }) })) toast.add({ title: 'Partage modifié', icon: 'i-lucide-check' })
  resizing.value = undefined
}

const leaving = ref<Share>()
async function remove({ userId, email: address }: Share) {
  if (await run('remove', () => api.removeShare(treeId, userId))) {
    if (invited.value === address) invited.value = ''
    toast.add({ title: 'Accès retiré', icon: 'i-lucide-check' })
  }
  leaving.value = undefined
}

const messageFor = (address: string) =>
  `Je partage avec toi mon arbre généalogique « ${tree.value?.name} ».\nOuvre ${location.origin}/arbres/${treeId} et connecte-toi avec le compte Google ${address}.`
async function copy(address: string) {
  try {
    await navigator.clipboard.writeText(messageFor(address))
    toast.add({ title: 'Message copié', description: 'Colle-le dans un e-mail ou un SMS.', icon: 'i-lucide-check', color: 'success' })
  } catch {
    // Le navigateur refuse la copie : le message s'affiche pour être sélectionné.
    invited.value = address
  }
}
const stateOf = ({ state, expiresAt }: Share) => {
  if (state === 'active') return 'S’est déjà connecté'
  return state === 'expired' ? 'Invitation expirée' : `Pas encore venu, invitation valable jusqu’au ${formatDate(expiresAt)}`
}
</script>

<template>
  <MissingTree v-if="!tree || !isOwner(tree.access)" />
  <UContainer v-else as="main" class="max-w-3xl flex-1 space-y-8 py-10">
    <div class="space-y-2">
      <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" :to="{ name: 'tree', params: { treeId } }">Retour à l’arbre</UButton>
      <h1 class="mt-4 text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Partager</h1>
      <p class="flex min-w-0 items-center gap-2 text-muted"><TreeDot :color="tree.color" /> <span class="truncate">{{ tree.name }}</span></p>
    </div>

    <p v-if="!hasAccount" class="max-w-prose text-default">Sur cet ordinateur, l’application n’est ouverte qu’à toi. Le partage se règle dans l’application en ligne.</p>
    <template v-else>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />

      <form class="space-y-6 rounded-xl bg-default p-5 ring ring-default sm:p-6" aria-labelledby="invite-title" @submit.prevent="invite">
        <h2 id="invite-title" class="text-lg font-semibold text-highlighted">Inviter quelqu’un</h2>
        <UFormField label="Adresse de son compte Google" help="C’est cette adresse exacte qui ouvre l’arbre, pas une autre.">
          <UInput v-model="email" type="email" size="lg" class="w-full sm:w-96" placeholder="prenom.nom@gmail.com" autocomplete="off" required />
        </UFormField>
        <BranchField v-model="branch" :tree-id="treeId" />
        <p v-if="branch !== null" class="text-default">Une branche se partage en lecture : cette personne consulte, sans rien changer ni proposer.</p>
        <URadioGroup v-else v-model="role" legend="Ce que cette personne peut faire" :items="roleItems" variant="card" />
        <USwitch v-model="seesLiving" label="Afficher les personnes vivantes" :description="seesLiving ? 'Leurs noms, dates, lieux, notes et photos sont visibles.' : 'Elles apparaissent comme « Personne vivante », sans aucune information.'" />
        <USwitch v-model="canDownload" label="Autoriser le téléchargement et l’impression" :description="canDownload ? `Cette personne peut garder une copie de ${branch === null ? 'l’arbre' : 'la branche'} et préparer des documents à imprimer, avec seulement ce qu’elle voit ici${seesLiving ? '' : ', donc sans information sur les personnes vivantes'}. Un fichier téléchargé ne peut plus être repris.` : 'L’arbre se consulte seulement dans l’appli.'" />
        <p v-if="right !== 'reader' && !seesLiving" class="text-sm text-muted">Sans les personnes vivantes, cette personne ne peut pas {{ role === 'editor' ? 'modifier les fiches' : 'proposer de changement' }} : une partie des fiches lui est cachée.</p>
        <UButton type="submit" size="lg" icon="i-lucide-user-round-plus" :loading="busy === 'invite'" :disabled="!email.trim() || branch === undefined">Inviter</UButton>
      </form>

      <section v-if="invited" class="space-y-3 rounded-xl bg-primary/5 p-5 ring ring-primary/40 sm:p-6" aria-labelledby="message-title">
        <h2 id="message-title" class="font-semibold text-highlighted">Préviens {{ invited }}</h2>
        <p class="text-default">L’application n’envoie pas d’e-mail. Copie ce message et envoie-le toi-même.</p>
        <p class="rounded-lg bg-default p-4 text-sm break-words whitespace-pre-line text-default ring ring-default select-all">{{ messageFor(invited) }}</p>
        <UButton icon="i-lucide-copy" @click="copy(invited)">Copier le message</UButton>
      </section>

      <section class="space-y-3" aria-labelledby="guests-title">
        <h2 id="guests-title" class="text-lg font-semibold text-highlighted">Personnes invitées</h2>
        <p v-if="shares?.length === 0" class="text-muted">Personne d’autre que toi ne voit cet arbre.</p>
        <ul v-else-if="shares" class="divide-y divide-default rounded-xl bg-default ring ring-default">
          <li v-for="share in shares" :key="share.userId" class="space-y-3 px-5 py-4" :aria-label="share.email">
            <div>
              <p class="font-medium break-words text-highlighted">{{ share.email }}</p>
              <p class="text-sm" :class="share.state === 'expired' ? 'text-error' : 'text-muted'">{{ stateOf(share) }}</p>
              <p class="mt-1 text-sm text-default">
                <template v-if="!share.branch">Voit tout l’arbre.</template>
                <template v-else-if="startOf(share.branch)">Voit une branche : {{ displayName(startOf(share.branch)) }}, {{ SHARE_BRANCH_LABELS[share.branch.kind].toLowerCase() }}.</template>
                <span v-else-if="treeData" class="text-error">Ne voit plus rien : la personne d’où partait sa branche n’est plus dans l’arbre.</span>
                <UButton color="primary" variant="link" size="sm" class="ml-1 p-0" :aria-label="`Changer ce que voit ${share.email}`" :disabled="busy === share.userId" @click="openExtent(share)">Changer</UButton>
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
              <UBadge v-if="share.branch" color="neutral" variant="subtle" size="lg">{{ ACCESS_LABELS.reader }}</UBadge>
              <USelect v-else :model-value="share.role" :items="roleChoices" class="w-40" :aria-label="`Droit de ${share.email}`" :disabled="busy === share.userId" @update:model-value="change(share, { role: $event as ShareRole })" />
              <USwitch :model-value="share.seesLiving" label="Personnes vivantes visibles" :disabled="busy === share.userId" @update:model-value="change(share, { seesLiving: $event })" />
              <USwitch :model-value="share.canDownload" label="Téléchargement autorisé" :disabled="busy === share.userId" @update:model-value="change(share, { canDownload: $event })" />
              <div class="flex gap-2 sm:ml-auto">
                <UButton v-if="share.state === 'expired'" color="neutral" variant="subtle" size="sm" :loading="busy === share.userId" @click="renew(share)">Inviter à nouveau</UButton>
                <UButton v-else-if="share.state === 'pending'" color="neutral" variant="subtle" size="sm" icon="i-lucide-copy" @click="copy(share.email)">Copier le message</UButton>
                <UButton color="error" variant="ghost" size="sm" :aria-label="`Retirer l’accès de ${share.email}`" @click="leaving = share">Retirer</UButton>
              </div>
            </div>
          </li>
        </ul>
        <p class="max-w-prose text-sm text-muted">
          Une invitation sans réponse s’efface après {{ INVITATION_DAYS }} jours. Est présumée vivante une personne sans décès connu, née il y a moins de 100 ans ou impossible à dater.
          Les noms cités dans les notes et les sources sont aussi masqués, mais un texte ou une photo qui montre quelqu’un sans le nommer ne peut pas être reconnu.
        </p>
      </section>

      <section v-if="downloads.length > 0" class="space-y-3" aria-labelledby="downloads-title">
        <h2 id="downloads-title" class="text-lg font-semibold text-highlighted">Fichiers téléchargés</h2>
        <ul class="divide-y divide-default rounded-xl bg-default ring ring-default">
          <li v-for="one in downloads" :key="one.id" class="px-5 py-4">
            <p class="font-medium break-words text-highlighted">{{ one.email ?? 'Ancien invité' }}</p>
            <p class="text-sm text-muted">Le {{ formatDate(one.at) }}, {{ one.format === 'pdf' ? 'un document à imprimer' : one.isBranch ? 'une branche' : 'tout l’arbre' }} en {{ FORMAT_LABELS[one.format] }}, {{ one.seesLiving ? 'personnes vivantes visibles' : 'personnes vivantes masquées' }}</p>
          </li>
        </ul>
      </section>
    </template>

    <UModal :open="resizing !== undefined" title="Changer ce que voit cette personne" @update:open="!$event && (resizing = undefined)">
      <template #body>
        <div v-if="resizing" class="space-y-4">
          <p class="break-words text-muted">{{ resizing.email }}</p>
          <BranchField :key="resizing.userId" v-model="extent" :tree-id="treeId" />
          <p v-if="extent !== null && resizing.role !== 'reader'" class="text-default">Une branche se partage en lecture : cette personne ne pourra plus {{ resizing.role === 'editor' ? 'modifier l’arbre' : 'proposer de changement' }}.</p>
          <p v-else-if="extent === null && resizing.branch" class="text-default">Cette personne verra tout l’arbre, dès l’enregistrement.</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="resizing = undefined">Annuler</UButton>
          <UButton :loading="busy === resizing?.userId" :disabled="extent === undefined" @click="saveExtent">Enregistrer</UButton>
        </div>
      </template>
    </UModal>

    <UModal :open="leaving !== undefined" title="Retirer cet accès ?" @update:open="!$event && (leaving = undefined)">
      <template #body><p class="text-default"><strong class="break-words">{{ leaving?.email }}</strong> ne pourra plus ouvrir cet arbre, dès maintenant. Ce qui a déjà été vu ou copié ne peut pas être repris.</p></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="leaving = undefined">Annuler</UButton>
          <UButton color="error" :loading="busy === 'remove'" @click="leaving && remove(leaving)">Retirer l’accès</UButton>
        </div>
      </template>
    </UModal>
  </UContainer>
</template>
