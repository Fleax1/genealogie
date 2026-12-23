import { describe, expect, it } from 'vitest'
import { lifespan, yearLabel } from './lifespan.ts'

describe('yearLabel', () => {
  it.each([
    ['12 MAR 1802', '1802'],
    ['ABT 1780', 'vers 1780'],
    ['EST 1780', 'vers 1780'],
    ['BEF 1780', 'avant 1780'],
    ['AFT 3 JAN 1780', 'après 1780'],
    ['BET 1780 AND 1785', '1780/1785'],
    ['BET JAN 1780 AND MAR 1780', '1780'],
    ['FRENCH_R 1 VEND 8', '1799'],
    ['ABT FRENCH_R 8', 'vers 1799'],
    ['une date illisible', undefined],
    ['', undefined],
  ])('« %s » donne %s', (text, expected) => {
    expect(yearLabel(text)).toBe(expected)
  })
})

describe('lifespan', () => {
  it('résume la naissance et le décès', () => {
    expect(lifespan('1802', '1870')).toBe('1802 – 1870')
    expect(lifespan('ABT 1802', undefined)).toBe('° vers 1802')
    expect(lifespan(undefined, 'BEF 1870')).toBe('† avant 1870')
    expect(lifespan(undefined, 'illisible')).toBe('')
  })
})
