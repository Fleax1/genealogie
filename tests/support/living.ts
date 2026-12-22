import { file, person, tinyPng } from './family.ts'
import { buildZip } from './zip.ts'

/** Tout ce qui, dans l'arbre ci-dessous, parle d'une personne vivante. Rien de cela ne doit sortir quand elles sont masquées.
 * Les années sont des nombres entiers : l'heure d'un import, en millisecondes, peut contenir « 1981 ». */
export const REVEALING = /L[ée]a\b|Marc\b|Tomas|Caché|Pupuce|Cachebourg|SECRET|\b(?:1950|1948|1975|1981)\b/i

/**
 * Paul et Anne, décédés, ont une fille vivante, Léa, mariée à Marc et mère de Tomas. Des notes, des sources, des images
 * et des témoins des uns citent les autres.
 */
export const livingFamily = file(
  ...person('I1', 'Paul /Témoin/', '4 FEB 1900'), '2 PLAC Vieuxbourg', '2 SOUR @S1@', '2 OBJE @O1@', '1 SEX M',
  '1 OCCU menuisier', '1 OCCU employé de Marc Caché', '1 DEAT', '2 DATE 1979', '2 PLAC Testigny',
  '1 EVEN un départ', '2 TYPE Naissance de Tomas', '2 DATE 3 MAR 1981',
  '1 NOTE Il aimait la forêt.', '1 NOTE Chez sa petite-fille : photo avec Tomas.', '1 SNOTE @N1@', '1 SNOTE @N2@',
  '1 OBJE @O2@', '1 OBJE @O3@', '1 ASSO @I3@', '2 ROLE FRIEND', '1 ASSO @VOID@', '2 PHRASE Léa Témoin, sa fille',
  ...person('I2', 'Anne /Fictif/', '1905'), '1 SEX F', '1 DEAT', '2 DATE 1990', '1 BURI', '2 DATE 1990', '2 ASSO @I3@', '3 ROLE WITN',
  '1 RESI', '2 DATE 1960', '2 PLAC Testigny', '2 SOUR @S2@', '2 SOUR @S3@', '3 PAGE vue 3', '3 PAGE acte de Léa Témoin',
  ...person('I3', 'Léa /Témoin/', '5 MAY 1950'), '2 PLAC Cachebourg', '2 SOUR @S2@', '1 SEX F', '1 NAME Pupuce', '1 OCCU SECRET', '1 NOTE SECRET', '1 OBJE @O4@',
  ...person('I4', 'Marc /Caché/', '1948'), '1 SEX M', '1 OBJE @O5@',
  ...person('I5', 'Tomas /Caché/', '1981'), '1 SEX M',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '1 MARR', '2 DATE 1925', '2 PLAC Vieuxbourg', '2 SOUR @S1@', '1 NOTE Union de Paul et Anne',
  '0 @F2@ FAM', '1 HUSB @I4@', '1 WIFE @I3@', '1 CHIL @I5@', '1 MARR', '2 DATE 1975', '2 PLAC Cachebourg', '2 ASSO @I1@', '3 ROLE WITN', '2 OBJE @O6@',
  '0 @S1@ SOUR', '1 TITL Registre de Vieuxbourg', '1 NOTE Registre complet',
  '0 @S2@ SOUR', '1 TITL Livret cité par une personne vivante, SECRET', '1 OBJE @O7@',
  '0 @S3@ SOUR', '1 TITL Recensement',
  '0 @N1@ SNOTE Note partagée sur la guerre', '0 @N2@ SNOTE Lettre à Léa Témoin',
  ...['o1.png', 'o2.png', 'Paul et Lea Témoin.png', 'o4.png', 'o5.png', 'o6.png', 'o7.png'].flatMap((name, rank) => [
    `0 @O${rank + 1}@ OBJE`, `1 FILE ${name}`, '2 FORM image/png', `2 TITL ${rank < 2 ? `Portrait ${rank + 1} de Paul` : rank === 2 ? 'Vacances' : 'SECRET'}`,
  ]),
)

export const livingArchive = buildZip([
  { name: 'gedcom.ged', content: livingFamily },
  ...['o1.png', 'o2.png', 'Paul et Lea Témoin.png', 'o4.png', 'o5.png', 'o6.png', 'o7.png'].map((name) => ({ name, content: tinyPng })),
])
