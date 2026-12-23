import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { countryNeeded, distanceKm, findTowns, fromMark, indexCountry, isApproximate, isPosition, locate, placeKey, type CountryFile, type Gazetteer } from './gazetteer.ts'

const read = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../web/public/carte/lieux', `${name}.json`), 'utf8'))
const countries = new Map(['FR', 'BE', 'GB', 'DE', 'NC', 'PL'].map((code) => [code, indexCountry(code, read(code) as CountryFile)]))
const gazetteer: Gazetteer = { world: read('monde'), countries }
/** Niveau, nom reconnu et doute, en une ligne. */
const find = (place: string) => {
  const found = locate(place, gazetteer)
  return found && `${found.level} ${found.name}${found.isUnsure ? ' ?' : ''}`
}

describe('position d’un lieu', () => {
  it('reconnaît une commune dans les écritures courantes', () => {
    for (const place of ['Rouen, Seine-Maritime, France', 'Rouen, 76, France', 'Rouen (76)', 'ROUEN, 76000, Seine-Maritime, Normandie, France', 'Rouen, 76540, Seine-Inférieure', 'Rouen, Haute-Normandie, France', '(Rue Fictive) Rouen, Seine-Maritime']) {
      expect(find(place), place).toBe('town Rouen, Seine-Maritime')
    }
    const { at } = locate('Rouen, Seine-Maritime', gazetteer)!
    expect(distanceKm(at, [49.443, 1.099])).toBeLessThan(3)
  })

  it('accepte abréviations, arrondissements, article oublié et anciennes communes', () => {
    expect(find('St-Malo, Ille-et-Vilaine, France')).toBe('town Saint-Malo, Ille-et-Vilaine')
    expect(find('Paris 11e, Paris, France')).toBe('town Paris')
    expect(find('Paris 11ème arrondissement, France')).toBe('town Paris')
    expect(find('Havre, Seine-Maritime, France')).toBe('town Le Havre, Seine-Maritime')
    // Réunie à une autre commune en 2016.
    expect(find('Bâgé-la-Ville, Ain, France')).toBe('town Bâgé-la-Ville, Ain')
  })

  it('prend le département pour choisir entre deux homonymes, et doute sans lui', () => {
    expect(find('Saint-Denis, La Réunion')).toBe('town Saint-Denis, La Réunion')
    expect(find('Saint-Denis, Seine-Saint-Denis, France')).toBe('town Saint-Denis, Seine-Saint-Denis')
    // Une très grande ville l'emporte sur les hameaux du même nom.
    expect(find('Paris, France')).toBe('town Paris')
    expect(find('Saint-Denis, France')).toMatch(/^town Saint-Denis, .* \?$/)
    // Le département contredit le nom : la commune n'est pas inventée.
    expect(find('Rouen, Ain, France')).toBe('area Ain')
  })

  it('situe un lieu-dit par sa commune', () => {
    expect(find('Lieu-dit Fictif, Rouen, Seine-Maritime, France')).toBe('town Rouen, Seine-Maritime')
  })

  it('se contente du département, de la région ou du pays, et le dit', () => {
    expect(find('Commune Fictive, Seine-Maritime, France')).toBe('area Seine-Maritime')
    expect(find('La Réunion')).toBe('area La Réunion')
    expect(find('Bretagne, France')).toBe('region Bretagne')
    expect(find('France')).toBe('country France')
    expect(find('Madagascar')).toBe('country Madagascar')
    expect(find('Afrique')).toBe('zone Afrique')
    expect(find('Côte d’Afrique')).toMatch(/^zone/)
    expect(find('Prusse')).toBe('country Allemagne ?')
    for (const place of ['Bretagne, France', 'Madagascar', 'Afrique', 'Saint-Denis, France', 'près de Rouen, Seine-Maritime']) expect(isApproximate(locate(place, gazetteer)!), place).toBe(true)
    expect(isApproximate(locate('Rouen, Seine-Maritime', gazetteer)!)).toBe(false)
  })

  it('place « près de Rouen » à Rouen, avec un doute', () => {
    expect(find('près de Rouen, Seine-Maritime')).toBe('town Rouen, Seine-Maritime ?')
    expect(find('Environs de Rouen, Seine-Maritime')).toBe('town Rouen, Seine-Maritime ?')
  })

  it('situe les anciennes régions d’origine, sans accent ni article', () => {
    for (const place of ['Cote Malaise', 'Côte malaise', 'CÔTES MALAISES', 'à la côte malaise', 'Côte Malaise, Malaisie', 'Côte Malaise, Asie']) expect(find(place), place).toBe('zone Côte malaise')
    for (const place of ['Côte de Malabar', 'Cote Malabar', 'Côte du Malabar, Inde']) expect(find(place), place).toBe('zone Côte de Malabar')
    expect(['Côte de Guinée', 'Cote des Esclaves', 'Côte de Mozambique', 'Côte de Coromandel', 'Malabar', 'Angole', 'Malacca'].map(find)).toEqual(['zone Côte de Guinée', 'zone Côte des Esclaves', 'zone Côte du Mozambique', 'zone Côte de Coromandel', 'zone Malabar', 'zone Angole', 'zone Malacca'])
    const { at } = locate('Cote Malaise', gazetteer)!
    expect(distanceKm(at, [3.14, 101.69])).toBeLessThan(200)
    // Un nom douteux n'est pas placé. Un pays ou un département garde le sien.
    expect(find('Côte Fictive')).toBeUndefined()
    expect(find('Côte d’Ivoire')).toBe('country Côte d’Ivoire')
    for (const place of ['Côte-d’Or', 'Côte d’Or, France', 'Cote d Or']) expect(find(place), place).toBe('area Côte-d\'Or')
    expect(find('Pays de Caux')).toMatch(/Pays de Caux|Seine-Maritime/)
  })

  it('garde approximative une position choisie à la main pour un lieu vague, sauf avis contraire', () => {
    const at = [4, 102] as const
    const rough = (place: string, mark: object = {}) => isApproximate(fromMark(place, place, { at, source: 'manual', ...mark }, gazetteer))
    expect(['Cote Malaise', 'Afrique', 'Bretagne, France', 'Villefictive', 'Rouen (76)'].map((place) => rough(place))).toEqual([true, true, true, false, false])
    expect([rough('Cote Malaise', { isApproximate: false }), rough('Villefictive', { isApproximate: true })]).toEqual([false, true])
    // Des coordonnées écrites dans le fichier sont prises telles quelles.
    expect(rough('Afrique', { source: 'file' })).toBe(false)
  })

  it('trouve l’étranger, sous son nom français aussi', () => {
    expect(find('Londres, Angleterre')).toBe('town Londres, England')
    expect(find('Londres')).toBe('town Londres, Royaume-Uni')
    expect(find('Cologne, Allemagne')).toMatch(/^town Cologne/)
    expect(find('Nouméa, Nouvelle-Calédonie')).toMatch(/^town Nouméa/)
    // Un village français du même nom, si le lieu cite son département.
    expect(find('Cologne, Gers, France')).toBe('town Cologne, Gers')
    expect(find('Cologne, Gers')).toBe('town Cologne, Gers')
  })

  it('ne devine rien quand rien n’est reconnu', () => {
    for (const place of ['', '?', 'Lieu inconnu', 'Villefictive', '99999']) expect(find(place), place).toBeUndefined()
  })

  it('dit de quel pays la liste est nécessaire', () => {
    expect(['Rouen', 'Rouen, France', 'Basse-Terre, Guadeloupe', 'Londres', 'Gand, Belgique', 'Nouméa, Nouvelle-Calédonie', 'Villefictive'].map(countryNeeded)).toEqual(['FR', 'FR', 'FR', 'GB', 'BE', 'NC', 'FR'])
  })
})

describe('recherche d’une commune', () => {
  it('donne le nom exact d’abord, puis les plus peuplées', () => {
    const names = findTowns(countries.get('FR')!, 'roue').map(({ name }) => name)
    expect(names[0]).toBe('Rouen, Seine-Maritime')
    expect(findTowns(countries.get('FR')!, 'r')).toEqual([])
  })
})

describe('outils', () => {
  it('mesure une distance à vol d’oiseau', () => {
    expect(distanceKm([48.8566, 2.3522], [45.764, 4.8357])).toBeCloseTo(391.5, 0)
    expect(distanceKm([10, 20], [10, 20])).toBe(0)
  })
  it('refuse une position hors du globe', () => {
    expect([[49, 1], [91, 0], [0, 181], ['49', 1], [NaN, 1], [1]].map(isPosition)).toEqual([true, false, false, false, false, false])
  })
  it('compare les noms sans accent ni abréviation', () => {
    expect(['Ste-Foy', 'Lyon 3e', 'Châlons s/ Marne', 'L’Isle-Adam'].map(placeKey)).toEqual(['sainte foy', 'lyon', 'chalons sur marne', 'l isle adam'])
  })
})
