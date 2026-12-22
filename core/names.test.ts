import { describe, expect, it } from 'vitest'
import { shortLife } from './lifespan.ts'
import { initials, shortGiven } from './names.ts'

describe('noms sur une petite carte', () => {
  it('raccourcit les prénoms suivants', () => {
    expect(['Jean Marie  Pierre', 'Jean-Marie', '', 'Zoé Élise'].map(shortGiven)).toEqual(['Jean M. P.', 'Jean-Marie', '', 'Zoé É.'])
  })

  it('donne des initiales, sans la particule', () => {
    const of = (given: string, surname: string) => initials({ given, surname })
    expect([of('Étienne', 'Témoin'), of('Zoé', 'de Modèle'), of('Jean', ''), of('', 'du bois'), of('', '?')]).toEqual(['ÉT', 'ZM', 'J', 'D', '?'])
  })

  it('raccourcit les années approchées', () => {
    expect(shortLife('vers 1802 – après 1850')).toBe('~1802 – >1850')
  })
})
