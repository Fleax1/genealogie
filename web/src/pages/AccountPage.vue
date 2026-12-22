<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { AccountInfo, Device } from '../../../core/account.ts'
import { api } from '../api.ts'
import { signOut, useSession } from '../session.ts'
import { formatDate, messageOf } from '../trees.ts'

const { hasAccount } = useSession()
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
}
const disconnect = (id?: string) => run(id ?? 'others', () => api.disconnect(id).finally(load))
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
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />

    <template v-if="account">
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
    </template>
  </UContainer>
</template>
