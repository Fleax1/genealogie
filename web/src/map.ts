import { BRANCHES, type Branch } from '../../core/ancestors.ts'
import { frenchName, type Gazetteer, type Located, type Position } from '../../core/gazetteer.ts'
import { eventLabel } from '../../core/labels.ts'
import { MAP_KINDS, type MapKind, type PathStep } from '../../core/map-events.ts'
import { curveBetween } from '../../core/map-moves.ts'
import type { AtlasLabel } from './atlas.ts'
import { stored } from './stored.ts'

export const KIND_LOOKS: Record<MapKind, { label: string; icon: string }> = {
  birth: { label: 'Naissances', icon: 'i-lucide-baby' },
  marriage: { label: 'Mariages', icon: 'i-lucide-gem' },
  death: { label: 'Décès', icon: 'i-lucide-cross' },
  job: { label: 'Métiers', icon: 'i-lucide-hammer' },
  other: { label: 'Résidences et autres', icon: 'i-lucide-house' },
}
/** Sortes d'événements affichées, communes à tous les arbres. */
export const shownKinds = stored<MapKind[]>('carte.sortes', [...MAP_KINDS], (value): value is MapKind[] => Array.isArray(value) && value.length > 0 && value.every((one) => MAP_KINDS.includes(one as MapKind)))

export const stepLabel = ({ tag, kind, text, childId }: PathStep) => (childId !== undefined ? 'Naissance d’un enfant' : kind === 'job' && text ? `Métier : ${text}` : eventLabel(tag))

/** Pourquoi un point est approximatif. undefined s'il est sûr. */
export function doubtOf({ level, isUnsure, name, source }: Located): string | undefined {
  if (isUnsure && source) return 'Position approximative, choisie à la main.'
  if (level === 'zone') return `Origine vague, « ${name} ». Le point est au milieu de cette région du monde.`
  if (level === 'country') return `${isUnsure ? 'Ancien pays, situé dans le pays actuel' : 'Seul le pays est connu'} (${name}). Le point est en son milieu.`
  if (level === 'region' || level === 'area') return `Seule la région est connue (${name}). Le point est en son milieu.`
  return isUnsure ? `Lieu peu précis, ou nom porté par plusieurs communes. Le point est à ${name}.` : undefined
}

export const formatKm = (km: number) => (km < 1 ? 'même commune' : `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: km < 10 ? 1 : 0 }).format(km)} km`)

/** Écarte les courbes de deux branches qui suivent le même trajet. */
export const branchCurve = (from: Position, to: Position, branch: Branch) => curveBetween(from, to, 32, 1 + 0.45 * BRANCHES.indexOf(branch))
/** Début d'une courbe, jusqu'à cette part du trajet. */
export function partOf(points: readonly Position[], part: number): Position[] {
  const at = part * (points.length - 1)
  const whole = Math.floor(at)
  const [one, next] = [points[whole]!, points[whole + 1]]
  const head = points.slice(0, whole + 1)
  return next ? [...head, [one[0] + (next[0] - one[0]) * (at - whole), one[1] + (next[1] - one[1]) * (at - whole)]] : head
}

/** Du zoom le plus lointain au plus proche, combien de communes d'un pays peuvent afficher leur nom. */
const TIERS: [zoom: number, count: number][] = [[4.6, 12], [5.6, 60], [6.8, 300], [8, 1500], [9.2, 8000], [10.4, Infinity]]
/** Noms du fond de carte : pays et grandes villes du monde, puis communes des pays de l'arbre. */
export function baseLabels({ world, countries }: Gazetteer, detailed: readonly string[]): AtlasLabel[] {
  const names = new Intl.DisplayNames('fr', { type: 'region' })
  return [
    ...Object.entries(world.countries).filter(([code]) => !detailed.includes(code)).map(([code, at]) => ({ at, name: names.of(code) ?? code, zoom: 2.8, rank: 0 })),
    ...world.cities.filter(([, country]) => !detailed.includes(country)).map(([name, country, latitude, longitude], rank) => ({ at: [latitude, longitude] as const, name: frenchName(country, name), zoom: rank < 100 ? 4 : 5.4, rank: rank + 1 })),
    ...detailed.flatMap((code) => (countries.get(code)?.towns ?? []).map(({ name, at }, rank) => ({ at, name: frenchName(code, name), zoom: TIERS.find(([, count]) => rank < count)![0], rank }))),
  ]
}
