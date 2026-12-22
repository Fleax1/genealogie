import { file, person } from './family.ts'

/** Vie d'une personne fictive : naissance, décès et autres événements, chacun avec sa date et son lieu. */
type Fact = [tag: string, date: string, place: string, value?: string]
const someone = (id: string, name: string, sex: 'M' | 'F', ...facts: Fact[]) => [
  ...person(id, name), `1 SEX ${sex}`,
  ...facts.flatMap(([tag, date, place, value]) => [`1 ${tag}${value ? ` ${value}` : ''}`, ...(date ? [`2 DATE ${date}`] : []), ...(place ? [`2 PLAC ${place}`] : [])]),
]
const family = (id: string, father: string, mother: string, children: string[], wedding?: [date: string, place: string]) => [
  `0 @${id}@ FAM`, `1 HUSB @${father}@`, `1 WIFE @${mother}@`, ...children.map((child) => `1 CHIL @${child}@`), ...(wedding ? ['1 MARR', `2 DATE ${wedding[0]}`, `2 PLAC ${wedding[1]}`] : []),
]

/** Cinq générations inventées, avec un pays seul, une origine vague et un lieu que rien ne permet de reconnaître. */
export const travellers = file(
  ...someone('I1', 'Jean /Témoin/', 'M', ['BIRT', '3 MAY 1900', 'Rouen, Seine-Maritime, France'], ['OCCU', '1925', 'Le Havre, Seine-Maritime, France', 'marin'], ['CENS', '1931', 'Paris, France'], ['DEAT', '1970', 'Nantes, Loire-Atlantique, France']),
  ...someone('I2', 'Pierre /Témoin/', 'M', ['BIRT', '1870', 'Dieppe, Seine-Maritime, France'], ['DEAT', '1940', 'Rouen, Seine-Maritime, France']),
  ...someone('I3', 'Anne /Fictif/', 'F', ['BIRT', '1875', 'Rennes, Ille-et-Vilaine, France'], ['DEAT', 'AFT 1945', 'Rouen, Seine-Maritime, France']),
  ...someone('I4', 'Louis /Témoin/', 'M', ['BIRT', '1840', 'Abbeville, Somme, France']), ...someone('I5', 'Rose /Modèle/', 'F', ['BIRT', '1845', 'Lille, Nord, France']),
  ...someone('I6', 'René /Fictif/', 'M', ['BIRT', '1842', 'Quimper, Finistère, France']), ...someone('I7', 'Zoé /Gabarit/', 'F', ['BIRT', '1848', 'Lyon, Rhône, France']),
  ...someone('I8', 'Noël /Témoin/', 'M', ['BIRT', '1810', 'Amiens, Somme, France']), ...someone('I9', 'Marie /Spécimen/', 'F', ['BIRT', '1815', 'Bruges, Belgique']),
  ...someone('I10', 'Marc /Modèle/', 'M', ['BIRT', '1812', 'Gand, Belgique']), ...someone('I11', 'Lise /Prétexte/', 'F', ['BIRT', '1818', 'Arras, Pas-de-Calais, France']),
  ...someone('I12', 'Yves /Fictif/', 'M', ['BIRT', '1808', 'Brest, Finistère, France']), ...someone('I13', 'Awa /Exemple/', 'F', ['BIRT', '', 'Afrique']),
  ...someone('I14', 'Paul /Gabarit/', 'M', ['BIRT', '1820', 'Italie']), ...someone('I15', 'Jeanne /Essai/', 'F', ['BIRT', '1822', 'Lieu-dit Introuvablix']),
  ...someone('I16', 'Luc /Témoin/', 'M', ['BIRT', '1780', 'Bordeaux, Gironde, France']), ...someone('I24', 'Éloi /Fictif/', 'M', ['BIRT', '1775', 'La Rochelle, Charente-Maritime, France']),
  ...family('F1', 'I2', 'I3', ['I1'], ['1898', 'Rouen, Seine-Maritime, France']), ...family('F2', 'I4', 'I5', ['I2'], ['1868', 'Dieppe, Seine-Maritime, France']), ...family('F3', 'I6', 'I7', ['I3']),
  ...family('F4', 'I8', 'I9', ['I4']), ...family('F5', 'I10', 'I11', ['I5']), ...family('F6', 'I12', 'I13', ['I6']), ...family('F7', 'I14', 'I15', ['I7']),
  '0 @F8@ FAM', '1 HUSB @I16@', '1 CHIL @I8@', '0 @F9@ FAM', '1 HUSB @I24@', '1 CHIL @I12@',
)
