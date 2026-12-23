<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ancestorsOf, generationOf, type Side } from '../../../core/ancestors.ts'
import { descendantsOf } from '../../../core/descendants.ts'
import { displayName } from '../../../core/names.ts'
import { contentsOf, HOME_PAPERS, PAPERS, PRINT_CONTENTS, TEXT_SIZES, THEMES, type Paper, type PrintContent, type PrintRequest, type PrintSubject, type TextSize, type Theme } from '../../../core/print.ts'
import { useAncestorFilter } from '../ancestor-filter.ts'
import { ApiError, printDocument, type PrintedFile } from '../api.ts'
import MissingTree from '../components/MissingTree.vue'
import PdfPreview from '../components/PdfPreview.vue'
import PersonPicker from '../components/PersonPicker.vue'
import TreeDot from '../components/TreeDot.vue'
import { isRecord, stored } from '../stored.ts'
import { useTreeData } from '../tree-data.ts'
import { formatSize, messageOf, plural, useTrees } from '../trees.ts'

type Kind = PrintSubject['kind']
/** Nom de chaque document dans l'adresse de la page. */
const NAMES: Record<Kind, string> = { person: 'fiche', family: 'famille', ancestors: 'ascendance', ascent: 'arbre-ascendance', descent: 'arbre-descendance', wheel: 'roue' }

const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { tree, error: treeError, reload } = useTreeData(() => treeId)

const kind = ref<Kind>((Object.keys(NAMES) as Kind[]).find((one) => NAMES[one] === route.query.document) ?? 'person')
const personId = ref<number | undefined>(Number(route.query.personne) || undefined)
watch(() => summary.value?.root?.id, (root) => (personId.value ??= root), { immediate: true })
const person = computed(() => (personId.value === undefined ? undefined : tree.value?.personOf.get(personId.value)))
const isPicking = ref(false)
function choose({ id }: { id: number }) {
  personId.value = id
  isPicking.value = false
}

const unions = computed(() => (personId.value === undefined ? [] : (tree.value?.unions.get(personId.value) ?? [])).map(({ id, partners }) => ({
  value: id, label: `Avec ${partners.filter((one) => one !== personId.value).map((one) => displayName(tree.value?.personOf.get(one))).join(' et ') || 'un parent inconnu'}`,
})))
const chosenUnion = ref<number>()
const familyId = computed({ get: () => (unions.value.find(({ value }) => value === chosenUnion.value) ?? unions.value[0])?.value, set: (id) => (chosenUnion.value = id) })
const kinds = computed((): { value: Kind; label: string; description: string; disabled?: boolean }[] => [
  { value: 'person', label: 'Fiche individuelle', description: 'Sa vie, sa famille, ses notes et ses sources.' },
  { value: 'family', label: 'Fiche familiale', description: unions.value.length > 0 || !person.value ? 'Un couple, ses parents et ses enfants.' : 'Aucune union connue pour cette personne.', disabled: person.value !== undefined && unions.value.length === 0 },
  { value: 'ancestors', label: 'Liste d’ascendance', description: 'Ses ancêtres, génération par génération.' },
  { value: 'ascent', label: 'Arbre d’ascendance', description: 'Ses ancêtres, dessinés de gauche à droite.' },
  { value: 'descent', label: 'Arbre de descendance', description: 'Ses descendants et leurs conjoints.' },
  { value: 'wheel', label: 'Roue d’ascendance', description: 'Ses ancêtres en cercle, autour de son nom.' },
])
// La fiche familiale d'une personne sans union n'existe pas.
watch([kind, person, unions], () => {
  if (kind.value === 'family' && person.value && unions.value.length === 0) kind.value = 'person'
}, { immediate: true })

// Générations et côté. Le filtre « Ancêtres directs », s'il est allumé, donne le réglage de départ.
const { settings: filter, isOn } = useAncestorFilter(() => treeId)
const side = ref<Side | 'both'>((isOn.value && filter.value.side) || 'both')
const from = ref(isOn.value ? (filter.value.from ?? 1) : 1)
const to = ref(isOn.value ? (filter.value.to ?? Infinity) : Infinity)
/** Documents qui remontent vers les ancêtres. */
const hasSides = computed(() => ['ancestors', 'ascent', 'wheel'].includes(kind.value))
const isDrawing = computed(() => ['ascent', 'descent', 'wheel'].includes(kind.value))
/** Descendance réduite aux ancêtres directs de l'individu racine. */
const isDirect = ref(isOn.value)
const highest = computed(() => {
  let last = 1
  if (!tree.value || !person.value) return last
  if (kind.value === 'descent') return descendantsOf(tree.value, person.value.id)?.generations ?? last
  if (hasSides.value) for (const numbers of ancestorsOf(tree.value, person.value.id).numbers.values()) last = Math.max(last, generationOf(numbers.at(-1)!))
  return last
})
const lastShown = computed(() => Math.min(to.value, highest.value))
const firstShown = computed(() => Math.min(from.value, lastShown.value))
const generations = computed(() => Array.from({ length: highest.value }, (_, index) => ({ value: index + 1, label: `Génération ${index + 1}` })))
const sides = [{ value: 'both', label: 'Les deux côtés' }, { value: 'paternal', label: 'Côté paternel' }, { value: 'maternal', label: 'Côté maternel' }]
const chooseFrom = (value: number) => {
  from.value = value
  if (value > lastShown.value) to.value = value
}
const chooseTo = (value: number) => {
  to.value = value >= highest.value ? Infinity : value
  if (value < from.value) from.value = value
}

interface Layout { paper: Paper; theme: Theme; textSize: TextSize; contents: PrintContent[] }
/** Gardé dans ce navigateur, d'un document à l'autre. */
const layout = stored<Layout>('impression', { paper: 'a4', theme: 'sober', textSize: 'normal', contents: [...PRINT_CONTENTS] }, (value): value is Layout =>
  isRecord(value) && PAPERS.includes(value.paper as Paper) && THEMES.includes(value.theme as Theme) && typeof value.textSize === 'string' && value.textSize in TEXT_SIZES && Array.isArray(value.contents) && value.contents.every((one) => PRINT_CONTENTS.includes(one)))
/** Une affiche n'a de sens que pour un arbre dessiné : les autres documents gardent le papier de la maison. */
const paper = computed((): Paper => (isDrawing.value || HOME_PAPERS.some((one) => one === layout.value.paper) ? layout.value.paper : 'a4'))
const papers = computed(() => (isDrawing.value
  ? [{ value: 'a4', label: 'A4' }, { value: 'a3', label: 'A3' }, { value: 'a2', label: 'Affiche A2, 42 × 59 cm' }, { value: 'a1', label: 'Affiche A1, 59 × 84 cm' }, { value: 'a0', label: 'Affiche A0, 84 × 119 cm' }]
  : [{ value: 'a4', label: 'A4' }, { value: 'a3', label: 'A3, à l’horizontale' }]))
const themes = [{ value: 'sober', label: 'Sobre' }, { value: 'decorative', label: 'Décoratif' }, { value: 'ink', label: 'Noir et blanc, économe en encre' }]
const textSizes = [{ value: 'normal', label: `Normal, ${TEXT_SIZES.normal.body} points` }, { value: 'large', label: `Grand, ${TEXT_SIZES.large.body} points` }]
const CONTENT_LABELS: Record<PrintContent, string> = { dates: 'Dates', places: 'Lieux', jobs: 'Métiers', photos: 'Photos', sosa: 'Numéros Sosa', notes: 'Notes', sources: 'Sources', siblings: 'Frères et sœurs', colors: 'Couleurs des branches' }
const contentItems = computed(() => contentsOf(kind.value)
  // Le noir et blanc n'a pas de couleur à montrer.
  .filter((one) => one !== 'colors' || layout.value.theme !== 'ink')
  .map((value) => ({ value, label: value === 'sosa' && isDrawing.value ? 'Numéros' : CONTENT_LABELS[value] })))
const toggle = (content: PrintContent, isKept: boolean) => {
  layout.value = { ...layout.value, contents: PRINT_CONTENTS.filter((one) => (one === content ? isKept : layout.value.contents.includes(one))) }
}

const subject = computed((): PrintSubject | undefined => {
  if (!person.value) return undefined
  if (kind.value === 'family') return familyId.value === undefined ? undefined : { kind: 'family', familyId: familyId.value }
  if (kind.value === 'person') return { kind: 'person', personId: person.value.id }
  const until = lastShown.value < highest.value && { to: lastShown.value }
  if (kind.value === 'descent') return { kind: 'descent', personId: person.value.id, ...until, ...(isDirect.value && { isDirect: true }) }
  if (kind.value !== 'ancestors') return { kind: kind.value, personId: person.value.id, ...(side.value !== 'both' && { side: side.value }), ...until }
  return {
    kind: 'ancestors', personId: person.value.id, ...(side.value !== 'both' && { side: side.value }),
    ...(firstShown.value > 1 && { from: firstShown.value }), ...until,
  }
})
const request = computed((): PrintRequest | undefined => subject.value && { ...layout.value, subject: subject.value, paper: paper.value })
/** Change aussi quand une fiche est modifiée ailleurs. */
const wanted = computed(() => (request.value && summary.value?.access.canDownload ? JSON.stringify([request.value, tree.value?.version]) : undefined))

const printed = shallowRef<PrintedFile>()
const url = ref('')
const pages = ref(0)
const error = ref('')
const isWorking = ref(false)
const isRealSize = ref(false)
let controller: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined
function abandon() {
  clearTimeout(timer)
  controller?.abort()
}
function forget() {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
}
async function prepare() {
  abandon()
  if (!request.value) return
  const mine = (controller = new AbortController())
  isWorking.value = true
  error.value = ''
  try {
    const next = await printDocument(treeId, request.value, mine.signal)
    if (mine.signal.aborted) return
    forget()
    printed.value = next
    url.value = URL.createObjectURL(new Blob([next.content], { type: 'application/pdf' }))
  } catch (cause) {
    if (mine.signal.aborted) return
    forget()
    printed.value = undefined
    error.value = cause instanceof ApiError ? messageOf(cause) : 'L’aperçu n’a pas pu s’afficher.'
  } finally {
    if (mine === controller) isWorking.value = false
  }
}
// Plusieurs cases cochées à la suite ne demandent qu'un document.
watch(wanted, (next, before) => {
  abandon()
  if (next === undefined) {
    forget()
    printed.value = undefined
    isWorking.value = false
    return
  }
  isWorking.value = true
  timer = setTimeout(() => void prepare(), before === undefined ? 0 : 500)
}, { immediate: true })
onUnmounted(() => {
  abandon()
  forget()
})
watch([kind, personId], () => {
  if (route.name === 'print') void router.replace({ query: { document: NAMES[kind.value], ...(personId.value !== undefined && { personne: personId.value }) } })
})

const facts = computed(() => {
  if (!printed.value || pages.value === 0) return ''
  const { body, small } = printed.value.points
  const size = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
  return `${plural(pages.value, 'page')} ${paper.value.toUpperCase()}, ${formatSize(printed.value.content.byteLength)}. Texte de ${size(body)} points sur le papier, jamais moins de ${size(small)}.`
})
const legend = 'mb-2 text-lg font-semibold text-highlighted'
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else-if="!summary.access.canDownload" as="main" class="flex-1 py-16 text-center">
    <h1 class="text-2xl font-semibold text-highlighted">L’impression n’est pas ouverte pour toi</h1>
    <p class="mt-2 text-muted">Le propriétaire de l’arbre peut l’autoriser, avec le téléchargement.</p>
    <UButton class="mt-6" color="neutral" variant="subtle" :to="{ name: 'tree', params: { treeId } }">Voir l’arbre</UButton>
  </UContainer>
  <UContainer v-else-if="!summary.import" as="main" class="flex-1 py-16 text-center">
    <h1 class="text-2xl font-semibold text-highlighted">Cet arbre est encore vide</h1>
    <UButton class="mt-6" color="neutral" variant="subtle" :to="{ name: 'tree', params: { treeId } }">Voir l’arbre</UButton>
  </UContainer>
  <UContainer v-else as="main" class="flex-1 py-10">
    <RouterLink :to="{ name: 'tree', params: { treeId } }" class="inline-flex items-center gap-2 rounded-sm text-sm text-muted hover:text-default"><TreeDot :color="summary.color" /> {{ summary.name }}</RouterLink>
    <h1 class="mt-1 text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Imprimer</h1>
    <p class="mt-2 max-w-prose text-muted">Choisis un document, regarde l’aperçu, puis télécharge le PDF.<template v-if="!summary.access.seesLiving"> Comme dans l’appli, les personnes vivantes y sont masquées.</template></p>

    <UAlert v-if="treeError && !tree" class="mt-6" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="treeError" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <div v-else class="mt-8 grid items-start gap-x-10 gap-y-8 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <form class="space-y-7" @submit.prevent>
        <section aria-labelledby="who-title">
          <h2 id="who-title" :class="legend">Pour qui ?</h2>
          <div class="space-y-3 rounded-xl p-4 ring ring-default">
            <div v-if="person" class="flex flex-wrap items-center justify-between gap-3">
              <p class="min-w-0"><span class="font-medium break-words text-highlighted">{{ displayName(person) }}</span> <span class="text-sm text-muted tabular-nums">{{ person.life }}</span></p>
              <UButton color="neutral" variant="subtle" @click="isPicking = !isPicking">{{ isPicking ? 'Fermer' : 'Changer' }}</UButton>
            </div>
            <PersonPicker v-if="tree && (!person || isPicking)" :tree-id="treeId" @choose="choose" />
          </div>
        </section>

        <URadioGroup v-model="kind" legend="Quel document ?" :items="kinds" variant="card" :ui="{ legend }" />
        <UFormField v-if="kind === 'family' && unions.length > 1" label="Quelle union ?">
          <USelect v-model="familyId" :items="unions" size="lg" class="w-full" />
        </UFormField>
        <div v-if="hasSides || kind === 'descent'" class="space-y-4">
          <UFormField v-if="hasSides" label="Côté"><USelect v-model="side" :items="sides" size="lg" class="w-full" /></UFormField>
          <div v-if="kind === 'ancestors'" class="grid grid-cols-2 gap-3">
            <UFormField label="De la"><USelect :model-value="firstShown" :items="generations" size="lg" class="w-full" @update:model-value="chooseFrom(Number($event))" /></UFormField>
            <UFormField label="À la"><USelect :model-value="lastShown" :items="generations" size="lg" class="w-full" @update:model-value="chooseTo(Number($event))" /></UFormField>
          </div>
          <UFormField v-else label="Jusqu’à la"><USelect :model-value="lastShown" :items="generations" size="lg" class="w-full" @update:model-value="chooseTo(Number($event))" /></UFormField>
          <UCheckbox v-if="kind === 'descent' && summary.root" v-model="isDirect" size="lg" label="Ancêtres directs seulement" :description="`Seulement la lignée qui mène à ${summary.root.name}.`" />
        </div>

        <fieldset>
          <legend :class="legend">Avec quoi ?</legend>
          <div class="grid grid-cols-2 gap-3">
            <UCheckbox v-for="{ value, label } in contentItems" :key="value" :label="label" size="lg" :model-value="layout.contents.includes(value)" @update:model-value="toggle(value, $event === true)" />
          </div>
        </fieldset>

        <div class="space-y-4">
          <UFormField label="Papier"><USelect :model-value="paper" :items="papers" size="lg" class="w-full" @update:model-value="layout = { ...layout, paper: $event as Paper }" /></UFormField>
          <UFormField label="Style"><USelect :model-value="layout.theme" :items="themes" size="lg" class="w-full" @update:model-value="layout = { ...layout, theme: $event as Theme }" /></UFormField>
          <UFormField label="Taille du texte" :help="isDrawing ? 'Un petit arbre grandit pour remplir sa feuille.' : undefined"><USelect :model-value="layout.textSize" :items="textSizes" size="lg" class="w-full" @update:model-value="layout = { ...layout, textSize: $event as TextSize }" /></UFormField>
        </div>
      </form>

      <section aria-labelledby="preview-title" :aria-busy="isWorking" class="min-w-0 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="preview-title" class="text-lg font-semibold text-highlighted">Aperçu</h2>
          <div v-if="url" class="flex flex-wrap gap-2">
            <UButton color="neutral" variant="ghost" :icon="isRealSize ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'" @click="isRealSize = !isRealSize">{{ isRealSize ? 'Voir la page entière' : 'Taille réelle' }}</UButton>
            <UButton color="neutral" variant="subtle" icon="i-lucide-external-link" :href="url" target="_blank" external :disabled="isWorking">Ouvrir</UButton>
            <UButton icon="i-lucide-download" :href="url" external :download="printed?.fileName" :disabled="isWorking">Télécharger le PDF</UButton>
          </div>
        </div>
        <p v-if="!subject && tree" class="text-muted">Choisis d’abord une personne.</p>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: prepare }]" />
        <p v-if="isWorking" class="flex items-center gap-2 text-muted" role="status"><UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Préparation du document…</p>
        <p v-else-if="facts" class="text-muted" data-testid="facts">{{ facts }}</p>
        <UAlert v-if="printed && printed.leftOut > 0 && !isWorking" color="warning" variant="subtle" icon="i-lucide-image-off" :description="`${plural(printed.leftOut, 'image n’a', 'images n’ont')} pas pu entrer dans le document : trop lourde, abîmée ou dans un format qui ne s’imprime pas.`" />
        <PdfPreview v-if="printed" class="transition-opacity" :class="isWorking && 'opacity-50'" :content="printed.content" :is-real-size="isRealSize" @pages="pages = $event" @failed="error = 'L’aperçu n’a pas pu s’afficher. Tu peux quand même télécharger le PDF.'" />
      </section>
    </div>
  </UContainer>
</template>
