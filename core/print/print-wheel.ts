import { branchOf, generationOf, parentageOf, type Branch } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { displayName, ofPerson } from '../text/names.ts'
import { formatNumber, plural } from '../text/numbers.ts'
import {
  assemble, footHeight, MAX_GROWTH, PAGE, reminderBand, RESUMED, sheetOf, titleBand, tooTall, wrap, writeLines,
  type DrawingSetup, type Heading, type PageOf, type Run, type SummaryEntry, type TextBlock,
} from './print-drawing.ts'
import { TEXT_SIZES, type PrintedDrawing, type PrintMark } from './print.ts'
import { layoutWheel, MAX_WHEEL, type WheelSector } from '../views/wheel-view.ts'

/**
 * Roue imprimée. Le cercle est partagé entre les ancêtres connus : une branche bien remplie prend plus de place, et rien
 * n'est laissé vide. Chaque couronne est juste assez large pour son texte, et la suite va sur d'autres roues.
 */

export interface WheelRequest {
  tree: TreeIndex
  rootId: number
  kept: ReadonlySet<number> | undefined
  /** Dernière génération demandée. */
  last: number
  hasColors: boolean
  hasNumbers: boolean
  hasDates: boolean
  portrait: string | undefined
}

/** Écart entre un texte et les bords de son secteur, en millimètres. */
const PADDING = 1.2
/** Couronne où les noms passent au petit texte. */
const SMALL_FROM = 6
/** Longueurs de ligne essayées. */
const WIDTHS = Array.from({ length: 24 }, (_, index) => 14 + 4 * index)
const PORTRAIT = 16

const radians = (degrees: number) => (degrees * Math.PI) / 180
/** Angle en degrés depuis le haut, dans le sens des aiguilles d'une montre. */
const pointAt = (radius: number, angle: number): [number, number] => [radius * Math.sin(radians(angle)), -radius * Math.cos(radians(angle))]

/** Arc en courbes de Bézier, par morceaux de 45 degrés au plus. */
function arc(radius: number, from: number, to: number): number[][] {
  const count = Math.max(1, Math.ceil(Math.abs(to - from) / 45))
  const step = (to - from) / count
  const pull = (4 / 3) * Math.tan(radians(step) / 4) * radius
  return Array.from({ length: count }, (_, index) => {
    const [a, b] = [from + index * step, from + (index + 1) * step]
    const [[x1, y1], [x2, y2]] = [pointAt(radius, a), pointAt(radius, b)]
    const [[ax, ay], [bx, by]] = [pointAt(1, a + 90), pointAt(1, b + 90)]
    return [x1 + ax * pull, y1 + ay * pull, x2 - bx * pull, y2 - by * pull, x2, y2]
  })
}

/** Texte d'un secteur, le long de l'arc ou du rayon. `along` : place prise vers l'extérieur. */
interface Placement {
  text: TextBlock
  isRadial: boolean
  along: number
}
interface Ring {
  inner: number
  outer: number
  texts: ReadonlyMap<bigint, Placement>
}
type Sector = Pick<WheelSector, 'sosa' | 'generation' | 'start' | 'end'> & { id: number }
interface Wheel {
  rootId: number
  /** Numéro de son centre dans tout le document. */
  sosa: bigint
  sectors: Sector[]
  rings: Ring[]
  /** Clé de la roue dont celle-ci est la suite. */
  from?: string
}

const keyOf = (id: number) => `roue.${id}`
/** Numéro dans tout le document d'une place de la roue centrée sur `center`. */
const fullNumber = (center: bigint, sosa: bigint) => {
  const shift = BigInt(generationOf(sosa) - 1)
  return (center << shift) + sosa - (1n << shift)
}

/**
 * Partages essayés : 0 donne la même place à chaque parent connu, 1 la donne selon le nombre de lignées qui remontent
 * de lui. Une ascendance complète a la même roue avec tous.
 */
const SHARES = [0, 0.35, 0.5, 0.7, 1]

/** Angles des ancêtres connus. Le côté du père reste à gauche, celui de la mère à droite. */
function shareCircle(sectors: readonly WheelSector[], share: number): Sector[] {
  const known = sectors.flatMap(({ sosa, generation, id }) => (id === undefined ? [] : [{ sosa, generation, id, start: 0, end: 360, lines: 0 }]))
  const at = new Map(known.map((one) => [one.sosa, one]))
  for (const one of known.toReversed()) {
    one.lines ||= 1
    const child = at.get(one.sosa / 2n)
    if (child) child.lines += one.lines
  }
  for (const one of known) {
    const parents = [at.get(one.sosa * 2n), at.get(one.sosa * 2n + 1n)].filter((parent) => parent !== undefined)
    const weights = parents.map(({ lines }) => lines ** share)
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    const room = one.end - one.start
    // Le père est centré sur la gauche, à 270 degrés.
    let start = one.sosa === 1n ? 270 - (180 * (weights[0] ?? 0)) / (total || 1) : one.start
    for (const [index, parent] of parents.entries()) {
      parent.start = start
      parent.end = start += (room * weights[index]!) / total
    }
  }
  return known
}

/** Écart entre deux roues d'une même page. */
const GAP = 5
/** Place prise de chaque côté du centre : une branche courte laisse la sienne. */
function extentOf({ sectors, rings }: Wheel) {
  const points = sectors.flatMap(({ generation, start, end }) => {
    const { outer } = rings[generation - 1]!
    const quarters = Array.from({ length: Math.floor(end / 90) - Math.ceil(start / 90) + 1 }, (_, index) => 90 * (Math.ceil(start / 90) + index))
    return [start, ...quarters, end].map((angle) => pointAt(outer, angle))
  })
  const [across, down] = [points.map(([x]) => x), points.map(([, y]) => y)]
  const [left, top] = [-Math.min(...across), -Math.min(...down)]
  return { left, top, width: left + Math.max(...across), height: top + Math.max(...down) }
}
/** Roues côte à côte, avec leur place sur la page. */
interface Row {
  wheels: Wheel[]
  page: number
  top: number
  width: number
  height: number
}
/** Range les roues dans l'ordre, par rangées : les petites partagent une page. */
function shelve(wheels: readonly Wheel[], width: number, height: number): Row[] {
  const rows: Row[] = []
  for (const wheel of wheels) {
    const size = extentOf(wheel)
    const row = rows.at(-1)
    // Marge infime : une roue aussi grande que la page tient dans la page.
    if (row && row.width + GAP + size.width <= width && row.top + Math.max(row.height, size.height) <= height + 1e-6) {
      row.wheels.push(wheel)
      row.width += GAP + size.width
      row.height = Math.max(row.height, size.height)
      continue
    }
    const top = row ? row.top + row.height + GAP : 0
    const isNext = row !== undefined && top + size.height <= height
    rows.push({ wheels: [wheel], page: row ? row.page + (isNext ? 0 : 1) : 1, top: isNext ? top : 0, width: size.width, height: size.height })
  }
  return rows
}

export function drawWheel(request: WheelRequest, heading: Heading, setup: DrawingSetup): PrintedDrawing {
  const { tree, rootId, kept, last } = request
  const { ruler } = setup
  const { body, small } = TEXT_SIZES[setup.textSize]
  const sheet = sheetOf(setup.paper, false)

  /** Des ancêtres à montrer au-delà de cette place. */
  const hasMore = (id: number, sosa: bigint) => {
    if (generationOf(sosa) >= last) return false
    const parentage = parentageOf(tree, id)
    return parentage !== undefined && !parentage.isAdoptive && [parentage.father, parentage.mother].some((one) => one !== undefined && (!kept || kept.has(one)))
  }
  /** Ce qu'un secteur dit. Sur une seule ligne quand la place manque en hauteur. */
  const textOf = ({ id, sosa, generation }: Sector, center: bigint, isOuter: boolean, isInline: boolean): Run[][] => {
    const person = tree.personOf.get(id)!
    const number = fullNumber(center, sosa)
    const size = generation >= SMALL_FROM ? small : body
    const lines: Run[][] = [
      [...(request.hasNumbers ? [{ text: formatNumber(number), role: 'accent' as const, size }] : []), { text: displayName(person), role: 'strong', size }],
      ...(person.life && request.hasDates ? [[{ text: person.life.replaceAll(' ', '\u00A0'), role: 'soft' as const, size: small }]] : []),
      ...(isOuter && hasMore(id, number) ? [[{ text: `Suite\u00A0${PAGE}`, role: 'accent' as const, size: small, to: keyOf(id) }]] : []),
    ]
    return isInline ? [lines.flat()] : lines
  }

  /** Rayon du centre, juste assez grand pour son texte. */
  const core = (sectors: readonly Sector[], center: bigint, from: string | undefined): Ring => {
    const lines = [...textOf(sectors[0]!, center, false, false), ...(from ? [[{ text: RESUMED, role: 'accent' as const, size: small, to: from }]] : [])]
    const photo = request.portrait && center === 1n ? PORTRAIT + 1.5 : 0
    let best: { text: TextBlock; radius: number } | undefined
    for (const width of WIDTHS) {
      const text = wrap(lines, width, ruler)
      if (text.isForced && width !== WIDTHS.at(-1)) continue
      const radius = Math.hypot(text.width, text.height + photo) / 2 + PADDING
      if (!best || radius < best.radius) best = { text, radius }
    }
    return { inner: 0, outer: Math.max(best!.radius, 13), texts: new Map([[1n, { text: best!.text, isRadial: false, along: 0 }]]) }
  }

  /** Façons d'écrire un secteur qui part de ce rayon, avec la profondeur que chacune demande. */
  const waysOf = (sector: Sector, center: bigint, inner: number, isOuter: boolean) => {
    const half = (sector.end - sector.start) / 2
    // Le bord intérieur du texte est l'endroit le plus étroit du secteur.
    const across = half >= 90 ? Infinity : 2 * (Math.tan(radians(half)) * (inner + PADDING) - PADDING / Math.cos(radians(half)))
    const ways: (Placement & { depth: number })[] = []
    for (const isInline of [false, true]) {
      const lines = textOf(sector, center, isOuter, isInline)
      for (const width of [...WIDTHS, Infinity]) {
        const text = wrap(lines, width, ruler)
        if (text.isForced) continue
        for (const isRadial of [false, true]) {
          const [along, over] = isRadial ? [text.width, text.height] : [text.height, text.width]
          if (over <= across) ways.push({ text, isRadial, along, depth: Math.hypot(over / 2, inner + PADDING + along) + PADDING - inner })
        }
      }
    }
    return ways
  }
  /** Couronne la plus étroite où tous les textes tiennent. undefined si aucune n'entre dans la place. */
  const ringOf = (sectors: readonly Sector[], center: bigint, inner: number, limit: number, isOuter: boolean): Ring | undefined => {
    const all = sectors.map((sector) => ({ sosa: sector.sosa, ways: waysOf(sector, center, inner, isOuter) }))
    const depth = Math.max(...all.map(({ ways }) => Math.min(...ways.map((way) => way.depth))))
    if (!(inner + depth <= limit)) return undefined
    // Dans cette profondeur, le texte le moins long : il est mieux ramassé.
    const texts = new Map(all.map(({ sosa, ways }) => [sosa, ways.filter((way) => way.depth <= depth + 1e-6).reduce((best, way) => (way.text.width < best.text.width - 0.01 ? way : best))]))
    return { inner, outer: inner + depth, texts }
  }

  const layWheel = (id: number, sosa: bigint, limit: number, from: string | undefined, share: number): Wheel | undefined => {
    const wanted = Math.min(MAX_WHEEL, last - generationOf(sosa) + 1)
    const sectors = shareCircle(layoutWheel(tree, id, { generations: wanted, kept }).sectors, share)
    const known = Math.max(...sectors.map(({ generation }) => generation))
    const byGeneration = Array.from({ length: known }, (_, index) => sectors.filter(({ generation }) => generation === index + 1))
    const rings: Ring[] = [core(sectors, sosa, from)]
    for (const list of byGeneration.slice(1)) {
      const ring = ringOf(list, sosa, rings.at(-1)!.outer, limit, false)
      if (!ring) break
      rings.push(ring)
    }
    // La dernière couronne porte aussi les renvois : elle peut demander plus de place.
    while (rings.length > 1) {
      const ring = ringOf(byGeneration[rings.length - 1]!, sosa, rings.at(-2)!.outer, limit, true)
      if (ring) {
        rings[rings.length - 1] = ring
        break
      }
      rings.pop()
    }
    if (rings[0]!.outer > limit || (rings.length === 1 && known > 1)) return undefined
    return { rootId: id, sosa, rings, sectors: sectors.filter(({ generation }) => generation <= rings.length), ...(from && { from }) }
  }

  const layAll = (isSingle: boolean, share: number): Wheel[] | undefined => {
    const wheels: Wheel[] = []
    const seen = new Set([rootId])
    const queue: { id: number; sosa: bigint; from?: string }[] = [{ id: rootId, sosa: 1n }]
    for (const { id, sosa, from } of queue) {
      const wheel = layWheel(id, sosa, radiusFor(isSingle), from, share)
      if (!wheel) return undefined
      wheels.push(wheel)
      for (const sector of wheel.sectors) {
        if (sector.generation < wheel.rings.length || wheel.rings.length === 1) continue
        const number = fullNumber(sosa, sector.sosa)
        // Un ancêtre présent sur plusieurs branches n'a qu'une suite.
        if (seen.has(sector.id) || !hasMore(sector.id, number)) continue
        seen.add(sector.id)
        queue.push({ id: sector.id, sosa: number, from: keyOf(id) })
      }
    }
    return wheels
  }

  const bandOf = (isSingle: boolean) => (isSingle ? titleBand(heading, sheet, setup) : reminderBand(heading.title, sheet, setup))
  const width = sheet.width - 2 * sheet.margin
  const heightFor = (isSingle: boolean) => sheet.height - 2 * sheet.margin - footHeight(sheet) - bandOf(isSingle).height
  const radiusFor = (isSingle: boolean) => Math.min(width, heightFor(isSingle)) / 2
  const growthOf = (rows: readonly Row[], isSingle: boolean) => Math.min(
    MAX_GROWTH[setup.paper], width / Math.max(...rows.map((row) => row.width)), heightFor(isSingle) / Math.max(...rows.map(({ top, height }) => top + height)),
  )
  /** Une seule roue si possible, puis le moins de pages, puis le plus grand texte. */
  const place = (isSingle: boolean) => {
    const plans = SHARES.flatMap((share) => {
      const wheels = layAll(isSingle, share)
      if (!wheels) return []
      const rows = shelve(wheels, width, heightFor(isSingle))
      const pages = rows.at(-1)!.page
      return isSingle && pages > 1 ? [] : [{ isSingle, rows, pages, wheels: wheels.length, growth: growthOf(rows, isSingle) }]
    })
    return plans.toSorted((a, b) => Number(a.wheels > 1) - Number(b.wheels > 1) || a.pages - b.pages || b.growth - a.growth)[0]
  }
  const plan = place(true) ?? place(false)
  if (!plan) throw tooTall()
  const { rows, pages: count } = plan
  const isSingle = count === 1 && plan.isSingle
  const band = bandOf(isSingle)
  const growth = growthOf(rows, isSingle)
  const placed = rows.flatMap((row) => row.wheels.map((wheel) => ({ wheel, page: row.page })))

  const draw = (page: number, pageOf: PageOf): PrintMark[] => {
    const mine = rows.filter((row) => row.page === page)
    const top = sheet.margin + band.height
    const used = Math.max(...mine.map((row) => row.top + row.height)) * growth
    // Chaque page est centrée, et chaque rangée aussi.
    const start = top + (heightFor(isSingle) - used) / 2
    return [...band.marks, ...mine.flatMap((row) => {
      let x = (sheet.width - row.width * growth) / 2
      return row.wheels.flatMap((wheel) => {
        const size = extentOf(wheel)
        const marks = drawOne(wheel, x + size.left * growth, start + (row.top + (row.height - size.height) / 2 + size.top) * growth, pageOf)
        x += (size.width + GAP) * growth
        return marks
      })
    })]
  }
  const drawOne = ({ sosa: center, sectors, rings }: Wheel, cx: number, cy: number, pageOf: PageOf): PrintMark[] => {
    const at = ([x, y]: [number, number]): [number, number] => [cx + x * growth, cy + y * growth]
    const marks: PrintMark[] = []
    const texts: PrintMark[] = []
    for (const { sosa, generation, start, end } of sectors) {
      const { inner, outer, texts: blocks } = rings[generation - 1]!
      const branch: Branch | undefined = request.hasColors ? branchOf(fullNumber(center, sosa)) : undefined
      const isCenter = generation === 1
      const steps = isCenter ? arc(outer, 0, 360) : [...arc(outer, start, end), pointAt(inner, end), ...arc(inner, end, start)]
      marks.push({
        kind: 'shape', start: at(isCenter ? pointAt(outer, 0) : pointAt(outer, start)), width: 0.3 * growth, strength: Math.max(0.12, 0.5 - 0.04 * generation),
        steps: steps.map((step) => step.flatMap((_, index) => (index % 2 === 0 ? at([step[index]!, step[index + 1]!]) : []))),
        ...(branch && { branch }),
      })
      const { text: block, isRadial } = blocks.get(sosa)!
      if (isCenter) {
        const photo = request.portrait && center === 1n ? PORTRAIT + 1.5 : 0
        const y = -(block.height + photo) / 2
        if (photo > 0) texts.push({ kind: 'image', key: request.portrait!, x: cx - (PORTRAIT / 2) * growth, y: cy + y * growth, size: PORTRAIT * growth })
        texts.push(...turned(block, 0, [0, y + photo + block.height / 2], pageOf))
        continue
      }
      const middle = ((((start + end) / 2 + 180) % 360) + 360) % 360 - 180
      const isLeft = middle < 0
      // Toujours à l'endroit : le texte ne penche jamais de plus d'un quart de tour.
      const angle = isRadial ? middle + (isLeft ? 90 : -90) : middle + (Math.abs(middle) > 90 ? (isLeft ? 180 : -180) : 0)
      texts.push(...turned(block, angle, pointAt((inner + outer) / 2, middle), pageOf))
    }
    return [...marks, ...texts]

    /** Lignes centrées sur un point, puis tournées autour de lui. */
    function turned(block: TextBlock, angle: number, [x, y]: [number, number], pages: PageOf): PrintMark[] {
      const [cos, sin] = [Math.cos(radians(angle)), Math.sin(radians(angle))]
      let line = -block.height / 2
      return block.lines.flatMap((one) => {
        const written = writeLines([one], -one.width / 2, line, pages)
        line += one.height
        return written.map((mark): PrintMark => {
          if (mark.kind !== 'text') return mark
          const [px, py] = at([x + mark.x * cos - mark.y * sin, y + mark.x * sin + mark.y * cos])
          return { ...mark, x: px, y: py, size: mark.size * growth, ...(angle !== 0 && { angle }) }
        })
      })
    }
  }

  const pages = new Map(placed.map(({ wheel, page }) => [keyOf(wheel.rootId), page]))
  const entries = placed.map(({ wheel: { rootId: id, sosa, rings, sectors } }): SummaryEntry => {
    const first = generationOf(sosa)
    const name = displayName(tree.personOf.get(id))
    return {
      name: `Ascendance ${ofPerson(name)}`, to: keyOf(id),
      detail: [request.hasNumbers && `numéro ${formatNumber(sosa)}`, `générations ${first} à ${first + rings.length - 1}`, plural(new Set(sectors.map((one) => one.id)).size, 'personne')].filter(Boolean).join(', '),
    }
  })
  return assemble({ sheet, growth, count, pageOf: (to) => pages.get(to), draw, entries }, heading, setup)
}
