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

/** Un pixel, dans un PNG valide. */
export const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

/** Un GDZ fictif, dont chaque image a un contenu reconnaissable. */
export function fictionalArchive(individuals: number, seed: number) {
  const { gedcom: content, mediaFiles, expected } = generateTree({ individuals, seed })
  const files = mediaFiles.map((name) => ({ name, content: `image de ${name}, arbre ${seed}` }))
  return { archive: buildZip([{ name: 'gedcom.ged', content }, ...files]), expected }
}
