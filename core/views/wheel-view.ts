import { branchOf, generationOf, parentageOf, type Branch } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { isDraftId, isDraftLink } from '../tree/drafts.ts'
import type { Box } from './tree-drawing.ts'

/** Au-delà, un secteur est trop fin pour un nom. */
export const MAX_WHEEL = 10
/** Rayon extérieur de chaque génération. */
const RADII = [78, 166, 254, 342, 434, 566, 698, 830, 966, 1106]
const PADDING = 9

export interface WheelSector {
  sosa: bigint
  generation: number
  /** Absent pour un parent inconnu. */
  id?: number
  /** « Père inconnu », et l'enfant dont le parent manque. */
  relation?: string
  childId?: number
  sex?: string | undefined
  branch: Branch | undefined
  /** Degrés, dans le sens des aiguilles d'une montre depuis le haut. Le père commence en bas, à gauche. */
  start: number
  end: number
  inner: number
  outer: number
  box: Box
  /** Ancêtre présent à plusieurs places de la roue. */
  isRepeated?: boolean
  /** Hors du filtre, gardé seulement pour relier ceux qui y sont. */
  isOutside?: boolean
  /** Personne que Claude propose, ou lien proposé avec son enfant : la roue n'a pas de trait pour le dire. */
  isDraft?: boolean
}

export interface WheelLayout {
  sectors: WheelSector[]
  bounds: Box
}

export interface WheelOptions {
  generations: number
  /** Personnes gardées par le filtre « Ancêtres directs », quand il est actif. */
  kept?: ReadonlySet<number> | undefined
}

const round = (value: number) => Math.round(value * 100) / 100
const pointAt = (radius: number, angle: number) => {
  const radians = (angle * Math.PI) / 180
  return { x: round(radius * Math.sin(radians)), y: round(-radius * Math.cos(radians)) }
}

function shapeOf(sosa: bigint) {
  const generation = generationOf(sosa)
  const count = 2 ** (generation - 1)
  const step = 360 / count
  const start = 180 + (Number(sosa) - count) * step
  const end = start + step
  const [inner, outer] = [RADII[generation - 2] ?? 0, RADII[generation - 1]!]
  // Les bords du secteur, et les quatre points cardinaux s'il les traverse.
  const angles = [start, end, ...[180, 270, 360, 450, 540].filter((angle) => angle > start && angle < end)]
  const points = angles.flatMap((angle) => [pointAt(inner, angle), pointAt(outer, angle)])
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)]
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  return { generation, start, end, inner, outer, box: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y } }
}

/** Roue d'ascendance, centrée sur 0. Chaque numéro Sosa a sa place : un ancêtre peut y être plusieurs fois. */
export function layoutWheel(tree: TreeIndex, rootId: number, { generations, kept }: WheelOptions): WheelLayout {
  if (!tree.personOf.has(rootId)) return { sectors: [], bounds: { x: 0, y: 0, width: 0, height: 0 } }
  const last = Math.min(generations, MAX_WHEEL)

  interface Place {
    sosa: bigint
    id: number | undefined
    child: Place | undefined
    isShown: boolean
    isDraft?: boolean
  }
  const isLoop = (id: number, from: Place) => {
    for (let one: Place | undefined = from; one; one = one.child) if (one.id === id) return true
    return false
  }
  const counts = new Map<number, number>()
  const places: Place[] = [{ sosa: 1n, id: rootId, child: undefined, isShown: true }]
  for (const place of places) {
    const { id, sosa } = place
    if (id === undefined) continue
    counts.set(id, (counts.get(id) ?? 0) + 1)
    if (generationOf(sosa) >= last) continue
    const parentage = parentageOf(tree, id)
    if (parentage?.isAdoptive) continue
    for (const [parent, own] of [[parentage?.father, sosa * 2n], [parentage?.mother, sosa * 2n + 1n]] as const) {
      if (parent !== undefined && isLoop(parent, place)) continue
      // Le filtre ne laisse que les personnes qu'il garde.
      if (parent === undefined && kept) continue
      places.push({ sosa: own, id: parent, child: place, isShown: !kept || kept.has(parent!), isDraft: parent !== undefined && (isDraftId(parent) || [id, parent].some((one) => isDraftLink(tree, parentage!.family.id, one))) })
    }
  }
  // Des plus anciens vers la racine : une place reste si elle est gardée ou mène à une place gardée.
  for (const place of places.toReversed()) if (place.isShown && place.child) place.child.isShown = true

  const sectors = places.flatMap(({ sosa, id, child, isShown, isDraft }): WheelSector[] => {
    if (!isShown) return []
    const isFather = sosa % 2n === 0n
    return [{
      sosa,
      ...shapeOf(sosa),
      branch: branchOf(sosa),
      ...(isDraft && { isDraft }),
      ...(id === undefined
        ? { relation: isFather ? 'Père inconnu' : 'Mère inconnue', childId: child!.id!, sex: isFather ? 'M' : 'F' }
        : {
            id,
            sex: tree.personOf.get(id)?.sex,
            ...(counts.get(id)! > 1 && { isRepeated: true }),
            ...(kept && !kept.has(id) && sosa !== 1n && { isOutside: true }),
          }),
    }]
  })
  // La roue garde sa forme même si une branche est vide.
  const radius = Math.max(...sectors.map(({ outer }) => outer))
  return { sectors, bounds: { x: -radius, y: -radius, width: 2 * radius, height: 2 * radius } }
}

/** Contour d'un secteur. */
export function sectorPath({ start, end, inner, outer }: WheelSector): string {
  if (inner === 0) return `M0 ${-outer}A${outer} ${outer} 0 1 1 0 ${outer}A${outer} ${outer} 0 1 1 0 ${-outer}Z`
  const [a, b, c, d] = [pointAt(outer, start), pointAt(outer, end), pointAt(inner, end), pointAt(inner, start)]
  return `M${a.x} ${a.y}A${outer} ${outer} 0 0 1 ${b.x} ${b.y}L${c.x} ${c.y}A${inner} ${inner} 0 0 0 ${d.x} ${d.y}Z`
}

export interface SectorText {
  /** Longueur disponible. */
  room: number
  size: number
  radius: number
  /** Près du centre, le texte suit ce tracé. */
  arc?: string
  /** Au bord, il suit le rayon, centré sur ce repère. */
  transform?: string
}

/** Places du texte d'un secteur, hors disque central, de la première ligne à la dernière, toujours à l'endroit. Trois lignes : prénom, nom, vie. */
export function sectorTexts({ generation, start, end, inner, outer }: WheelSector): SectorText[] {
  const middle = (start + end) / 2
  const radius = (inner + outer) / 2
  const length = (at: number) => ((end - start) * Math.PI * at) / 180
  if (generation <= 5) {
    const isBelow = middle < 270 || middle > 450
    const size = generation <= 3 ? 16 : generation === 4 ? 15 : 13
    return [size + 3, 0, -size - 3].map((offset): SectorText => {
      const at = radius + (isBelow ? -offset : offset)
      const [from, to] = isBelow ? [pointAt(at, end), pointAt(at, start)] : [pointAt(at, start), pointAt(at, end)]
      return { room: length(at) - 2 * PADDING, size, radius: at, arc: `M${from.x} ${from.y}A${at} ${at} 0 0 ${isBelow ? 0 : 1} ${to.x} ${to.y}` }
    })
  }
  const height = length(inner)
  const size = Math.min(13, Math.floor(height * 0.75))
  const count = height >= 42 ? 3 : height >= 28 ? 2 : 1
  const turned = middle < 360 ? middle + 90 - 360 : middle - 90 - 360
  return Array.from({ length: count }, (_, index) => {
    const shift = (index - (count - 1) / 2) * (size + 2)
    const { x, y } = pointAt(radius, middle)
    const turn = (turned * Math.PI) / 180
    return {
      room: outer - inner - 2 * PADDING,
      size,
      radius,
      transform: `translate(${round(x - shift * Math.sin(turn))} ${round(y + shift * Math.cos(turn))}) rotate(${round(turned)})`,
    }
  })
}
