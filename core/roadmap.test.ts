import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from './calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson } from './compact.ts'
import { archivesOf } from './french-areas.ts'
import { indexCountry, type CountryFile, type Gazetteer, type PlaceMark } from './gazetteer.ts'
import { blankReading, checkJournal, type Reading } from './journal.ts'
import { assess } from './missing.ts'
import { searchPeriods } from './periods.ts'
import { buildRoadmap, countRepositories, repositoryFinder, roadmapRows, type RoadmapRow } from './roadmap.ts'

const TODAY = gregorianToJdn(2026, 12, 23)
const read = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../web/public/carte/lieux', `${name}.json`), 'utf8'))
const gazetteer: Gazetteer = { world: read('monde'), countries: new Map(['FR', 'BE', 'NC'].map((code) => [code, indexCountry(code, read(code) as CountryFile)])) }

/** Dépôt et commune d'un lieu, en une ligne. */
const find = (place: string, { mark, isRecent = false }: { mark?: PlaceMark; isRecent?: boolean } = {}) => {
  const { repository, commune } = repositoryFinder({ places: [place], positions: mark ? { 0: mark } : {} }, gazetteer)(place, isRecent)
  return `${repository.title} | ${commune}`
}

describe('dépôt d’un lieu', () => {
  it('donne les archives du département d’aujourd’hui, quelle que soit l’écriture', () => {
    for (const place of ['Rouen, Seine-Maritime, France', 'Rouen (76)', 'ROUEN, 76000, Seine-Inférieure', 'Lieu-dit Fictif, Rouen, Seine-Maritime']) {
      expect(find(place), place).toBe('Archives départementales de la Seine-Maritime | Rouen')
    }
    expect(find('Paris 11e, Paris, France')).toBe('Archives de Paris | Paris')
    expect(find('Strasbourg, Bas-Rhin, France')).toBe('Archives d’Alsace, Bas-Rhin | Strasbourg')
    expect(find('Saint-Denis, La Réunion')).toBe('Archives départementales de La Réunion | Saint-Denis')
  })

  it('suit une commune passée dans un autre département', () => {
    expect(find('Pontoise, Seine-et-Oise, France')).toBe('Archives départementales du Val-d’Oise | Pontoise')
    expect(find('Sceaux, Seine')).toBe('Archives départementales des Hauts-de-Seine | Sceaux')
    // Commune non reconnue : l'ancien département ne suffit plus.
    expect(find('Villefictive, Seine-et-Oise')).toBe('Dépôt à préciser | Villefictive')
  })

  it('se contente du département quand la commune n’est pas reconnue', () => {
    expect(find('Villefictive, Eure, France')).toBe('Archives départementales de l’Eure | Villefictive')
    expect(find('Eure, France')).toBe('Archives départementales de l’Eure | ')
  })

  it('ne choisit jamais entre deux départements', () => {
    expect(find('Saint-Denis, France')).toBe('Dépôt à préciser | Saint-Denis')
    expect(find('Villefictive')).toBe('Dépôt à préciser | Villefictive')
    for (const place of ['France', 'Normandie, France', 'Afrique']) expect(find(place), place).toBe('Lieu inconnu | ')
  })

  it('part de la position choisie sur la carte quand le texte ne suffit pas', () => {
    const at = [49.44, 1.1] as const
    expect(find('Villefictive', { mark: { at, source: 'manual' } })).toBe('Archives départementales de la Seine-Maritime | Villefictive')
    // Le texte du fichier l'emporte. Une position approximative ou en pleine mer ne prouve rien.
    expect(find('Villefictive, Eure', { mark: { at, source: 'manual' } })).toMatch(/Eure/)
    expect(find('Villefictive', { mark: { at, source: 'manual', isApproximate: true } })).toMatch(/^Dépôt à préciser/)
    expect(find('Villefictive', { mark: { at: [45, -20], source: 'manual' } })).toMatch(/^Dépôt à préciser/)
  })

  it('range l’étranger par pays', () => {
    expect(find('Gand, Belgique')).toBe('Archives : Belgique | Gand')
    expect(find('Nouméa, Nouvelle-Calédonie')).toBe('Archives : Nouvelle-Calédonie | Nouméa')
    expect(find('Belgique')).toBe('Archives : Belgique | ')
  })

  it('envoie à la mairie pour un acte français trop récent', () => {
    expect(find('Rouen, Seine-Maritime', { isRecent: true })).toBe('Mairies | Rouen')
    expect(find('Gand, Belgique', { isRecent: true })).toBe('Archives : Belgique | Gand')
    expect(find('France', { isRecent: true })).toBe('Lieu inconnu | ')
  })

  it('écrit bien le nom de chaque département', () => {
    const names = (read('FR') as CountryFile).areas.filter(([code]) => code).map(([code, name]) => archivesOf(code, name))
    expect(new Set(names).size).toBe(names.length)
    for (const name of ['de l’Ain', 'd’Ille-et-Vilaine', 'du Nord', 'des Landes', 'de Vaucluse', 'de la Côte-d’Or', 'du Territoire de Belfort']) expect(names).toContain(`Archives départementales ${name}`)
    for (const name of names) expect(name).not.toMatch(/ (?:de la|du) [AEIOUÉ]|'/)
  })
})

type Someone = Partial<CompactPerson> & { id: number }
function rowsOf(treeId: number, places: string[], list: Someone[], families: CompactFamily[] = [], readings: Partial<Reading>[] = []): RoadmapRow[] {
  const tree = indexTree({ importedAt: 1, people: list.map((one) => ({ given: `P${one.id}`, surname: 'Fictif', ...one })), families, places, marks: {} })
  const statusesOf = assess(tree, TODAY)
  const periods = searchPeriods(tree, TODAY)
  const journal = checkJournal(readings.map((one, id) => ({ ...blankReading('2026-12-01'), id, ...one })))
  const source = { tree, statusesOf, periodsOf: (id: number) => periods(id, statusesOf(id)), today: TODAY, checkJournal: journal }
  return roadmapRows(treeId, source, list.map(({ id }) => id), repositoryFinder(tree, gazetteer))
}
const proven = { date: '1 JAN 1850', place: 0, hasProof: true as const }

describe('feuille de route', () => {
  const first = rowsOf(1, ['Rouen, Seine-Maritime, France', 'Évreux, Eure, France'], [
    { id: 1, birth: { date: '1810', place: 0 }, death: { date: '1870', place: 1 } }, { id: 2, birth: { date: '1790', place: 0 }, death: proven },
  ])
  const second = rowsOf(2, ['Rouen (76)'], [{ id: 1, birth: { date: '1805', place: 0 }, death: { date: '1860', place: 0 } }])

  it('réunit une commune écrite de deux façons, sans mélanger les arbres', () => {
    const [seine, eure] = buildRoadmap([...first, ...second])
    expect([seine!.repository.key, seine!.count, eure!.repository.key, eure!.count]).toEqual(['FR-76', 4, 'FR-27', 1])
    expect(seine!.communes.map(({ title, rows }) => [title, rows.length])).toEqual([['Rouen', 4]])
    // Comme dans les registres : les naissances, puis les décès, par année. Deux personnes de même numéro restent distinctes.
    expect(seine!.communes[0]!.rows.map(({ treeId, key }) => `${treeId} ${key}`)).toEqual(['1 birth.2', '2 birth.1', '1 birth.1', '2 death.1'])
  })

  it('laisse de côté ce que le journal a fermé, et seulement dans son arbre', () => {
    const closed = rowsOf(1, ['Rouen (76)'], [{ id: 1, birth: { date: '1810', place: 0 }, death: proven }], [], [{ kinds: ['birth'], place: 'Rouen', from: 1810, to: 1810, personIds: [1] }])
    expect(closed).toEqual([])
    expect(second).toHaveLength(2)
  })

  it('range un acte sans lieu dans la commune à essayer d’abord, et le reste à la fin', () => {
    const rows = rowsOf(1, ['Rouen (76)', 'Villefictive'], [
      { id: 1, birth: { date: '1810' }, death: { date: '1870' } }, { id: 2, birth: { ...proven, date: '4 MAY 1835' }, death: { date: '1880', place: 1 } }, { id: 3, birth: { date: '1700' }, death: { date: '1760' } },
    ], [{ id: 90, partners: [1], children: [2], isUnmarried: true }])
    const stops = buildRoadmap(rows)
    expect(stops.map(({ repository: { kind } }) => kind)).toEqual(['archives', 'unplaced', 'nowhere'])
    expect(countRepositories(stops)).toBe(1)
    expect(stops[0]!.communes[0]!.rows.every(({ act }) => act.hint?.place === 'Rouen (76)')).toBe(true)
    expect(stops[2]!.communes.map(({ title }) => title)).toEqual([''])
  })

  it('sépare les actes récents, à demander à la mairie', () => {
    const rows = rowsOf(1, ['Rouen (76)'], [{ id: 1, birth: { date: '1960', place: 0 }, death: { date: '2010', place: 0 } }])
    expect(buildRoadmap(rows).map(({ repository: { key }, count }) => [key, count])).toEqual([['FR-76', 1], ['mairies', 1]])
  })
})
