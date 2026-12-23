import { PAPERS, PRINT_CONTENTS, TEXT_SIZES, THEMES, type Paper, type PrintContent, type TextSize, type Theme } from '../../core/print.ts'
import { isRecord, stored } from './stored.ts'

interface Layout { paper: Paper; theme: Theme; textSize: TextSize; contents: PrintContent[] }
/** Mise en page, gardée dans ce navigateur, d'un document à l'autre. */
export const layout = stored<Layout>('impression', { paper: 'a4', theme: 'sober', textSize: 'normal', contents: [...PRINT_CONTENTS] }, (value): value is Layout =>
  isRecord(value) && PAPERS.includes(value.paper as Paper) && THEMES.includes(value.theme as Theme) && typeof value.textSize === 'string' && value.textSize in TEXT_SIZES && Array.isArray(value.contents) && value.contents.every((one) => PRINT_CONTENTS.includes(one)))

export const themes = [{ value: 'sober', label: 'Sobre' }, { value: 'decorative', label: 'Décoratif' }, { value: 'ink', label: 'Noir et blanc, économe en encre' }]
export const textSizes = [{ value: 'normal', label: `Normal, ${TEXT_SIZES.normal.body} points` }, { value: 'large', label: `Grand, ${TEXT_SIZES.large.body} points` }]
