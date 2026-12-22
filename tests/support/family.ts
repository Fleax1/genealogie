import { gedcom } from './gedcom.ts'
import { generateTree } from './tree.ts'
import { buildZip } from './zip.ts'

export const file = (...lines: string[]) => gedcom('7.0', ...lines)

export const person = (id: string, name: string, birth?: string) => [
  `0 @${id}@ INDI`, `1 NAME ${name}`, ...(birth ? ['1 BIRT', `2 DATE ${birth}`] : []),
]

/** Un couple et son fils Jean, né en 1802. */
export const family = [
  ...person('I1', 'Pierre /Témoin/', '1770'),
  ...person('I2', 'Anne /Fictif/', '1775'),
  ...person('I3', 'Jean /Témoin/', '12 MAR 1802'),
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@',
]

/** La même famille, avec Rose, marraine de Jean et témoin du mariage. Elle cite Jean en retour. */
export const witnesses = [
  ...family.slice(0, -4),
  '2 ASSO @I4@', '3 ROLE GODP', '4 PHRASE marraine', '1 ASSO @I9@', '2 ROLE WITN',
  ...person('I4', 'Rose /Modèle/', '1780'), '1 ASSO @I3@', '2 ROLE FRIEND', '1 ASSO @I3@', '2 ROLE NGHBR',
  ...family.slice(-4), '1 MARR', '2 DATE 1800', '2 ASSO @I4@', '3 ROLE WITN',
]

/** Des événements avec et sans preuve, et d'autres qui n'ont pas eu lieu. */
export const proofs = [
  ...person('I1', 'Jean /Témoin/', '1802'), '2 SOUR @S1@', '1 BIRT', '2 DATE 1803', '1 CHR', '2 NOTE Vu', '3 SOUR @S1@', '1 OCCU fileur', '2 SOUR @VOID@',
  '1 DEAT Y', '2 SOUR @VOID@', '3 PAGE vue 12', '1 SOUR @S1@', '1 NO MARR', '1 RESI', '2 OBJE @O1@', '2 PLAC Testigny',
  ...person('I2', 'Anne /Fictif/'), '1 NO MARR', '2 DATE TO 1830', '1 BURI', '2 NOTE Le mot "tag":"SOUR" dans un texte',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 NO MARR', '2 SOUR @S1@', '1 DIV Y',
  '0 @S1@ SOUR', '1 TITL Registre fictif', '0 @O1@ OBJE', '1 FILE acte.jpg', '2 FORM image/jpeg',
]

const map = (latitude: string, longitude: string) => ['3 MAP', `4 LATI ${latitude}`, `4 LONG ${longitude}`]
/** Des lieux avec leurs coordonnées, dont certaines ne veulent rien dire. */
export const located = [
  ...person('I1', 'Jean /Témoin/', '1802'), '2 PLAC Villefictive, France', ...map('N49.44', 'E1.1'), '1 OCCU fileur', '2 PLAC Testigny, France', '1 OCCU maire', '2 PLAC Ailleurs', ...map('N95', 'E1'),
  '1 DEAT', '2 DATE 1850', '2 PLAC Bourg-Fictif', ...map('S20.88', 'W55.45'), '1 BURI', '2 PLAC Bourg-Fictif', ...map('nord', 'E1'),
]

/** Un pixel, dans un PNG valide. */
export const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** De quoi passer pour un JPEG aux yeux du serveur, avec un contenu reconnaissable. */
export const tinyJpeg = (label = 'photo') => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(label), Buffer.from([0xff, 0xd9])])

/** Un GDZ fictif, dont chaque image a un contenu reconnaissable. */
export function fictionalArchive(individuals: number, seed: number) {
  const { gedcom: content, mediaFiles, expected } = generateTree({ individuals, seed })
  const files = mediaFiles.map((name) => ({ name, content: `image de ${name}, arbre ${seed}` }))
  return { archive: buildZip([{ name: 'gedcom.ged', content }, ...files]), expected }
}
