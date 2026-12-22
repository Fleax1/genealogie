<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import { CONTACT_NAME_MAX, type AccountInfo, type Contact, type Device, type GoogleAccount } from '../../../core/account.ts'
import { api } from '../api.ts'
import { signOut, useSession } from '../session.ts'
import { formatDate, messageOf } from '../trees.ts'

const { hasAccount, isOwner } = useSession()
const route = useRoute()
const toast = useToast()
const account = shallowRef<AccountInfo>()
const error = ref('')
const busy = ref('')

const others = computed(() => account.value?.devices.filter(({ isCurrent }) => !isCurrent) ?? [])
const nameOf = ({ label }: Device) => label || 'Appareil inconnu'

const backup = computed(() => {
  const report = account.value?.backup
  if (!report) return undefined
  const last = report.lastBackupAt === null ? 'Aucune sauvegarde pour l’instant.' : `Dernière sauvegarde le ${formatDate(report.lastBackupAt)}.`
  if (report.status === 'ok') return { dot: 'bg-success', text: last }
  return { dot: 'bg-error', text: report.status === 'failed' ? `Le dernier essai a échoué. ${last}` : last }
})

async function run(name: string, action: () => Promise<unknown>) {
  busy.value = name
  error.value = ''
  try {
    await action()
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    busy.value = ''
  }
}
const load = async () => {
  account.value = await api.readAccount()
  contact.value = { ...(account.value.contact ?? { name: '', email: '' }) }
}
const disconnect = (id?: string) => run(id ?? 'others', () => api.disconnect(id).finally(load))

/** Retour de Google après avoir voulu relier un compte. */
const refusal = computed(() => {
  const { error: code } = route.query
  if (!code) return ''
  if (code === 'access_denied') return 'Aucun compte n’a été ajouté : la demande a été annulée.'
  if (code === 'account_in_use' || code === 'account_already_linked_to_different_user') {
    return 'Ce compte est déjà relié, ou il a un accès d’invité à l’un de tes arbres. Dans ce cas, retire d’abord cet accès dans « Partager », puis recommence.'
  }
  return 'Ce compte n’a pas pu être ajouté. Réessaie.'
})
const link = () => run('link', async () => {
  const { url } = await api.linkGoogle()
  location.assign(url)
})
const leaving = ref<GoogleAccount>()
const removeGoogle = ({ id }: GoogleAccount) => run('google', async () => {
  await api.removeGoogle(id).finally(load)
  leaving.value = undefined
})

const contact = ref<Contact>({ name: '', email: '' })
const saveContact = () => run('contact', async () => {
  await api.saveContact(contact.value)
  toast.add({ title: 'Contact enregistré', icon: 'i-lucide-check', color: 'success' })
})

const isQuitting = ref(false)
const quit = () => run('quit', async () => {
  await api.deleteAccount()
  location.assign('/')
})
onMounted(() => (hasAccount.value ? run('load', load) : undefined))
</script>

<template>
  <UContainer as="main" class="max-w-3xl flex-1 space-y-8 py-10">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="min-w-0">
        <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Mon compte</h1>
        <p v-if="account" class="mt-1 truncate text-muted">{{ account.email }}</p>
      </div>
      <UButton v-if="hasAccount" color="neutral" variant="outline" icon="i-lucide-log-out" :loading="busy === 'out'" @click="run('out', signOut)">Se déconnecter</UButton>
    </div>
    <p v-if="!hasAccount" class="text-muted">Sur cet ordinateur, l’application s’ouvre sans connexion.</p>
    <UAlert v-if="error || refusal" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error || refusal" />

    <template v-if="account">
      <section v-if="isOwner" class="space-y-3" aria-labelledby="google">
        <h2 id="google" class="text-lg font-semibold text-highlighted">Comptes Google</h2>
        <p class="max-w-prose text-muted">Ces comptes ouvrent tous tes arbres. Pour en changer, ajoute le nouveau, puis retire l’ancien.</p>
        <ul v-if="account.googleAccounts.length > 0" class="divide-y divide-default rounded-xl bg-default ring ring-default">
          <li v-for="google in account.googleAccounts" :key="google.id" class="flex min-h-16 items-center gap-4 px-5 py-3">
            <p class="min-w-0 flex-1 truncate font-medium text-highlighted">{{ google.email }}</p>
            <UButton v-if="account.googleAccounts.length > 1" color="neutral" variant="outline" size="sm" :aria-label="`Retirer ${google.email}`" @click="leaving = google">Retirer</UButton>
          </li>
        </ul>
        <UButton color="neutral" variant="subtle" icon="i-lucide-plus" :loading="busy === 'link'" @click="link">Ajouter un compte Google</UButton>
      </section>
      <section class="space-y-3" aria-labelledby="devices">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="devices" class="text-lg font-semibold text-highlighted">Appareils connectés</h2>
          <UButton v-if="others.length > 1" color="neutral" variant="ghost" size="sm" :loading="busy === 'others'" @click="disconnect()">Déconnecter les autres</UButton>
        </div>
        <ul class="divide-y divide-default rounded-xl bg-default ring ring-default">
          <li v-for="device in account.devices" :key="device.id" class="flex min-h-16 items-center gap-4 px-5 py-3">
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium text-highlighted">{{ nameOf(device) }}</p>
              <p class="text-sm text-muted">Connecté le {{ formatDate(device.signedInAt) }}</p>
            </div>
            <UBadge v-if="device.isCurrent" color="primary" variant="subtle">Cet appareil</UBadge>
            <UButton v-else color="neutral" variant="outline" size="sm" :loading="busy === device.id" :aria-label="`Déconnecter ${nameOf(device)}`" @click="disconnect(device.id)">Déconnecter</UButton>
          </li>
        </ul>
      </section>
      <section v-if="backup" class="space-y-3" aria-labelledby="backup">
        <h2 id="backup" class="text-lg font-semibold text-highlighted">Sauvegarde</h2>
        <p class="inline-flex items-center gap-3 rounded-lg bg-elevated px-4 py-2.5 text-sm text-toned">
          <span class="size-2 shrink-0 rounded-full" :class="backup.dot" />{{ backup.text }}
        </p>
      </section>
      <section v-if="isOwner" class="space-y-3" aria-labelledby="contact">
        <h2 id="contact" class="text-lg font-semibold text-highlighted">Contact public</h2>
        <p class="max-w-prose text-muted">
          Ce nom et cette adresse s’affichent dans la <RouterLink :to="{ name: 'privacy' }" class="text-primary underline underline-offset-4">politique de confidentialité</RouterLink>, que tout le monde peut lire. Rien n’est affiché tant que tu ne remplis pas ces champs.
        </p>
        <form class="flex flex-wrap items-end gap-3" @submit.prevent="saveContact">
          <UFormField label="Nom" class="w-full sm:w-56"><UInput v-model="contact.name" class="w-full" :maxlength="CONTACT_NAME_MAX" autocomplete="off" /></UFormField>
          <UFormField label="Adresse de contact" class="w-full sm:w-72"><UInput v-model="contact.email" type="email" class="w-full" autocomplete="off" /></UFormField>
          <UButton type="submit" color="neutral" variant="subtle" :loading="busy === 'contact'">Enregistrer</UButton>
        </form>
      </section>
      <section v-else class="space-y-3" aria-labelledby="quit">
        <h2 id="quit" class="text-lg font-semibold text-highlighted">Supprimer mon accès</h2>
        <p class="max-w-prose text-muted">Ton adresse et tes connexions sont effacées de l’application. Pour revenir, il te faudra une nouvelle invitation.</p>
        <UButton color="error" variant="subtle" @click="isQuitting = true">Supprimer mon accès</UButton>
      </section>
      <p class="text-sm"><RouterLink :to="{ name: 'privacy' }" class="text-muted underline underline-offset-4 hover:text-default">Politique de confidentialité</RouterLink></p>
    </template>

    <UModal :open="leaving !== undefined" title="Retirer ce compte Google ?" @update:open="!$event && (leaving = undefined)">
      <template #body><p class="text-default"><strong class="break-words">{{ leaving?.email }}</strong> n’ouvrira plus tes arbres. Tes autres appareils seront déconnectés, celui-ci reste connecté.</p></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="leaving = undefined">Annuler</UButton>
          <UButton color="error" :loading="busy === 'google'" @click="leaving && removeGoogle(leaving)">Retirer ce compte</UButton>
        </div>
      </template>
    </UModal>
    <UModal v-model:open="isQuitting" title="Supprimer ton accès ?" description="Tu ne verras plus les arbres partagés avec toi.">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="isQuitting = false">Annuler</UButton>
          <UButton color="error" :loading="busy === 'quit'" @click="quit">Supprimer mon accès</UButton>
        </div>
      </template>
    </UModal>
  </UContainer>
</template>
