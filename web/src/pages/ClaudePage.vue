<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { CLAUDE_DOOR } from '../../../core/proposals/claude-authorization.ts'
import { CLAUDE_LINK_NAME_MAX, claudeCommand, type ClaudeLink, type ClaudeTreeAccess } from '../../../core/proposals/claude-link.ts'
import { isOwner as ownsTree } from '../../../core/sharing/sharing.ts'
import { api } from '../api.ts'
import ClaudeTreePicker from '../components/proposals/ClaudeTreePicker.vue'
import { useSession } from '../data/session.ts'
import { formatDate, messageOf, summaryOf, useTrees } from '../data/trees.ts'

const { trees } = useTrees()
const { isOwner, hasAccount } = useSession()
const toast = useToast()
const route = useRoute()
const own = computed(() => trees.value.filter(({ access }) => ownsTree(access)))

const links = shallowRef<ClaudeLink[]>()
const busy = ref('')
const error = ref('')
async function run(name: string, action: () => Promise<unknown>): Promise<boolean> {
  busy.value = name
  error.value = ''
  try {
    await action()
    return true
  } catch (cause) {
    error.value = messageOf(cause)
    return false
  } finally {
    busy.value = ''
  }
}
onMounted(() => (isOwner.value ? run('load', async () => (links.value = await api.listClaudeLinks())) : undefined))

const name = ref('Claude Code')
const chosen = ref<ClaudeTreeAccess[]>([])
// L'arbre d'où l'on vient est coché d'avance, ou le seul qu'il y ait.
watch(own, (list) => {
  const asked = list.find(({ id }) => id === Number(route.query.arbre)) ?? (list.length === 1 ? list[0] : undefined)
  if (asked && chosen.value.length === 0) chosen.value = [{ treeId: asked.id, seesLiving: false }]
}, { immediate: true })

/** Montrée une seule fois : elle contient le jeton, que l'application ne garde pas. */
const command = ref('')
const create = () => run('create', async () => {
  const { token, links: list } = await api.createClaudeLink({ name: name.value, trees: chosen.value })
  links.value = list
  command.value = claudeCommand(location.origin, token)
})
const address = location.origin + CLAUDE_DOOR
async function copy(text: string, title: string, description: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title, description, icon: 'i-lucide-check', color: 'success' })
  } catch {
    toast.add({ title: 'Le navigateur refuse la copie', description: 'Sélectionne le texte et copie-le toi-même.', icon: 'i-lucide-triangle-alert' })
  }
}

const editing = shallowRef<ClaudeLink>()
const edited = ref<ClaudeTreeAccess[]>([])
function edit(link: ClaudeLink) {
  editing.value = link
  edited.value = link.trees.map((tree) => ({ ...tree }))
}
async function save({ id }: ClaudeLink) {
  if (await run('save', async () => (links.value = await api.changeClaudeLink(id, edited.value)))) {
    toast.add({ title: 'Connexion modifiée', icon: 'i-lucide-check', color: 'success' })
  }
  editing.value = undefined
}

const leaving = shallowRef<ClaudeLink>()
async function cut({ id }: ClaudeLink) {
  if (await run('cut', async () => (links.value = await api.cutClaudeLink(id)))) {
    command.value = ''
    toast.add({ title: 'Connexion coupée', icon: 'i-lucide-check', color: 'success' })
  }
  leaving.value = undefined
}

const treesOf = ({ trees: list }: ClaudeLink) =>
  list.map(({ treeId, seesLiving }) => `${summaryOf(treeId)?.name ?? 'Arbre'}${seesLiving ? ', personnes vivantes visibles' : ''}`)
</script>

<template>
  <UContainer as="main" class="max-w-3xl flex-1 space-y-8 py-10">
    <div class="space-y-3">
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Connecter Claude</h1>
      <p class="max-w-prose text-default">
        Claude peut lire tes arbres et répondre à tes questions : qui manque, où chercher, quelles dates se contredisent, quel lien entre deux personnes.
        Il peut aussi te proposer des changements. Rien n’entre dans un arbre sans ton accord : tu valides, corriges ou refuses chaque proposition ici.
      </p>
    </div>
    <p v-if="!isOwner" class="max-w-prose text-muted">Seul le propriétaire d’un arbre peut y connecter Claude.</p>
    <template v-else>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />

      <section v-if="hasAccount" class="space-y-4 rounded-xl bg-default p-5 ring ring-default sm:p-6" aria-labelledby="online-title">
        <h2 id="online-title" class="text-lg font-semibold text-highlighted">Avec claude.ai, sur ordinateur ou téléphone</h2>
        <ol class="list-decimal space-y-2 pl-5 text-default">
          <li>
            Copie cette adresse :
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <span class="min-w-0 rounded-lg bg-elevated px-3 py-2 font-mono text-sm break-all select-all" data-testid="address">{{ address }}</span>
              <UButton color="neutral" variant="subtle" icon="i-lucide-copy" @click="copy(address, 'Adresse copiée', 'Colle-la dans Claude.')">Copier l’adresse</UButton>
            </div>
          </li>
          <li>Sur claude.ai, ouvre <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer" class="text-primary underline underline-offset-4">la page des connecteurs</a> et ajoute un connecteur personnalisé avec cette adresse.</li>
          <li>Choisis « Se connecter » : tu reviens ici pour choisir les arbres et accepter.</li>
        </ol>
        <p class="max-w-prose text-sm text-muted">La connexion marche ensuite aussi dans l’application Claude de ton téléphone. Un compte Claude gratuit suffit : il accepte un connecteur personnalisé.</p>
      </section>

      <section v-if="command" class="space-y-4 rounded-xl bg-primary/5 p-5 ring ring-primary/40 sm:p-6" aria-labelledby="command-title">
        <h2 id="command-title" class="text-lg font-semibold text-highlighted">Dernière étape : coller cette commande</h2>
        <p class="text-default">Ouvre un terminal sur l’ordinateur où Claude Code est installé, colle la commande, puis lance Claude Code et demande-lui par exemple « Quels sont mes arbres ? ».</p>
        <p class="rounded-lg bg-default p-4 font-mono text-sm break-all text-default ring ring-default select-all" data-testid="command">{{ command }}</p>
        <div class="flex flex-wrap gap-2">
          <UButton icon="i-lucide-copy" @click="copy(command, 'Commande copiée', 'Colle-la dans un terminal.')">Copier la commande</UButton>
          <UButton color="neutral" variant="ghost" @click="command = ''">J’ai terminé</UButton>
        </div>
        <p class="text-sm text-muted">Elle ne sera plus affichée. Garde-la pour toi : elle permet à qui la possède de lire les arbres choisis et d’y faire des propositions.</p>
      </section>

      <form v-else class="space-y-6 rounded-xl bg-default p-5 ring ring-default sm:p-6" aria-labelledby="new-title" @submit.prevent="create">
        <h2 id="new-title" class="text-lg font-semibold text-highlighted">Avec Claude Code, dans un terminal</h2>
        <p v-if="own.length === 0" class="text-muted">Crée d’abord un arbre.</p>
        <template v-else>
          <UFormField label="Nom de la connexion" help="Pour la reconnaître plus tard : un ordinateur, un usage.">
            <UInput v-model="name" size="lg" class="w-full sm:w-96" :maxlength="CLAUDE_LINK_NAME_MAX" autocomplete="off" required />
          </UFormField>
          <fieldset class="space-y-2">
            <legend class="text-sm font-medium text-default">Arbres que Claude peut lire</legend>
            <ClaudeTreePicker v-model="chosen" :trees="own" />
          </fieldset>
          <p class="max-w-prose text-sm text-muted">Ce que Claude lit est envoyé à Anthropic, l’entreprise qui le fournit. Cette connexion n’ajoute aucun frais : Claude Code se sert de ton abonnement Claude.</p>
          <UButton type="submit" size="lg" icon="i-lucide-plug" :loading="busy === 'create'" :disabled="!name.trim() || chosen.length === 0">Créer la connexion</UButton>
        </template>
      </form>

      <section v-if="links?.length" class="space-y-3" aria-labelledby="proposals-title">
        <h2 id="proposals-title" class="text-lg font-semibold text-highlighted">Propositions de Claude</h2>
        <ul class="flex flex-wrap gap-2">
          <li v-for="tree in own.filter(({ id }) => links!.some((link) => link.trees.some(({ treeId }) => treeId === id)))" :key="tree.id">
            <UButton color="neutral" variant="subtle" icon="i-lucide-list-checks" :to="{ name: 'proposals', params: { treeId: tree.id } }">{{ tree.name }}<template v-if="tree.proposals > 0">, {{ tree.proposals }} en attente</template></UButton>
          </li>
        </ul>
      </section>

      <section v-if="links?.length" class="space-y-3" aria-labelledby="links-title">
        <h2 id="links-title" class="text-lg font-semibold text-highlighted">Connexions ouvertes</h2>
        <ul class="divide-y divide-default rounded-xl bg-default ring ring-default">
          <li v-for="link in links" :key="link.id" class="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4" :aria-label="link.name">
            <div class="min-w-0 flex-1 basis-64">
              <p class="font-medium break-words text-highlighted">{{ link.name }}</p>
              <p class="text-sm break-words text-default">{{ treesOf(link).join(' ; ') || 'Plus aucun arbre' }}</p>
              <p class="text-sm text-muted">{{ link.lastUsedAt === null ? 'Jamais utilisée' : `Utilisée le ${formatDate(link.lastUsedAt)}` }}, valable jusqu’au {{ formatDate(link.expiresAt) }}</p>
            </div>
            <div class="flex gap-2">
              <UButton color="neutral" variant="subtle" size="sm" :aria-label="`Changer les arbres de ${link.name}`" @click="edit(link)">Changer les arbres</UButton>
              <UButton color="error" variant="ghost" size="sm" :aria-label="`Couper ${link.name}`" @click="leaving = link">Couper</UButton>
            </div>
          </li>
        </ul>
      </section>
    </template>

    <UModal :open="editing !== undefined" title="Arbres que Claude peut lire" @update:open="!$event && (editing = undefined)">
      <template #body><ClaudeTreePicker v-model="edited" :trees="own" /></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="editing = undefined">Annuler</UButton>
          <UButton :loading="busy === 'save'" :disabled="edited.length === 0" @click="editing && save(editing)">Enregistrer</UButton>
        </div>
      </template>
    </UModal>
    <UModal :open="leaving !== undefined" title="Couper cette connexion ?" @update:open="!$event && (leaving = undefined)">
      <template #body><p class="text-default">Avec <strong class="break-words">{{ leaving?.name }}</strong>, Claude ne pourra plus lire tes arbres, dès maintenant. Ce qu’il a déjà lu ne peut pas être repris.</p></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="leaving = undefined">Annuler</UButton>
          <UButton color="error" :loading="busy === 'cut'" @click="leaving && cut(leaving)">Couper la connexion</UButton>
        </div>
      </template>
    </UModal>
  </UContainer>
</template>
