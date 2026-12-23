<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ancestorsOf, generationOf, type Side } from '../../../core/tree/ancestors.ts'
import { descendantsOf } from '../../../core/tree/descendants.ts'
import { displayName } from '../../../core/text/names.ts'
import { contentsOf, HOME_PAPERS, isDrawnKind, MAX_BOOK_TITLE, MAX_PREFACE, PAPERS, PRINT_CONTENTS, TEXT_SIZES, THEMES, type BookSubject, type Paper, type PrintContent, type PrintRequest, type PrintSubject, type TextSize, type Theme } from '../../../core/print/print.ts'
import { fullLinkLabel, relationshipBetween } from '../../../core/tree/relationship.ts'
import { THEME_LABELS, THEMES as STAT_THEMES, type Theme as StatTheme } from '../../../core/statistics/stat-source.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import { ApiError, printDocument, type PrintedFile } from '../api.ts'
import MissingTree from '../components/research/MissingTree.vue'
import PdfPreview from '../components/acts/PdfPreview.vue'
import PersonPicker from '../components/editor/PersonPicker.vue'
import TreeDot from '../components/tree/TreeDot.vue'
import { usePrintedWhole } from '../ui/print-whole.ts'
import { isRecord, stored } from '../data/stored.ts'
import { useTreeData } from '../data/tree-data.ts'
import { formatSize, messageOf, plural, summaryOf } from '../data/trees.ts'

type Kind = PrintSubject['kind']
type Way = BookSubject['way']
/** Nom de chaque document dans l'adresse de la page. */
const NAMES: Record<Kind, string> = { book: 'livre', person: 'fiche', family: 'famille', ancestors: 'ascendance', ascent: 'arbre-ascendance', descent: 'arbre-descendance', wheel: 'roue', link: 'lien', statistics: 'statistiques', missing: 'lacunes' }

const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { tree, error: treeError, reload } = useTreeData(() => treeId)

const kind = ref<Kind>((Object.keys(NAMES) as Kind[]).find((one) => NAMES[one] === route.query.document) ?? 'person')
const personId = ref<number | undefined>(Number(route.query.personne) || undefined)
watch(() => summary.value?.root?.id, (root) => (personId.value ??= root), { immediate: true })
const person = computed(() => (personId.value === undefined ? undefined : tree.value?.personOf.get(personId.value)))
/** Document sur toutes les personnes : aucune à choisir. */
const isWhole = computed(() => kind.value === 'statistics' || kind.value === 'missing')

// Seconde personne d'un lien de parenté, et lien à dessiner quand il y en a plusieurs.
const otherId = ref<number | undefined>(Number(route.query.avec) || undefined)
const other = computed(() => (otherId.value === undefined ? undefined : tree.value?.personOf.get(otherId.value)))
const chosenLink = ref<number | 'all'>(route.query.lien === 'tous' ? 'all' : Math.max(0, (Number(route.query.lien) || 1) - 1))
const links = computed(() => {
  if (kind.value !== 'link' || !tree.value || !person.value || !other.value) return []
  const found = relationshipBetween(tree.value, person.value.id, other.value.id)
  if (found.type !== 'blood' || found.links.length < 2) return []
  const { id } = person.value
  return [{ value: 'all' as const, label: 'Tous, un par un' }, ...found.links.map((one, rank) => ({ value: rank, label: `${rank + 1}. ${fullLinkLabel(tree.value!, id, one)}${rank === 0 ? ', le plus proche' : ''}` }))]
})
const link = computed({ get: () => (links.value.some(({ value }) => value === chosenLink.value) ? chosenLink.value : 0), set: (value) => (chosenLink.value = value) })

type Slot = 'person' | 'other'
const slots = computed(() => [{ slot: 'person' as const, person: person.value }, ...(kind.value === 'link' ? [{ slot: 'other' as const, person: other.value }] : [])])
/** Personne en cours de choix. Sans réponse, la première qui manque. */
const picking = ref<Slot>()
const asked = computed(() => picking.value ?? slots.value.find((one) => !one.person)?.slot)
function choose(slot: Slot, { id }: { id: number }) {
  if (slot === 'person') personId.value = id
  else otherId.value = id
  chosenLink.value = 0
  picking.value = undefined
}

// Statistiques et lacunes : les réglages de leur écran.
const { statisticsPeople, missingPeople, statistics, missing } = usePrintedWhole(treeId)
const askedThemes = String(route.query.themes ?? '').split(',')
const statThemes = ref<StatTheme[]>(STAT_THEMES.filter((one) => askedThemes.includes(one)))
if (statThemes.value.length === 0) statThemes.value = [...STAT_THEMES]
const toggleTheme = (theme: StatTheme, isKept: boolean) => (statThemes.value = STAT_THEMES.filter((one) => (one === theme ? isKept : statThemes.value.includes(one))))
/** Seulement les personnes à qui il manque quelque chose. */
const isSought = ref(true)

const unions = computed(() => (personId.value === undefined ? [] : (tree.value?.unions.get(personId.value) ?? [])).map(({ id, partners }) => ({
  value: id, label: `Avec ${partners.filter((one) => one !== personId.value).map((one) => displayName(tree.value?.personOf.get(one))).join(' et ') || 'un parent inconnu'}`,
})))
const chosenUnion = ref<number>()
const familyId = computed({ get: () => (unions.value.find(({ value }) => value === chosenUnion.value) ?? unions.value[0])?.value, set: (id) => (chosenUnion.value = id) })
const kinds = computed((): { value: Kind; label: string; description: string; disabled?: boolean }[] => [
  { value: 'book', label: 'Livre de famille', description: 'Toute une branche racontée, avec ses photos et ses actes. À offrir.' },
  { value: 'person', label: 'Fiche individuelle', description: 'Sa vie, sa famille, ses notes et ses sources.' },
  { value: 'family', label: 'Fiche familiale', description: unions.value.length > 0 || !person.value ? 'Un couple, ses parents et ses enfants.' : 'Aucune union connue pour cette personne.', disabled: person.value !== undefined && unions.value.length === 0 },
  { value: 'ancestors', label: 'Liste d’ascendance', description: 'Ses ancêtres, génération par génération.' },
  { value: 'ascent', label: 'Arbre d’ascendance', description: 'Ses ancêtres, dessinés de gauche à droite.' },
  { value: 'descent', label: 'Arbre de descendance', description: 'Ses descendants et leurs conjoints.' },
  { value: 'wheel', label: 'Roue d’ascendance', description: 'Ses ancêtres en cercle, autour de son nom.' },
  { value: 'link', label: 'Lien de parenté', description: 'Le chemin entre deux personnes.' },
  { value: 'statistics', label: 'Statistiques', description: 'Les graphiques des thèmes choisis.' },
  { value: 'missing', label: 'Informations manquantes', description: 'Ce qu’il reste à chercher, avec des cases à cocher.' },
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
// Livre : vers les ancêtres ou les descendants, avec des mots écrits par l'utilisateur.
const way = ref<Way>(route.query.sens === 'descendants' ? 'descendants' : 'ancestors')
const ways = [{ value: 'ancestors', label: 'Ses ancêtres' }, { value: 'descendants', label: 'Ses descendants' }]
interface BookWords { title: string; preface: string }
/** Gardé dans ce navigateur, pour chaque arbre : les mots de chaque livre, et le choix sur les personnes vivantes. */
const books = stored<{ hidesLiving: boolean; words: Record<string, BookWords> }>(`livre.${treeId}`, { hidesLiving: false, words: {} }, (value): value is { hidesLiving: boolean; words: Record<string, BookWords> } =>
  isRecord(value) && typeof value.hidesLiving === 'boolean' && isRecord(value.words) && Object.values(value.words).every((one) => isRecord(one) && typeof one.title === 'string' && typeof one.preface === 'string'))
const words = computed((): BookWords => books.value.words[`${personId.value}.${way.value}`] ?? { title: '', preface: '' })
const write = (next: Partial<BookWords>) => {
  books.value = { ...books.value, words: { ...books.value.words, [`${personId.value}.${way.value}`]: { ...words.value, ...next } } }
}
const bookTitle = computed({ get: () => words.value.title, set: (title) => write({ title }) })
const preface = computed({ get: () => words.value.preface, set: (preface) => write({ preface }) })
const hidesLiving = computed({ get: () => books.value.hidesLiving, set: (hidesLiving) => (books.value = { ...books.value, hidesLiving }) })

/** Documents qui remontent vers les ancêtres. */
const hasSides = computed(() => ['ancestors', 'ascent', 'wheel'].includes(kind.value) || (kind.value === 'book' && way.value === 'ancestors'))
const goesDown = computed(() => kind.value === 'descent' || (kind.value === 'book' && way.value === 'descendants'))
const isDrawing = computed(() => isDrawnKind(kind.value))
/** Descendance réduite aux ancêtres directs de l'individu racine. */
const isDirect = ref(isOn.value)
const highest = computed(() => {
  let last = 1
  if (!tree.value || !person.value) return last
  if (goesDown.value) return descendantsOf(tree.value, person.value.id)?.generations ?? last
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
const layoutOf = (key: string, theme: Theme) => stored<Layout>(key, { paper: 'a4', theme, textSize: 'normal', contents: [...PRINT_CONTENTS] }, (value): value is Layout =>
  isRecord(value) && PAPERS.includes(value.paper as Paper) && THEMES.includes(value.theme as Theme) && typeof value.textSize === 'string' && value.textSize in TEXT_SIZES && Array.isArray(value.contents) && value.contents.every((one) => PRINT_CONTENTS.includes(one)))
const usualLayout = layoutOf('impression', 'sober')
/** Un livre est fait pour être offert : il a ses propres réglages, et part du style décoratif. */
const bookLayout = layoutOf('impression.livre', 'decorative')
const layout = computed({ get: () => (kind.value === 'book' ? bookLayout : usualLayout).value, set: (next) => ((kind.value === 'book' ? bookLayout : usualLayout).value = next) })
/** Une affiche n'a de sens que pour un arbre dessiné : les autres documents gardent le papier de la maison. */
const paper = computed((): Paper => kind.value === 'book' ? 'a4' : (isDrawing.value || HOME_PAPERS.some((one) => one === layout.value.paper) ? layout.value.paper : 'a4'))
const papers = computed(() => (isDrawing.value
  ? [{ value: 'a4', label: 'A4' }, { value: 'a3', label: 'A3' }, { value: 'a2', label: 'Affiche A2, 42 × 59 cm' }, { value: 'a1', label: 'Affiche A1, 59 × 84 cm' }, { value: 'a0', label: 'Affiche A0, 84 × 119 cm' }]
  : [{ value: 'a4', label: 'A4' }, { value: 'a3', label: 'A3, à l’horizontale' }]))
const themes = [{ value: 'sober', label: 'Sobre' }, { value: 'decorative', label: 'Décoratif' }, { value: 'ink', label: 'Noir et blanc, économe en encre' }]
const textSizes = [{ value: 'normal', label: `Normal, ${TEXT_SIZES.normal.body} points` }, { value: 'large', label: `Grand, ${TEXT_SIZES.large.body} points` }]
const CONTENT_LABELS: Record<PrintContent, string> = { dates: 'Dates', places: 'Lieux', jobs: 'Métiers', photos: 'Photos', sosa: 'Numéros Sosa', notes: 'Notes', sources: 'Sources', siblings: 'Frères et sœurs', acts: 'Images et textes des actes', colors: 'Couleurs des branches' }
const contentItems = computed(() => contentsOf(kind.value)
  // Le noir et blanc n'a pas de couleur à montrer.
  .filter((one) => one !== 'colors' || layout.value.theme !== 'ink')
  // Les actes suivent les sources ; un livre de descendance raconte déjà les frères et sœurs.
  .filter((one) => kind.value !== 'book' || (one === 'acts' ? layout.value.contents.includes('sources') : one !== 'siblings' || way.value === 'ancestors'))
  .map((value) => ({ value, label: value === 'sosa' && isDrawing.value ? 'Numéros' : CONTENT_LABELS[value] })))
const toggle = (content: PrintContent, isKept: boolean) => {
  layout.value = { ...layout.value, contents: PRINT_CONTENTS.filter((one) => (one === content ? isKept : layout.value.contents.includes(one))) }
}

const subject = computed((): PrintSubject | undefined => {
  if (kind.value === 'statistics') return tree.value && statThemes.value.length > 0 ? statistics(statThemes.value) : undefined
  if (kind.value === 'missing') return tree.value && missing(isSought.value)
  if (!person.value) return undefined
  if (kind.value === 'link') return other.value && { kind: 'link', personId: person.value.id, otherId: other.value.id, ...(link.value !== 0 && { link: link.value }) }
  if (kind.value === 'family') return familyId.value === undefined ? undefined : { kind: 'family', familyId: familyId.value }
  if (kind.value === 'person') return { kind: 'person', personId: person.value.id }
  const until = lastShown.value < highest.value && { to: lastShown.value }
  if (kind.value === 'book') {
    return {
      kind: 'book', personId: person.value.id, way: way.value, ...(way.value === 'ancestors' && side.value !== 'both' && { side: side.value }), ...until,
      ...(summary.value?.access.seesLiving && hidesLiving.value && { hidesLiving: true }),
      ...(bookTitle.value.trim() && { title: bookTitle.value.trim() }), ...(preface.value.trim() && { preface: preface.value.trim() }),
    }
  }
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
watch([kind, personId, otherId, chosenLink, statThemes, way], () => {
  if (route.name !== 'print') return
  void router.replace({ query: {
    document: NAMES[kind.value], ...(!isWhole.value && personId.value !== undefined && { personne: personId.value }),
    ...(kind.value === 'link' && otherId.value !== undefined && { avec: otherId.value, ...(chosenLink.value !== 0 && { lien: chosenLink.value === 'all' ? 'tous' : chosenLink.value + 1 }) }),
    ...(kind.value === 'book' && way.value === 'descendants' && { sens: 'descendants' }),
    ...(kind.value === 'statistics' && statThemes.value.length < STAT_THEMES.length && { themes: statThemes.value.join(',') }),
  } })
})
/** Ce qu'il reste à choisir. */
const todo = computed(() => {
  if (subject.value || !tree.value) return ''
  if (kind.value === 'statistics') return 'Choisis au moins un thème.'
  return person.value ? 'Choisis la seconde personne.' : 'Choisis d’abord une personne.'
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
          <div v-if="isWhole" class="space-y-3 rounded-xl bg-default p-4 ring ring-default">
            <p class="font-medium break-words text-highlighted first-letter:uppercase" data-testid="people">{{ kind === 'statistics' ? statisticsPeople : missingPeople }}</p>
            <p class="text-sm text-muted">{{ kind === 'statistics' ? 'Ce sont les réglages de l’écran Statistiques.' : 'Ce sont les filtres, l’ordre et les colonnes de l’écran Lacunes.' }}</p>
            <UButton color="neutral" variant="subtle" :to="{ name: kind === 'statistics' ? 'statistics' : 'missing', params: { treeId } }">Changer ces réglages</UButton>
          </div>
          <div v-else class="space-y-3 rounded-xl bg-default p-4 ring ring-default">
            <template v-for="one in slots" :key="one.slot">
              <div v-if="one.person" class="flex flex-wrap items-center justify-between gap-3">
                <p class="min-w-0"><span v-if="one.slot === 'other'" class="text-muted">avec </span><span class="font-medium break-words text-highlighted">{{ displayName(one.person) }}</span> <span class="text-sm text-muted tabular-nums">{{ one.person.life }}</span></p>
                <UButton color="neutral" variant="subtle" :aria-label="one.slot === 'other' ? 'Changer la seconde personne' : undefined" @click="picking = picking === one.slot ? undefined : one.slot">{{ picking === one.slot ? 'Fermer' : 'Changer' }}</UButton>
              </div>
              <p v-else-if="one.slot === 'other'" class="font-medium text-highlighted">Lien avec qui ?</p>
              <PersonPicker v-if="tree && asked === one.slot" :key="one.slot" :tree-id="treeId" @choose="choose(one.slot, $event)" />
            </template>
          </div>
        </section>

        <URadioGroup v-model="kind" legend="Quel document ?" :items="kinds" variant="card" :ui="{ legend }" />
        <UFormField v-if="kind === 'family' && unions.length > 1" label="Quelle union ?">
          <USelect v-model="familyId" :items="unions" size="lg" class="w-full" />
        </UFormField>
        <UFormField v-if="links.length > 0" label="Quel lien ?" :help="link === 'all' ? undefined : 'Les autres sont nommés sous le dessin.'">
          <USelect v-model="link" :items="links" size="lg" class="w-full" />
        </UFormField>
        <fieldset v-if="kind === 'statistics'">
          <legend :class="legend">Quels thèmes ?</legend>
          <div class="grid grid-cols-2 gap-3">
            <UCheckbox v-for="theme in STAT_THEMES" :key="theme" :label="THEME_LABELS[theme]" size="lg" :model-value="statThemes.includes(theme)" @update:model-value="toggleTheme(theme, $event === true)" />
          </div>
        </fieldset>
        <UCheckbox v-if="kind === 'missing'" v-model="isSought" size="lg" label="Seulement les personnes à compléter" description="Sans celles à qui rien ne manque dans ces colonnes." />
        <URadioGroup v-if="kind === 'book'" v-model="way" legend="Qui raconter ?" :items="ways" size="lg" :ui="{ legend }" />
        <div v-if="hasSides || goesDown" class="space-y-4">
          <UFormField v-if="hasSides" label="Côté"><USelect v-model="side" :items="sides" size="lg" class="w-full" /></UFormField>
          <div v-if="kind === 'ancestors'" class="grid grid-cols-2 gap-3">
            <UFormField label="De la"><USelect :model-value="firstShown" :items="generations" size="lg" class="w-full" @update:model-value="chooseFrom(Number($event))" /></UFormField>
            <UFormField label="À la"><USelect :model-value="lastShown" :items="generations" size="lg" class="w-full" @update:model-value="chooseTo(Number($event))" /></UFormField>
          </div>
          <UFormField v-else label="Jusqu’à la"><USelect :model-value="lastShown" :items="generations" size="lg" class="w-full" @update:model-value="chooseTo(Number($event))" /></UFormField>
          <UCheckbox v-if="kind === 'descent' && summary.root" v-model="isDirect" size="lg" label="Ancêtres directs seulement" :description="`Seulement la lignée qui mène à ${summary.root.name}.`" />
        </div>

        <div v-if="kind === 'book'" class="space-y-4">
          <UFormField label="Titre du livre" help="Vide, le titre est écrit pour toi."><UInput v-model.lazy="bookTitle" :maxlength="MAX_BOOK_TITLE" size="lg" class="w-full" /></UFormField>
          <UFormField label="Un mot pour commencer" help="Une dédicace, une histoire. Sur sa propre page, après la couverture."><UTextarea v-model.lazy="preface" :maxlength="MAX_PREFACE" :rows="4" autoresize :maxrows="12" size="lg" class="w-full" /></UFormField>
          <UCheckbox v-if="summary.access.seesLiving" v-model="hidesLiving" size="lg" label="Masquer les personnes vivantes" description="Leur nom, leurs dates et leurs photos ne seront pas dans le livre." />
        </div>

        <fieldset v-if="contentItems.length > 0">
          <legend :class="legend">Avec quoi ?</legend>
          <div class="grid grid-cols-2 gap-3">
            <UCheckbox v-for="{ value, label } in contentItems" :key="value" :label="label" size="lg" :model-value="layout.contents.includes(value)" @update:model-value="toggle(value, $event === true)" />
          </div>
        </fieldset>

        <div class="space-y-4">
          <UFormField v-if="kind !== 'book'" label="Papier"><USelect :model-value="paper" :items="papers" size="lg" class="w-full" @update:model-value="layout = { ...layout, paper: $event as Paper }" /></UFormField>
          <UFormField label="Style"><USelect :model-value="layout.theme" :items="themes" size="lg" class="w-full" @update:model-value="layout = { ...layout, theme: $event as Theme }" /></UFormField>
          <UFormField label="Taille du texte" :help="isDrawing ? 'Un petit dessin grandit pour remplir sa feuille.' : undefined"><USelect :model-value="layout.textSize" :items="textSizes" size="lg" class="w-full" @update:model-value="layout = { ...layout, textSize: $event as TextSize }" /></UFormField>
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
        <p v-if="todo" class="text-muted">{{ todo }}</p>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: prepare }]" />
        <p v-if="isWorking" class="flex items-center gap-2 text-muted" role="status"><UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Préparation du document…</p>
        <p v-else-if="facts" class="text-muted" data-testid="facts">{{ facts }}</p>
        <UAlert v-if="printed && printed.leftOut > 0 && !isWorking" color="warning" variant="subtle" icon="i-lucide-image-off" :description="`${plural(printed.leftOut, 'image n’a', 'images n’ont')} pas pu entrer dans le document : trop lourde, abîmée ou dans un format qui ne s’imprime pas.`" />
        <PdfPreview v-if="printed" class="transition-opacity" :class="isWorking && 'opacity-50'" :content="printed.content" :is-real-size="isRealSize" @pages="pages = $event" @failed="error = 'L’aperçu n’a pas pu s’afficher. Tu peux quand même télécharger le PDF.'" />
      </section>
    </div>
  </UContainer>
</template>
