import { describe, expect, it } from 'vitest'
import { cleanPlace, searchKey } from './text.ts'

describe('searchKey', () => {
  it.each([
    ['Étienne  LEFÈVRE', 'etienne lefevre'],
    ['Jean-Baptiste', 'jean baptiste'],
    ['d’Œuvre', 'd oeuvre'],
    ["l'Hôpital", 'l hopital'],
    ['e\u0301', 'e'],
    ['  ', ''],
  ])('« %s » devient « %s »', (text, expected) => {
    expect(searchKey(text)).toBe(expected)
  })
})

describe('cleanPlace', () => {
  it('retire les espaces et les virgules en trop, sans changer les mots', () => {
    expect(cleanPlace(' Bourg-Modèle ,, Département-Test,  France, ')).toBe('Bourg-Modèle, Département-Test, France')
    expect(cleanPlace(' , ')).toBe('')
  })
})
