import { describe, expect, it } from 'vitest'
import { keepCedilla, phoneticKey } from './phonetic.ts'
import { searchKey } from './text.ts'

const sound = (word: string) => phoneticKey(searchKey(keepCedilla(word)))

describe('phoneticKey', () => {
  it.each([
    ['Lefèvre', 'Lefebvre'], ['Dupont', 'Dupond'], ['Dupuy', 'Dupuis'], ['Renault', 'Renaud'], ['Renaud', 'Reno'],
    ['Gauthier', 'Gautier'], ['Gaultier', 'Gotier'], ['Thibault', 'Thibaut'], ['Leclerc', 'Leclercq'], ['Leclerc', 'Leclair'],
    ['Lemaître', 'Lemaistre'], ['Lemaître', 'Lemètre'], ['Prévost', 'Prévot'], ['Philippe', 'Filipe'], ['Thomas', 'Tomas'],
    ['Mathieu', 'Matthieu'], ['Mathieu', 'Mathieux'], ['Boulanger', 'Boulenger'], ['Hénault', 'Esnault'], ['Étienne', 'Estienne'],
    ['Catherine', 'Katherine'], ['Baptiste', 'Batiste'], ['Guillaume', 'Guilleaume'], ['Jean', 'Jehan'], ['Simon', 'Symon'],
    ['Martin', 'Martain'], ['Rousseau', 'Rousseaux'], ['Quentin', 'Cantin'], ['Chrétien', 'Crétien'], ['Schmitt', 'Schmidt'],
    ['Geoffroy', 'Joffroi'], ['Lambert', 'Lembert'], ['Rose', 'Roze'], ['Françoise', 'Fransoise'], ['Perrin', 'Perin'], ['Blanc', 'Blan'], ['Lebourg', 'Lebour'], ['Témoin', 'Témoing'],
  ])('« %s » et « %s » se prononcent pareil', (one, other) => {
    expect(sound(one)).toBe(sound(other))
  })

  it.each([
    ['Martin', 'Martine'], ['Jean', 'Jeanne'], ['Dupont', 'Dupuis'], ['Rose', 'Rosse'], ['Moreau', 'Morin'], ['Roger', 'Rocher'],
    ['Simon', 'Simone'], ['Blanc', 'Blin'], ['Petit', 'Petiot'], ['Louis', 'Louise'], ['Durand', 'Duret'],
  ])('« %s » et « %s » restent distincts', (one, other) => {
    expect(sound(one)).not.toBe(sound(other))
  })

  it('ne rend jamais une clé vide pour un mot', () => {
    for (const word of ['h', 'e', 'st', 'x', '1802']) expect(phoneticKey(word)).not.toBe('')
  })
})
