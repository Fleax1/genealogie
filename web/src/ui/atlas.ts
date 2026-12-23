import { GeoJSONSource, Map as BaseMap, setWorkerUrl, type ExpressionSpecification, type LayerSpecification, type MapGeoJSONFeature, type StyleSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { shallowRef, watch } from 'vue'
import type { Position } from '../../../core/places/gazetteer.ts'

/**
 * Le dessin de la carte. Contours, noms et points viennent de l'appli : MapLibre ne demande rien à un service extérieur.
 * MapPage.vue décide quoi montrer, ce fichier dit seulement comment.
 */
setWorkerUrl(workerUrl)

export interface AtlasSpot {
  key: string
  at: Position
  count: number
  label: string
  isApproximate: boolean
  isChosen: boolean
}
export interface AtlasLine {
  points: readonly Position[]
  color: string
  width: number
  opacity: number
  isDashed: boolean
}
export interface AtlasDot {
  key: string
  at: Position
  color: string
  size: number
  opacity: number
  label: string
  /** Nom du lieu, sous le point. */
  name: string
}
export interface AtlasLabel {
  at: Position
  name: string
  /** Zoom à partir duquel le nom s'affiche. */
  zoom: number
  /** Plus petit : placé en premier. */
  rank: number
}
type Outlines = GeoJSON.FeatureCollection

const VARIABLES = {
  sea: '--map-sea', land: '--map-land', border: '--map-border', region: '--map-region', text: '--ui-text-highlighted', muted: '--ui-text-muted', paper: '--ui-bg', primary: '--ui-primary', primaryText: '--ui-bg', rough: '--map-rough',
} as const
type Colors = Record<keyof typeof VARIABLES, string>
/** WebGL ne lit pas les variables CSS, ni les couleurs « oklch » que donne le thème. */
export function plainColor(value: string): string {
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!pen) return value
  pen.fillStyle = value
  pen.fillRect(0, 0, 1, 1)
  const [red, green, blue] = pen.getImageData(0, 0, 1, 1).data
  return `rgb(${red},${green},${blue})`
}
function readColors(box: HTMLElement): Colors {
  const style = getComputedStyle(box)
  return Object.fromEntries(Object.entries(VARIABLES).map(([name, variable]) => [name, plainColor(style.getPropertyValue(variable).trim())])) as Colors
}

/** Change avec le thème, clair ou sombre. */
const theme = shallowRef(0)
new MutationObserver(() => theme.value++).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
/** Couleur d'une variable CSS, dans le thème en cours. */
export const themeColor = (variable: string): string => (theme.value >= 0 ? plainColor(getComputedStyle(document.documentElement).getPropertyValue(variable).trim()) : '')

const empty: Outlines = { type: 'FeatureCollection', features: [] }
const point = ([latitude, longitude]: Position): GeoJSON.Point => ({ type: 'Point', coordinates: [longitude, latitude] })
const collect = (features: GeoJSON.Feature[]): Outlines => ({ type: 'FeatureCollection', features })

const radius: ExpressionSpecification = ['interpolate', ['linear'], ['sqrt', ['get', 'count']], 1, 9, 4, 15, 12, 24, 40, 34]
const fonts = ['sans-serif']

function layersOf(colors: Colors): LayerSpecification[] {
  const halo = { 'text-color': colors.text, 'text-halo-color': colors.land, 'text-halo-width': 1.4 }
  const textsOf = (source: 'rough' | 'spots' | 'dots'): LayerSpecification[] => [
    {
      id: `${source}-names`, type: 'symbol', source, ...(source !== 'dots' && { filter: ['!', ['has', 'point_count']] as ExpressionSpecification }),
      layout: { 'text-field': ['get', 'name'], 'text-font': fonts, 'text-size': 12, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 1.7, 'symbol-sort-key': ['-', 0, ['get', 'count']], 'text-max-width': 12 },
      paint: halo,
    },
    {
      id: `${source}-counts`, type: 'symbol', source, layout: { 'text-field': ['get', 'label'], 'text-font': fonts, 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true },
      paint: { 'text-color': source === 'rough' ? colors.text : source === 'dots' ? '#18181b' : colors.primaryText },
    },
  ]
  return [
    { id: 'sea', type: 'background', paint: { 'background-color': colors.sea } },
    { id: 'world', type: 'fill', source: 'world', paint: { 'fill-color': colors.land } },
    { id: 'regions', type: 'fill', source: 'regions', paint: { 'fill-color': colors.land } },
    { id: 'world-lines', type: 'line', source: 'world', paint: { 'line-color': colors.border, 'line-width': 0.8 } },
    { id: 'region-lines', type: 'line', source: 'regions', paint: { 'line-color': colors.region, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.4, 8, 1.2] } },
    {
      id: 'names', type: 'symbol', source: 'names', filter: ['>=', ['zoom'], ['get', 'zoom']],
      layout: { 'text-field': ['get', 'name'], 'text-font': fonts, 'text-size': 11, 'symbol-sort-key': ['get', 'rank'], 'text-padding': 6, 'text-max-width': 9 },
      paint: { ...halo, 'text-color': colors.muted },
    },
    ...(['lines', 'moving-lines'] as const).flatMap((source): LayerSpecification[] => {
      const paint = { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ['get', 'opacity'] } satisfies Record<string, ExpressionSpecification>
      return [
        { id: source, type: 'line', source, filter: ['!', ['get', 'isDashed']], layout: { 'line-cap': 'round' }, paint },
        { id: `${source}-dashed`, type: 'line', source, filter: ['get', 'isDashed'], paint: { ...paint, 'line-dasharray': [2, 1.6] } },
      ]
    }),
    { id: 'rough', type: 'circle', source: 'rough', paint: { 'circle-radius': ['+', radius, 8], 'circle-color': colors.rough, 'circle-opacity': 0.22, 'circle-stroke-color': colors.rough, 'circle-stroke-width': ['case', ['==', ['get', 'isChosen'], true], 4, 1.5] } },
    ...textsOf('rough'),
    { id: 'spots', type: 'circle', source: 'spots', paint: { 'circle-radius': radius, 'circle-color': colors.primary, 'circle-opacity': 0.88, 'circle-stroke-color': ['case', ['==', ['get', 'isChosen'], true], colors.text, colors.paper], 'circle-stroke-width': ['case', ['==', ['get', 'isChosen'], true], 4, 1.5] } },
    ...textsOf('spots'),
    { id: 'dots', type: 'circle', source: 'dots', paint: { 'circle-radius': ['get', 'size'], 'circle-color': ['get', 'color'], 'circle-opacity': ['get', 'opacity'], 'circle-stroke-color': colors.paper, 'circle-stroke-width': 1.5, 'circle-stroke-opacity': ['get', 'opacity'] } },
    ...textsOf('dots'),
    { id: 'moving-dots', type: 'circle', source: 'moving-dots', paint: { 'circle-radius': ['get', 'size'], 'circle-color': ['get', 'color'], 'circle-stroke-color': colors.text, 'circle-stroke-width': 1.5 } },
    { id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 11, 'circle-color': colors.rough, 'circle-stroke-color': colors.text, 'circle-stroke-width': 3 } },
  ]
}

const source = (data: Outlines = empty) => ({ type: 'geojson' as const, data })
/** Points trop proches réunis en un seul, avec leur total. */
const gathered = {
  ...source(), cluster: true, clusterRadius: 34, clusterMaxZoom: 11,
  clusterProperties: { count: ['+', ['get', 'count']], isChosen: ['any', ['get', 'isChosen']], label: ['+', ['get', 'count']] },
}
const styleOf = (colors: Colors): StyleSpecification => ({
  version: 8,
  sources: {
    world: source(), regions: source(), names: source(), lines: source(), dots: source(), 'moving-lines': source(), 'moving-dots': source(), draft: source(),
    spots: gathered, rough: gathered,
  },
  layers: layersOf(colors),
})

export interface AtlasEvents {
  /** Point touché. undefined : le fond de la carte. */
  choose: (key: string | undefined, at: Position) => void
}
/** Vue retrouvée au retour sur la carte. */
export interface AtlasView {
  center: [longitude: number, latitude: number]
  zoom: number
}
export type Atlas = ReturnType<typeof createAtlas>

const FAR = 3.2
const LOWEST_ZOOM = 0.6
const HIGHEST_ZOOM = 14

/** Lève une erreur si l'appareil ne sait pas dessiner en WebGL. */
export function createAtlas(box: HTMLElement, events: AtlasEvents, view?: AtlasView) {
  const map = new BaseMap({
    container: box, style: styleOf(readColors(box)), ...(view ?? { center: [2.5, 46.6], zoom: FAR }), minZoom: LOWEST_ZOOM, maxZoom: HIGHEST_ZOOM,
    attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 120, localIdeographFontFamily: getComputedStyle(box).fontFamily,
    locale: { 'Map.Title': 'Carte des lieux de l’arbre' },
  })
  map.touchZoomRotate.disableRotation()
  map.keyboard.disableRotation()
  const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const ready = new Promise<void>((resolve) => void map.once('load', () => resolve()))
  const set = (name: string, data: Outlines) => void ready.then(() => map.getSource<GeoJSONSource>(name)?.setData(data))

  const touched = ['dots', 'spots', 'rough']
  const near = (at: { x: number; y: number }): MapGeoJSONFeature | undefined =>
    // Une petite marge : un doigt est moins précis qu'une souris.
    map.queryRenderedFeatures([[at.x - 6, at.y - 6], [at.x + 6, at.y + 6]], { layers: touched })[0]
  map.on('click', (event) => {
    const found = near(event.point)
    const at: Position = [event.lngLat.lat, event.lngLat.wrap().lng]
    if (!found?.properties.point_count) return events.choose(found?.properties.key as string | undefined, at)
    const { coordinates } = found.geometry as GeoJSON.Point
    void map.getSource<GeoJSONSource>(found.source)!.getClusterExpansionZoom(found.properties.cluster_id as number)
      .then((zoom) => map.easeTo({ center: coordinates as [number, number], zoom: zoom + 0.2, animate: !isStill() }))
  })
  map.on('mousemove', (event) => (map.getCanvas().style.cursor = near(event.point) ? 'pointer' : ''))

  const stopTheme = watch(theme, () => {
    const colors = readColors(box)
    for (const { id, ...layer } of layersOf(colors)) {
      for (const [name, value] of Object.entries(layer.paint ?? {})) map.setPaintProperty(id, name as 'fill-color', value)
    }
  })
  const size = new ResizeObserver(() => map.resize())
  size.observe(box)

  return {
    ready,
    /** Contours du monde, puis ceux, plus fins, des pays de l'arbre, qui remplacent les premiers. */
    setOutlines(world: Outlines, details: ReadonlyMap<string, Outlines>) {
      set('world', collect(world.features.filter(({ properties }) => !details.has(String(properties?.code)))))
      set('regions', collect([...details.values()].flatMap(({ features }) => features)))
    },
    setNames: (labels: readonly AtlasLabel[]) => set('names', collect(labels.map(({ at, ...properties }) => ({ type: 'Feature', geometry: point(at), properties })))),
    setSpots(spots: readonly AtlasSpot[]) {
      const read = (isApproximate: boolean) => collect(spots.filter((spot) => spot.isApproximate === isApproximate).map(({ key, at, count, label, isChosen }) => ({
        type: 'Feature', geometry: point(at), properties: { key, count, name: label, label: String(count), isChosen },
      })))
      set('spots', read(false))
      set('rough', read(true))
    },
    /** `isMoving` : redessiné à chaque image pendant l'animation, à part du reste. */
    setLines: (lines: readonly AtlasLine[], isMoving = false) => set(isMoving ? 'moving-lines' : 'lines', collect(lines.map(({ points, ...properties }) => ({
      type: 'Feature', geometry: { type: 'LineString', coordinates: points.map(([latitude, longitude]) => [longitude, latitude]) }, properties,
    })))),
    setDots: (dots: readonly AtlasDot[], isMoving = false) => set(isMoving ? 'moving-dots' : 'dots', collect(dots.map(({ at, ...properties }) => ({ type: 'Feature', geometry: point(at), properties: { ...properties, count: properties.size } })))),
    setDraft: (at: Position | undefined) => set('draft', collect(at ? [{ type: 'Feature', geometry: point(at), properties: {} }] : [])),
    view: (): AtlasView => ({ center: [map.getCenter().lng, map.getCenter().lat], zoom: map.getZoom() }),
    zoomBy: (step: number) => void map.zoomTo(map.getZoom() + step, { animate: !isStill() }),
    /** `hasPanel` : sur téléphone, un panneau couvre le bas de l'écran. */
    flyTo: (at: Position, zoom = 9, hasPanel = false) => void map.easeTo({ offset: [0, hasPanel && box.clientWidth < 640 ? -0.2 * box.clientHeight : 0], center: [at[1], at[0]], zoom: Math.max(map.getZoom(), zoom), animate: !isStill() }),
    /** Cadre tous ces endroits, sans passer sous les panneaux. */
    fit(points: readonly Position[], padding: { top: number; right: number; bottom: number; left: number }, isAnimated = true) {
      if (points.length === 0) return
      const [lats, lngs] = [points.map(([latitude]) => latitude), points.map(([, longitude]) => longitude)]
      const lowest = (list: number[]) => list.reduce((a, b) => Math.min(a, b))
      const highest = (list: number[]) => list.reduce((a, b) => Math.max(a, b))
      map.resize()
      map.fitBounds([[lowest(lngs), lowest(lats)], [highest(lngs), highest(lats)]], { padding, maxZoom: 9, animate: isAnimated && !isStill() })
    },
    remove() {
      stopTheme()
      size.disconnect()
      map.remove()
    },
  }
}
