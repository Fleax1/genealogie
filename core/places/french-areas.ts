import { searchKey } from '../text/text.ts'

/** Départements par région, pour situer un lieu connu seulement par sa région. Régions d'avant et d'après 2016, provinces les plus citées. */
export const FRENCH_REGIONS: Record<string, string> = {
  Alsace: '67 68', Aquitaine: '24 33 40 47 64', Auvergne: '03 15 43 63', 'Basse-Normandie': '14 50 61', Bourgogne: '21 58 71 89', Bretagne: '22 29 35 56',
  Centre: '18 28 36 37 41 45', 'Centre-Val de Loire': '18 28 36 37 41 45', 'Champagne-Ardenne': '08 10 51 52', Corse: '2A 2B', 'Franche-Comté': '25 39 70 90', 'Haute-Normandie': '27 76',
  'Île-de-France': '75 77 78 91 92 93 94 95', 'Languedoc-Roussillon': '11 30 34 48 66', Limousin: '19 23 87', Lorraine: '54 55 57 88', 'Midi-Pyrénées': '09 12 31 32 46 65 81 82',
  'Nord-Pas-de-Calais': '59 62', Picardie: '02 60 80', 'Poitou-Charentes': '16 17 79 86', 'Provence-Alpes-Côte d’Azur': '04 05 06 13 83 84', 'Rhône-Alpes': '01 07 26 38 42 69 73 74',
  'Auvergne-Rhône-Alpes': '01 03 07 15 26 38 42 43 63 69 73 74', 'Bourgogne-Franche-Comté': '21 25 39 58 70 71 89 90', 'Grand Est': '08 10 51 52 54 55 57 67 68 88', 'Hauts-de-France': '02 59 60 62 80',
  Normandie: '14 27 50 61 76', 'Nouvelle-Aquitaine': '16 17 19 23 24 33 40 47 64 79 86 87', Occitanie: '09 11 12 30 31 32 34 46 48 65 66 81 82', 'Pays de la Loire': '44 49 53 72 85',
  Anjou: '49', Artois: '62', Béarn: '64', Berry: '18 36', Bourbonnais: '03', Champagne: '08 10 51 52', Dauphiné: '05 26 38', Flandre: '59', Gascogne: '32 40 65', Languedoc: '11 30 34 48', Maine: '53 72',
  Perche: '28 61', Poitou: '79 85 86', Provence: '04 13 83 84', Roussillon: '66', Saintonge: '17', Touraine: '37', Velay: '43', Vivarais: '07', 'Pays basque': '64', 'Pays de Caux': '76',
}

/** Anciens noms et noms abrégés de départements. */
export const FORMER_DEPARTMENTS: Record<string, string> = {
  'Basses-Alpes': '04', 'Bouches du Rhône': '13', 'Charente-Inférieure': '17', 'Côtes-du-Nord': '22', 'Loire-Inférieure': '44', 'Basses-Pyrénées': '64', 'Bas-Rhin': '67', 'Haut-Rhin': '68', Réunion: '974',
  'La Réunion': '974', 'Île Bourbon': '974', 'Île de La Réunion': '974', Bourbon: '974', 'Seine-Inférieure': '76', 'Seine-et-Oise': '78 91 92 93 94 95', Seine: '75 92 93 94', Meurthe: '54', Corse: '2A 2B', 'Corse-du-Sud': '2A', Guyane: '973', 'Guyane française': '973',
}

const ARTICLES: [article: string, departments: string][] = [
  ['de l’', 'Ain, Aisne, Allier, Ardèche, Ariège, Aube, Aude, Aveyron, Eure, Hérault, Indre, Isère, Oise, Orne, Yonne, Essonne'],
  ['d’', 'Eure-et-Loir, Ille-et-Vilaine, Indre-et-Loire'],
  ['du ', "Calvados, Cantal, Cher, Doubs, Finistère, Gard, Gers, Jura, Loiret, Lot, Morbihan, Nord, Pas-de-Calais, Puy-de-Dôme, Rhône, Tarn, Var, Val-de-Marne, Val-d'Oise, Territoire de Belfort"],
  ['des ', "Alpes-de-Haute-Provence, Hautes-Alpes, Alpes-Maritimes, Ardennes, Bouches-du-Rhône, Côtes-d'Armor, Landes, Deux-Sèvres, Pyrénées-Atlantiques, Hautes-Pyrénées, Pyrénées-Orientales, Vosges, Yvelines, Hauts-de-Seine"],
  ['de ', 'Saône-et-Loire, Seine-et-Marne, Loir-et-Cher, Lot-et-Garonne, Maine-et-Loire, Meurthe-et-Moselle, Tarn-et-Garonne, Vaucluse, Mayotte, La Réunion'],
]
const articles = new Map(ARTICLES.flatMap(([article, names]) => names.split(', ').map((name) => [name, article])))
/** Départements qui se disent avec « de la » ou « de ». Vienne n'y est pas : c'est aussi une ville. */
const OTHER_DEPARTMENTS = `Charente, Charente-Maritime, Corrèze, Côte-d'Or, Creuse, Dordogne, Drôme, Haute-Garonne, Gironde, Loire, Haute-Loire, Loire-Atlantique, Lozère, Manche, Marne, Haute-Marne,
Mayenne, Meuse, Moselle, Nièvre, Sarthe, Savoie, Haute-Savoie, Seine-Maritime, Haute-Saône, Somme, Vendée, Haute-Vienne, Seine-Saint-Denis, Haute-Corse, Martinique, Guadeloupe`.split(/,\s+/)
const areaNames = new Set([...Object.keys(FRENCH_REGIONS), ...Object.keys(FORMER_DEPARTMENTS), ...articles.keys(), ...OTHER_DEPARTMENTS].map(searchKey))
/** Vrai pour une région ou un département, d'hier ou d'aujourd'hui : on ne dit pas « à Normandie ». */
export const isFrenchArea = (text: string): boolean => areaNames.has(searchKey(text))

/** Services dont le nom ne suit pas celui du département. */
const OTHER_ARCHIVES: Record<string, string> = {
  67: 'Archives d’Alsace, Bas-Rhin', 68: 'Archives d’Alsace, Haut-Rhin', 75: 'Archives de Paris', 972: 'Archives de la Martinique', 973: 'Archives de la Guyane',
}
/** « Archives départementales de la Seine-Maritime » */
export const archivesOf = (code: string, name: string): string =>
  OTHER_ARCHIVES[code] ?? `Archives départementales ${articles.get(name) ?? 'de la '}${name.replaceAll('\'', '’')}`
