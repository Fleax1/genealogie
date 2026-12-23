<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ImportChoices, MergeItem, MergeKind } from '../../../../core/tree/trees.ts'
import { api } from '../../api.ts'
import { formatNumber, messageOf } from '../../data/trees.ts'
import ChangeLines from '../editor/ChangeLines.vue'

/** Une sorte de différence entre l'arbre et le fichier, avec le choix de l'utilisateur pour chacune. */
const props = defineProps<{ treeId: number; kind: MergeKind; total: number }>()
const choices = defineModel<ImportChoices>('choices', { required: true })

const items = ref<MergeItem[]>([])
const error = ref('')
const isLoading = ref(false)
async function readMore() {
  isLoading.value = true
  error.value = ''
  try {
    items.value.push(...(await api.readImportChanges(props.treeId, props.kind, items.value.length)).items)
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isLoading.value = false
  }
}
onMounted(readMore)

type Side = 'mine' | 'file'
const TEXTS: Record<MergeKind, { title: string; help: string; mine: string; file: string; allMine: string; allFile: string }> = {
  conflict: {
    title: 'À départager', help: 'Changé dans l’appli et dans le fichier. Si tu ne touches à rien, la version de l’appli reste.',
    mine: 'Garder l’appli', file: 'Prendre le fichier', allMine: 'Garder l’appli partout', allFile: 'Prendre le fichier partout',
  },
  changed: { title: 'Modifié dans le fichier', help: 'Tes propres saisies ne sont pas touchées.', mine: 'Refuser', file: 'Accepter', allMine: 'Tout refuser', allFile: 'Tout accepter' },
  added: { title: 'Nouveau dans le fichier', help: 'Personnes que l’arbre n’a pas encore.', mine: 'Laisser', file: 'Ajouter', allMine: 'Tout laisser', allFile: 'Tout ajouter' },
  removed: {
    title: 'Absent du fichier', help: 'Les personnes que tu as modifiées ou photographiées restent, sauf si tu en décides autrement.',
    mine: 'Garder', file: 'Retirer', allMine: 'Tout garder', allFile: 'Tout retirer',
  },
}
const texts = computed(() => TEXTS[props.kind])
const labelOf = (item: MergeItem, side: Side) => {
  if (item.isDeletedHere) return side === 'mine' ? 'Laisser supprimé' : 'Remettre'
  if (item.isGone) return side === 'mine' ? 'Garder' : 'Retirer'
  return texts.value[side]
}
const noteOf = (item: MergeItem) =>
  item.isDeletedHere ? 'Supprimé dans l’appli, et modifié depuis dans le fichier.'
  : item.isGone ? (item.kind === 'conflict' ? 'Union modifiée dans l’appli, et absente du fichier.' : 'Union absente du fichier.')
  : (item.relation ?? '')
const badgesOf = (item: MergeItem) => [
  item.isRoot && 'Racine de l’arbre', item.isEdited && 'Modifié dans l’appli', item.hasPhotos && 'Photos ajoutées', item.isMarked && 'Informations ignorées', item.isSought && 'Citée dans ton journal ou une énigme',
].filter((one): one is string => typeof one === 'string')

const sideOf = (item: MergeItem): Side => choices.value[item.key] ?? choices.value[item.kind] ?? item.default
const choose = (item: MergeItem, side: Side) => {
  choices.value = { ...choices.value, [item.key]: side }
}
/** Vaut aussi pour les points qui ne sont pas encore affichés. */
function chooseAll(side: Side) {
  const own = new Set(items.value.map(({ key }) => key))
  choices.value = { ...Object.fromEntries(Object.entries(choices.value).filter(([key]) => !own.has(key))), [props.kind]: side }
}
const isPlainConflict = (item: MergeItem) => item.kind === 'conflict' && !item.isDeletedHere && !item.isGone
</script>

<template>
  <section class="overflow-hidden rounded-xl bg-default ring ring-default" :aria-labelledby="`points-${kind}`">
    <div class="flex flex-wrap items-end justify-between gap-3 border-b border-default p-4 sm:px-5">
      <div class="min-w-0 flex-1 basis-64">
        <h3 :id="`points-${kind}`" class="font-semibold text-highlighted">{{ texts.title }} <span class="font-normal text-muted tabular-nums">{{ formatNumber(total) }}</span></h3>
        <p class="mt-0.5 text-sm text-muted">{{ texts.help }}</p>
      </div>
      <div v-if="total > 1" class="flex flex-wrap gap-2">
        <UButton v-for="side in (['mine', 'file'] as const)" :key="side" size="sm" color="neutral" variant="subtle" @click="chooseAll(side)">{{ side === 'mine' ? texts.allMine : texts.allFile }}</UButton>
      </div>
    </div>
    <ul class="divide-y divide-default">
      <li v-for="item in items" :key="item.key" class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 p-4 sm:px-5">
        <div class="min-w-0 flex-1 basis-56 space-y-1.5">
          <p class="font-medium break-words text-highlighted">{{ item.about === 'act' ? 'Acte : ' : '' }}{{ item.title }} <span v-if="item.life" class="font-normal text-muted">{{ item.life }}</span></p>
          <p v-if="noteOf(item)" class="text-sm text-muted">{{ noteOf(item) }}</p>
          <p v-if="badgesOf(item).length > 0" class="flex flex-wrap gap-1.5"><UBadge v-for="badge in badgesOf(item)" :key="badge" color="neutral" variant="subtle">{{ badge }}</UBadge></p>
          <template v-if="isPlainConflict(item)">
            <dl v-for="(line, position) in item.lines" :key="position" class="grid gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[auto_1fr]">
              <dt class="font-medium text-default sm:col-span-2">{{ line.label }}</dt>
              <dt class="text-muted">Dans l’appli</dt>
              <dd class="break-words whitespace-pre-line" :class="sideOf(item) === 'mine' ? 'font-medium text-highlighted' : 'text-muted'">{{ line.before ?? 'rien' }}</dd>
              <dt class="text-muted">Dans le fichier</dt>
              <dd class="break-words whitespace-pre-line" :class="sideOf(item) === 'file' ? 'font-medium text-highlighted' : 'text-muted'">{{ line.after ?? 'rien' }}</dd>
            </dl>
          </template>
          <ChangeLines v-else-if="item.lines.length > 0" class="text-sm" :lines="item.lines" />
        </div>
        <div class="flex shrink-0 gap-1 rounded-lg bg-elevated p-1" role="group" :aria-label="`Choix pour ${item.title}`">
          <UButton
            v-for="side in (['mine', 'file'] as const)" :key="side" size="sm" :color="sideOf(item) === side ? 'primary' : 'neutral'" :variant="sideOf(item) === side ? 'solid' : 'ghost'"
            :aria-pressed="sideOf(item) === side" @click="choose(item, side)"
          >
            {{ labelOf(item, side) }}
          </UButton>
        </div>
      </li>
    </ul>
    <UAlert v-if="error" class="rounded-none" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: readMore }]" />
    <div v-else-if="items.length < total" class="border-t border-default p-3 text-center">
      <UButton color="neutral" variant="ghost" :loading="isLoading" @click="readMore">Afficher la suite ({{ formatNumber(total - items.length) }})</UButton>
    </div>
  </section>
</template>
