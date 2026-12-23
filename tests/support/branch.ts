import { file, person, tinyPng } from './family.ts'
import { buildZip } from './zip.ts'

/** Tout ce qui, dans l'arbre ci-dessous, parle de quelqu'un en dehors des ancêtres de Luc. */
export const OUTSIDE = /Basile|Z[ée]lie|[ÉE]cart[ée]e|Octave|Nina|SECRET|Cachebourg|\b(?:1875|1912|1913|1950|1990)\b/i

/**
 * Luc, ses parents Jean et Rose, et leurs parents Paul, Anne et Gaspard. En dehors de ses ancêtres : Basile, frère de Jean,
 * Zélie, seconde épouse de Jean, leur fils Octave, et Nina, fille de Luc, vivante. Les fiches des uns citent les autres.
 */
const branchFamily = file(
  ...person('I1', 'Paul /Témoin/', '1840'), '2 PLAC Vieuxbourg', '2 SOUR @S1@', '1 SEX M', '1 OCCU menuisier', '1 OCCU associé de Zélie Écartée', '1 DEAT', '2 DATE 1900',
  '1 NOTE Il aimait la forêt.', '1 NOTE Basile a repris sa ferme.', '1 OBJE @O1@', '1 OBJE @O2@', '1 OBJE @O3@', '1 SOUR @S2@', '1 ASSO @I4@', '2 ROLE FRIEND',
  ...person('I2', 'Anne /Fictif/', '1845'), '1 SEX F', '1 DEAT', '2 DATE 1910', '1 SNOTE @N1@', '1 SNOTE @N2@',
  ...person('I3', 'Jean /Témoin/', '1870'), '1 SEX M', '1 DEAT', '2 DATE 1940', '1 EVEN fête', '2 TYPE Naissance de Octave', '2 DATE 1912',
  ...person('I4', 'Basile /Témoin/', '1875'), '2 PLAC Cachebourg', '2 ASSO @I1@', '3 ROLE GODP', '1 SEX M', '1 DEAT', '2 DATE 1950', '1 SOUR @S2@', '1 OBJE @O4@', '1 NOTE SECRET',
  ...person('I5', 'Rose /Modèle/', '1872'), '1 SEX F', '1 DEAT', '2 DATE 1909',
  ...person('I6', 'Gaspard /Modèle/', '1845'), '1 SEX M', '1 DEAT', '2 DATE 1899',
  ...person('I7', 'Luc /Témoin/', '1900'), '1 SEX M', '1 DEAT', '2 DATE 1970',
  ...person('I8', 'Zélie /Écartée/', '1875'), '1 SEX F', '1 DEAT', '2 DATE 1950',
  ...person('I9', 'Octave /Témoin/', '1912'), '1 SEX M', '1 DEAT', '2 DATE 1990',
  ...person('I10', 'Nina /Témoin/', '1990'), '1 SEX F',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '1 CHIL @I4@', '1 MARR', '2 DATE 1868', '2 PLAC Vieuxbourg', '2 ASSO @I4@', '3 ROLE WITN',
  '0 @F2@ FAM', '1 HUSB @I3@', '1 WIFE @I5@', '1 CHIL @I7@', '1 MARR', '2 DATE 1898', '2 PLAC Testigny',
  '0 @F3@ FAM', '1 HUSB @I6@', '1 CHIL @I5@',
  '0 @F4@ FAM', '1 HUSB @I3@', '1 WIFE @I8@', '1 CHIL @I9@', '1 MARR', '2 DATE 1912', '2 PLAC Cachebourg', '2 NOTE SECRET', '2 ASSO @I1@', '3 ROLE WITN',
  '0 @F5@ FAM', '1 HUSB @I7@', '1 CHIL @I10@',
  '0 @S1@ SOUR', '1 TITL Registre de Vieuxbourg', '0 @S2@ SOUR', '1 TITL Partage SECRET',
  '0 @N1@ SNOTE Note partagée sur la guerre', '0 @N2@ SNOTE Lettre à Basile Témoin',
  ...['Portrait de Paul', 'Vacances avec Zélie Écartée', 'Moulin', 'SECRET'].flatMap((title, rank) => [`0 @O${rank + 1}@ OBJE`, `1 FILE ${title === 'Moulin' ? 'Basile Temoin.png' : `o${rank + 1}.png`}`, '2 FORM image/png', `2 TITL ${title}`]),
)

export const branchArchive = buildZip([
  { name: 'gedcom.ged', content: branchFamily },
  ...['o1.png', 'o2.png', 'Basile Temoin.png', 'o4.png'].map((name) => ({ name, content: tinyPng })),
])
