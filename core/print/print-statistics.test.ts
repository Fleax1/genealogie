import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import { gregorianToJdn } from '../dates/calendars.ts'
import { prepareStatistics } from './print-statistics.ts'
import type { PrintedTheme, StatisticsSubject } from './print.ts'
import { THEMES } from '../statistics/stat-source.ts'

const person = (id: number, given: string, sex: string, birth: string, death: string, more: Partial<CompactPerson> = {}): CompactPerson =>
  ({ id, given, surname: 'Fictif', sex, birth: { date: birth, place: 0 }, death: { date: death, place: 1 }, ...more })
const people = [
  person(1, 'Jean', 'M', '1 JAN 1830', '1 FEB 1900', { job: 'meunier' }), person(2, 'Pierre', 'M', '1 MAR 1800', '1 APR 1870', { job: 'meunier' }), person(3, 'Anne', 'F', '1 MAY 1805', '1 JUN 1835', { job: 'fileuse' }),
  person(4, 'Rose', 'F', '1 JUL 1832', '2 JUL 1832'), person(5, 'Zoé', 'F', 'ABT 1850', '1900'), { id: 6, given: 'Personne vivante', surname: '', isHidden: true as const },
]
const families: CompactFamily[] = [{ id: 20, partners: [2, 3], children: [1, 4, 6], marriage: { date: '1 JAN 1829' } }]
const tree = indexTree({ importedAt: 1, people, families, places: ['Testigny, France', 'Bourg-Fictif, France'] })
const print = (more: Partial<StatisticsSubject> = {}, rootId: number | null = 1) => {
  const document = prepareStatistics({ tree, rootId }, { kind: 'statistics', themes: THEMES, filter: { place: '' }, axis: 'century', ...more }, { today: gregorianToJdn(2026, 5, 1), name: 'Famille : Témoin' })
  if (document.kind !== 'statistics') throw new Error('Mauvais document')
  return document
}
const cardIn = (themes: PrintedTheme[], title: string) => themes.flatMap(({ cards }) => cards).find((card) => card.title === title)!

describe('PDF des statistiques', () => {
  it('imprime chaque thème avec les nombres de l’écran et leur effectif', () => {
    const { title, subtitle, details, themes } = print()
    expect([title, subtitle, details]).toEqual(['Statistiques', 'Famille : Témoin', ['5 personnes, tout l’arbre.', 'Les personnes vivantes masquées ne sont pas comptées.']])
    expect(themes.map((one) => one.title)).toEqual(['Métiers', 'Âges', 'Familles', 'Lieux', 'Noms', 'Calendrier', 'Recherche'])
    expect(cardIn(themes, 'Métiers les plus fréquents').chart).toEqual({ kind: 'ranks', rows: [{ label: 'Meunier', count: 2 }, { label: 'Fileuse', count: 1 }] })
    const ages = cardIn(themes, 'Âge au décès')
    expect(ages.figures[0]).toMatchObject({ label: 'Médiane', isSmall: true })
    expect(ages.figures.at(-1)).toMatchObject({ label: 'Effectif', value: '4 personnes' })
    expect(ages.chart).toMatchObject({ kind: 'columns', levels: ['Hommes', 'Femmes'] })
    expect(ages.tables[0]!.title).toBe('Médiane par siècle de naissance')
    expect(ages.excluded).toBe('Non comptés : 1 pour date imprécise.')
    expect(cardIn(themes, 'Naissances par mois').chart).toMatchObject({ kind: 'columns', bars: expect.arrayContaining([{ name: 'J', total: 1, parts: [1] }]) as unknown })
    expect(cardIn(themes, 'Complétude par génération')).toMatchObject({ isWide: true, chart: { kind: 'grid' } })
    expect(cardIn(themes, 'Au fil d’une lignée').tables.map(({ rows }) => rows.length)).toEqual([2, 2])
    expect(JSON.stringify(themes)).not.toContain('Personne vivante')
  })

  it('suit les filtres, les dit, et prévient pour les ancêtres directs', () => {
    const { details, themes } = print({ themes: ['ages'], filter: { place: 'Testigny', sex: 'M', century: 18 }, kept: { side: 'paternal', from: 2 }, isVague: true })
    expect(themes).toHaveLength(1)
    expect(details[0]).toBe('1 personne : ancêtres directs, côté paternel, à partir de la génération 2, hommes, nés au XVIIIe siècle, lieu « Testigny ».')
    expect(details).toContain('Les dates imprécises sont comptées dans les âges.')
    expect(cardIn(themes, 'Âge au décès').warning).toContain('vécu assez longtemps')
    // Sans racine, le filtre des ancêtres ne veut rien dire.
    expect(print({ kept: {} }, null).details[0]).toBe('5 personnes, tout l’arbre.')
    expect(print({ themes: ['ages'], kept: {} }).themes[0]!.cards[0]!.tables[0]!.rows.map(([label]) => label)).toEqual(['Ancêtres directs', 'Leurs frères et sœurs', 'Tous ensemble'])
  })

  it('nomme les cadres vides au lieu de les imprimer', () => {
    const { themes } = print({ themes: ['jobs'], filter: { place: '', sex: 'U' } })
    expect(themes[0]!.cards.map(({ title }) => title)).toEqual(['Au fil d’une lignée'])
    expect(themes[0]!.empty).toBe('Rien à calculer pour : Métiers les plus fréquents, Métiers par siècle, De parent à enfant.')
  })

  it('compare deux sélections par leurs chiffres clés', () => {
    const { details, themes } = print({ themes: ['ages', 'families'], comparison: { scope: 'all', place: '', sex: 'F' }, filter: { place: '', sex: 'M' } })
    expect(details.slice(0, 2)).toEqual(['A : 2 personnes : hommes.', 'B : 3 personnes : tout l’arbre, femmes.'])
    expect(themes.every(({ cards }) => cards.length === 0)).toBe(true)
    const [row] = themes[0]!.comparison!
    expect(row).toMatchObject({ label: 'Âge au décès, médiane', values: [{ value: '70 ans', detail: '2 personnes', isSmall: true }, { detail: '2 personnes' }] })
  })
})
