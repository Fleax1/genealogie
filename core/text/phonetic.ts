/**
 * Clé phonétique d'un mot, pour rapprocher les graphies d'un même nom français.
 * Règles appliquées dans l'ordre. En majuscules ou en chiffres, un son :
 * S = ch, G = gu, J = j, N = gn, U = ou, 1 = an, 2 = in, 3 = on.
 */
const RULES: readonly (readonly [RegExp, string])[] = [
  [/y/g, 'i'],
  [/w/g, 'v'],
  [/ph/g, 'f'],
  [/sch|sh/g, 'S'],
  [/ch(?=[rlt])/g, 'k'],
  [/ch/g, 'S'],
  [/h/g, ''],
  // Un « s » que la prononciation a perdu : Estienne, Esnault, Lemaistre, Prévost.
  [/^es(?=[bcdfglmnpqrtv])/, 'e'],
  [/aist(?=r)/g, 'ait'],
  [/ost$/, 'ot'],
  [/gn/g, 'N'],
  [/gu(?=[ei])/g, 'G'],
  [/ge(?=[aou])|g(?=[ei])/g, 'J'],
  [/j/g, 'J'],
  [/g/g, 'G'],
  [/cqu?|ck|qu?/g, 'k'],
  [/sc(?=[ei])/g, 's'],
  [/c(?=[ei])/g, 's'],
  [/c/g, 'k'],
  [/bv/g, 'v'],
  [/pt/g, 't'],
  // Voyelles composées.
  [/aul(?=[tdsx])/g, 'o'],
  [/eau|au/g, 'o'],
  [/oeu|oe|eu/g, 'e'],
  [/ean/g, 'an'],
  [/oin/g, 'u2'],
  // Voyelles nasales, sauf devant une voyelle ou une consonne doublée.
  [/i(?:en|em)(?![aeiounm])/g, 'i2'],
  [/(?:ain|ein|aim|in|im|un|um)(?![aeiounm])/g, '2'],
  [/(?:an|am|en|em)(?![aeiounm])/g, '1'],
  [/(?:on|om)(?![aeiounm])/g, '3'],
  [/ou/g, 'U'],
  [/oi/g, 'ua'],
  [/ai|ei/g, 'e'],
  [/(?<=[aeiouU])s(?=[aeiouU123])/g, 'z'],
  // Lettres muettes à la fin.
  [/(?<=[r123])[kG]+$/, ''],
  [/(?<=.)(?:er|ez)$/, 'e'],
  [/(?<=.)[tdsxpz]+$/, ''],
  [/(?<=[^e])e$/, ''],
  [/x/g, 'ks'],
  [/(.)\1+/g, '$1'],
]

/** Sans cédille, « ç » se lirait « k ». À appliquer avant searchKey, qui retire les accents. */
export const keepCedilla = (text: string) => text.normalize('NFC').replace(/ç/gi, 'ss')

/** Attend un mot passé par keepCedilla puis searchKey. */
export function phoneticKey(word: string): string {
  let key = word
  for (const [pattern, sound] of RULES) key = key.replace(pattern, sound)
  return key || word
}
