<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { answerUrl, readAuthorization } from '../../../core/proposals/claude-authorization.ts'
import { CLAUDE_LINK_NAME_MAX, type ClaudeTreeAccess } from '../../../core/proposals/claude-link.ts'
import { isOwner as ownsTree } from '../../../core/sharing/sharing.ts'
import { api } from '../api.ts'
import ClaudeTreePicker from '../components/proposals/ClaudeTreePicker.vue'
import { useSession } from '../data/session.ts'
import { messageOf, useTrees } from '../data/trees.ts'

/** claude.ai envoie ici le navigateur. Rien n'est ouvert sans un clic sur « Autoriser », et le serveur relit la demande. */
const { trees } = useTrees()
const { isOwner, hasAccount } = useSession()
const own = computed(() => trees.value.filter(({ access }) => ownsTree(access)))

const query = location.search
const request = readAuthorization(query, location.origin)

const name = ref('claude.ai')
const chosen = ref<ClaudeTreeAccess[]>([])
// S'il n'y a qu'un arbre, il est coché d'avance.
watch(own, (list) => {
  if (list.length === 1 && chosen.value.length === 0) chosen.value = [{ treeId: list[0]!.id, seesLiving: false }]
}, { immediate: true })

const isLeaving = ref(false)
const error = ref('')
async function accept() {
  isLeaving.value = true
  error.value = ''
  try {
    const { url } = await api.acceptClaudeAi(query, { name: name.value, trees: chosen.value })
    location.assign(url)
  } catch (cause) {
    error.value = messageOf(cause)
    isLeaving.value = false
  }
}
function refuse() {
  isLeaving.value = true
  location.assign(answerUrl(request!, location.origin, { error: 'access_denied' }))
}
</script>

<template>
  <UContainer as="main" class="max-w-2xl flex-1 space-y-6 py-10">
    <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Autoriser Claude à lire tes arbres ?</h1>
    <UAlert
      v-if="!request || !hasAccount"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      title="Cette demande n’est pas valable"
      description="Elle ne vient pas de claude.ai, ou elle est incomplète. Rien n’a été ouvert. Recommence depuis la page des connecteurs de Claude. Pour Claude Code, passe par « Connecter Claude »."
    />
    <p v-else-if="!isOwner" class="text-default">Seul le propriétaire d’un arbre peut y connecter Claude. Rien n’a été ouvert.</p>
    <form v-else class="space-y-6" aria-label="Autorisation" @submit.prevent="accept">
      <p class="max-w-prose text-default">
        <strong class="text-highlighted">claude.ai</strong> demande à lire tes arbres et à te proposer des changements. Il ne peut rien modifier : tu valides ou refuses chaque proposition ici.
      </p>
      <UAlert color="neutral" variant="subtle" icon="i-lucide-shield-check" description="Continue seulement si tu viens de demander cette connexion toi-même, dans ton compte Claude. Sinon, refuse." />
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      <p v-if="own.length === 0" class="text-muted">Tu n’as pas encore d’arbre. Crée-le d’abord, puis recommence depuis Claude.</p>
      <template v-else>
        <fieldset class="space-y-2">
          <legend class="text-sm font-medium text-default">Arbres que Claude peut lire</legend>
          <ClaudeTreePicker v-model="chosen" :trees="own" />
        </fieldset>
        <UFormField label="Nom de la connexion" help="Pour la reconnaître plus tard.">
          <UInput v-model="name" size="lg" class="w-full sm:w-96" :maxlength="CLAUDE_LINK_NAME_MAX" autocomplete="off" required />
        </UFormField>
      </template>
      <p class="max-w-prose text-sm text-muted">Ce que Claude lit est envoyé à Anthropic, l’entreprise qui le fournit. La connexion dure un an au plus. Tu peux la couper à tout moment sur la page « Connecter Claude ».</p>
      <div class="flex flex-wrap gap-2">
        <UButton type="submit" size="lg" icon="i-lucide-check" :loading="isLeaving" :disabled="!name.trim() || chosen.length === 0">Autoriser</UButton>
        <UButton size="lg" color="neutral" variant="ghost" :disabled="isLeaving" @click="refuse">Refuser</UButton>
      </div>
    </form>
  </UContainer>
</template>
