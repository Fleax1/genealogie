import { computed, onScopeDispose, ref, watch } from 'vue'
import { BRANCHES, branchOf, type Ancestors, type Branch } from '../../../core/tree/ancestors.ts'
import { jdnToGregorian } from '../../../core/dates/calendars.ts'
import type { Position } from '../../../core/places/gazetteer.ts'
import { spotKey } from '../../../core/places/map-events.ts'
import { flowsOf, summarizeMoves, type Flow, type Home, type Journey } from '../../../core/places/map-moves.ts'
import type { AtlasDot, AtlasLine } from './atlas.ts'
import { branchCurve, partOf } from './map.ts'
import { factsIn } from '../data/statistics.ts'
import type { LoadedTree } from '../data/tree-data.ts'

export const SPEEDS = [0.5, 1, 2] as const
/** Durée d'une génération à vitesse normale : le trajet, puis un arrêt pour lire. */
const STEP_MS = 2600
const MOVING_PART = 0.7

export interface JourneySource {
  tree: LoadedTree
  ancestors: Ancestors
  journey: Journey
  /** Couleurs prêtes pour la carte. */
  colorOf: (branch: Branch | undefined) => string
  isShown: (branch: Branch) => boolean
}

/** Lecture des déplacements, de la génération la plus ancienne à la racine. */
export function useJourney(source: () => JourneySource | undefined) {
  const isPlaying = ref(false)
  const speed = ref(1)
  const time = ref(0)
  const isStill = matchMedia('(prefers-reduced-motion: reduce)')

  const moves = computed(() => source()?.journey.moves.filter(({ branch }) => source()!.isShown(branch)) ?? [])
  const highest = computed(() => moves.value.reduce((max, { generation }) => Math.max(max, generation), 1))
  const last = computed(() => highest.value - 1)
  // La carte s'ouvre sur tous les trajets. « Lire » reprend du début.
  watch([() => source()?.journey, highest], () => {
    isPlaying.value = false
    time.value = last.value
  }, { immediate: true })

  const step = computed({
    get: () => Math.min(last.value, Math.floor(time.value)),
    set: (value: number) => {
      isPlaying.value = false
      time.value = Math.max(0, Math.min(last.value, value))
    },
  })
  /** Génération d'arrivée montrée. La racine est la première. */
  const generation = computed(() => highest.value - step.value)
  const isWhole = computed(() => step.value === last.value && !isPlaying.value)

  let frame = 0
  let before = 0
  function tick(now: number) {
    const next = time.value + (Math.min(100, now - before) * speed.value) / STEP_MS
    before = now
    if (next >= last.value) {
      time.value = last.value
      isPlaying.value = false
      return
    }
    time.value = next
    frame = requestAnimationFrame(tick)
  }
  watch(isPlaying, (is) => {
    cancelAnimationFrame(frame)
    if (!is) return
    if (time.value >= last.value) time.value = 0
    before = performance.now()
    frame = requestAnimationFrame(tick)
  })
  onScopeDispose(() => cancelAnimationFrame(frame))
  function toggle() {
    if (isPlaying.value) time.value = Math.floor(time.value)
    isPlaying.value = !isPlaying.value
  }

  const curves = computed(() => flowsOf(moves.value).map((flow) => ({ flow, points: branchCurve(flow.from, flow.to, flow.branch) })))
  const looks = ({ branch, moves: own, isApproximate }: Flow) => ({ color: source()!.colorOf(branch), width: 2 + Math.min(4, Math.log2(own.length) * 1.2), isDashed: isApproximate })
  /** Trajets terminés. Les plus anciens s'effacent peu à peu. */
  const lines = computed((): AtlasLine[] => curves.value.filter(({ flow }) => flow.generation > generation.value).map(({ flow, points }) => ({
    ...looks(flow), points, opacity: isWhole.value ? 0.8 : Math.max(0.22, 0.95 - 0.24 * (flow.generation - generation.value - 1)),
  })))
  const part = computed(() => {
    if (!isPlaying.value || isStill.matches) return 0
    const at = Math.min(1, (time.value - Math.floor(time.value)) / MOVING_PART)
    return at * at * (3 - 2 * at)
  })
  const leaving = computed(() => (isPlaying.value ? curves.value.filter(({ flow }) => flow.generation === generation.value) : []))
  const movingLines = computed((): AtlasLine[] => (part.value > 0 ? leaving.value.map(({ flow, points }) => ({ ...looks(flow), points: partOf(points, part.value), opacity: 0.95 })) : []))
  const movingDots = computed((): AtlasDot[] => movingLines.value.map(({ points, color, width }) => ({ key: '', at: points.at(-1)!, color, size: 4 + width, opacity: 1, label: '', name: '' })))

  /** Personnes déjà vues à chaque endroit, depuis la génération la plus ancienne. */
  const stops = computed(() => {
    const found = new Map<string, { at: Position; name: string; latest: number; homes: Map<number, Home>; branches: Set<Branch> }>()
    const current = source()
    if (!current) return found
    for (const [own, homes] of current.journey.homes) {
      if (own < generation.value) continue
      for (const home of homes) {
        const branches = new Set((current.ancestors.numbers.get(home.id) ?? []).flatMap((sosa) => branchOf(sosa) ?? []).filter(current.isShown))
        if (own > 1 && branches.size === 0) continue
        const key = spotKey(home.located)
        const stop = found.get(key) ?? { at: home.located.at, name: home.located.name, latest: own, homes: new Map(), branches: new Set<Branch>() }
        stop.latest = Math.min(stop.latest, own)
        stop.homes.set(home.id, home)
        for (const branch of branches) stop.branches.add(branch)
        found.set(key, stop)
      }
    }
    return found
  })
  const dots = computed((): AtlasDot[] => [...stops.value].map(([key, { at, name, latest, homes, branches }]) => ({
    key, at, name: name.split(',')[0]!, size: 6 + Math.min(16, Math.sqrt(homes.size) * 3), label: homes.size > 1 ? String(homes.size) : '',
    color: source()!.colorOf(branches.size === 1 ? BRANCHES.find((branch) => branches.has(branch)) : undefined),
    opacity: isWhole.value || latest === generation.value ? 1 : 0.5,
  })))

  /** Ce que montre l'écran, en mots. */
  const summary = computed(() => {
    const current = source()
    const homes = current?.journey.homes.get(generation.value) ?? []
    const { moment } = current ? factsIn(current.tree) : {}
    const days = homes.flatMap(({ id }) => moment?.(current!.tree.personOf.get(id)?.birth)?.day ?? []).sort((a, b) => a - b)
    const middle = days[Math.floor(days.length / 2)]
    return {
      homes: homes.length,
      year: middle === undefined ? undefined : jdnToGregorian(Math.floor(middle)).year,
      arrivals: summarizeMoves(moves.value.filter((move) => move.generation === generation.value + 1)),
      all: summarizeMoves(moves.value),
    }
  })
  return { isPlaying, speed, step, last, generation, isWhole, toggle, moves, lines, dots, movingLines, movingDots, stops, summary }
}
