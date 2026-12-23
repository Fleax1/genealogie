import { describe, expect, it } from 'vitest'
import { actsByMonth, blankReading, checkJournal, readingProblem, readingTest, readingTitle, readReading, type Quest, type Reading } from './journal.ts'

const reading = (more: Partial<Reading> = {}): Reading => ({ ...blankReading('2026-12-01'), id: 1, kinds: ['birth'], place: 'Testigny', from: 1800, to: 1810, personIds: [7], ...more })
const quest = (more: Partial<Quest> = {}): Quest => ({ personIds: [7], field: 'birth', place: 'Testigny, France', years: { from: 1802, to: 1805 }, ...more })
const check = (readings: Partial<Reading>[], more?: Partial<Quest>) => checkJournal(readings.map(reading))(quest(more))

describe('acte encore à chercher ?', () => {
  it('non, si toutes ses années sont lues sans rien trouver', () => {
    expect(check([{}])).toMatchObject({ isDone: true, own: [{ id: 1 }] })
    expect(check([{ from: 1800, to: 1803 }, { from: 1804, to: 1810 }]).isDone).toBe(true)
    expect(check([{ from: 1802, to: 1802 }], { years: { from: 1802, to: 1802 } }).isDone).toBe(true)
  })

  it('oui, avec les années qui restent', () => {
    expect(check([{ from: 1803, to: 1804 }])).toMatchObject({ isDone: false, remaining: '1802, 1805' })
    expect(check([{ to: 1803 }]).remaining).toBe('1804 à 1805')
    expect(check([{}], { years: { to: 1805 } }).remaining).toBe('avant 1800')
    expect(check([{}], { years: { from: 1805 } }).remaining).toBe('après 1810')
    expect(check([{}], { years: {} })).toMatchObject({ isDone: false, remaining: 'avant 1800, après 1810' })
  })

  it('oui, si la lecture est à finir, sans années, ou si l’acte y est trouvé mais pas encore saisi', () => {
    for (const more of [{ result: 'partial' }, { from: null, to: null }, { result: 'found' }] as const) {
      const verdict = check([more])
      expect(verdict).toMatchObject({ isDone: false, own: [{}] })
      expect(verdict.remaining).toBeUndefined()
    }
  })

  it('oui, sans rien en dire, si le registre est d’une autre commune, d’une autre sorte ou d’autres années', () => {
    for (const more of [{ place: 'Villefictive' }, { place: '' }, { kinds: ['marriage'] }, { kinds: ['other'] }, { from: 1811, to: 1820 }] as Partial<Reading>[]) {
      expect(check([more])).toEqual({ isDone: false, own: [], others: [] })
    }
  })

  it('ne confond pas deux communes de même nom dans deux départements ou deux pays', () => {
    const at = (one: string, other: string) => check([{ place: one }], { place: other }).isDone
    expect(at('Testigny, Eure', 'Testigny, Eure, France')).toBe(true)
    expect(at('testigny', 'Testigny, Eure')).toBe(true)
    expect(at('Testigny, Eure', 'Testigny, Orne')).toBe(false)
    expect(at('Testigny, Belgique', 'Testigny, France')).toBe(false)
  })

  it('distingue la personne cherchée des autres', () => {
    expect(check([{ personIds: [8] }])).toMatchObject({ isDone: false, own: [], others: [{ personIds: [8] }] })
    expect(check([{ personIds: [8, 7] }]).isDone).toBe(true)
  })

  it('sans personne nommée, la lecture vaut pour tout l’arbre, sauf une trouvaille', () => {
    expect(check([{ personIds: [] }]).isDone).toBe(true)
    expect(check([{ personIds: [], result: 'found' }])).toMatchObject({ own: [], others: [{}] })
  })

  it('un registre absent l’est pour tout le monde', () => {
    expect(check([{ personIds: [8], result: 'unavailable' }]).isDone).toBe(true)
  })
})

describe('saisie', () => {
  const sent = { ...blankReading('2026-12-23'), kinds: ['death', 'birth'], place: ' Testigny  ', from: 1810, personIds: [3, 3] }

  it('nettoie les textes et complète une année seule', () => {
    expect(readReading(sent)).toEqual({ ...blankReading('2026-12-23'), kinds: ['birth', 'death'], place: 'Testigny', from: 1810, to: 1810, personIds: [3] })
  })

  it.each([
    [{ kinds: ['autre'] }], [{ kinds: 'birth' }], [{ result: 'peut-être' }], [{ from: 18 }], [{ from: 1810.5 }], [{ to: '1810' }], [{ personIds: ['3'] }], [{ personIds: Array.from({ length: 51 }, (_, id) => id) }],
    [{ readOn: '23/12/2026' }], [{ readOn: '2026-02-30' }], [{ readOn: '2026-13-01' }], [{ place: 3 }], [{ note: 'a'.repeat(10_001) }],
  ])('refuse %j', (more) => {
    expect(readReading({ ...sent, ...more })).toBeUndefined()
  })

  it('refuse autre chose qu’un objet', () => {
    for (const value of [null, undefined, [], 'lecture']) expect(readReading(value)).toBeUndefined()
  })

  it('dit ce qui manque', () => {
    expect(readingProblem(reading())).toBeUndefined()
    expect(readingProblem(reading({ kinds: [] }))).toMatch(/ce que contient/)
    expect(readingProblem(reading({ place: ' ' }))).toMatch(/quel registre/)
    expect(readingProblem(reading({ place: '', callNumber: '3 E 12' }))).toBeUndefined()
    expect(readingProblem(reading({ from: 1810, to: 1800 }))).toMatch(/après la dernière/)
    expect(readingProblem(reading({ from: 18 }))).toMatch(/quatre chiffres/)
    expect(readingProblem(reading({ link: 'javascript:alert(1)' }))).toMatch(/https/)
  })
})

describe('affichage', () => {
  it('nomme un registre', () => {
    expect(readingTitle(reading())).toBe('Naissances, baptêmes, 1800 à 1810')
    expect(readingTitle(reading({ kinds: ['marriage', 'death'], to: 1800 }))).toBe('Mariages, décès, sépultures, 1800')
    expect(readingTitle(reading({ kinds: ['other'], from: null, to: null }))).toBe('Autre')
  })

  it('se cherche par lieu, cote ou personne', () => {
    const find = (text: string) => readingTest(text, () => 'Émile Fictif')(reading({ callNumber: '3 E 12' }))
    expect(['testi', 'emile', 'fictif 3', ''].map(find)).toEqual([true, true, true, true])
    expect(find('villefictive')).toBe(false)
  })

  it('compte les actes saisis de chaque mois, mois vides compris', () => {
    const at = (year: number, month: number, day = 15) => new Date(year, month - 1, day).getTime()
    const months = actsByMonth([at(2026, 12, 1), at(2026, 12, 31), at(2026, 1), at(2025, 12), at(2025, 11)], new Date(2026, 11, 23))
    expect(months).toHaveLength(12)
    expect(months[0]).toEqual({ label: 'janvier 2026', short: 'janv.', count: 1 })
    expect(months.at(-1)).toEqual({ label: 'décembre 2026', short: 'déc.', count: 2 })
    expect(months.reduce((sum, { count }) => sum + count, 0)).toBe(3)
  })
})
