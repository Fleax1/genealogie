import { BarChart } from 'echarts/charts'
import { AriaComponent, GridComponent, TooltipComponent } from 'echarts/components'
import { init, use, type EChartsCoreOption, type EChartsType } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'

use([BarChart, GridComponent, TooltipComponent, AriaComponent, SVGRenderer])

export type { EChartsCoreOption, EChartsType }
/** En SVG : texte net à toute taille, et même rendu que les arbres. */
export const createChart = (box: HTMLElement): EChartsType => init(box, undefined, { renderer: 'svg' })

export interface ChartColors {
  text: string
  muted: string
  line: string
  surface: string
  primary: string
  M: string
  F: string
  U: string
}
const VARIABLES: Record<keyof ChartColors, string> = {
  text: '--ui-text-highlighted', muted: '--ui-text-muted', line: '--ui-border', surface: '--ui-bg', primary: '--chart-main', M: '--chart-male', F: '--chart-female', U: '--chart-other',
}
/** Couleurs du thème en cours. ECharts ne lit pas les variables CSS. */
export function readColors(box: HTMLElement): ChartColors {
  const style = getComputedStyle(box)
  return Object.fromEntries(Object.entries(VARIABLES).map(([name, variable]) => [name, style.getPropertyValue(variable).trim()])) as unknown as ChartColors
}

/** Infobulle. Les textes du fichier passent par textContent : rien n'y est lu comme du HTML. */
export function tooltipBox(title: string, rows: readonly { color?: string; value: string; label: string }[]): HTMLElement {
  const box = document.createElement('div')
  const add = (parent: HTMLElement, className: string, text = '') => {
    const element = parent.appendChild(document.createElement('div'))
    element.className = className
    element.textContent = text
    return element
  }
  add(box, 'chart-tip-title', title)
  for (const { color, value, label } of rows) {
    const row = add(box, 'chart-tip-row')
    if (color) add(row, 'chart-tip-key').style.background = color
    add(row, 'chart-tip-value', value)
    add(row, '', label)
  }
  return box
}
