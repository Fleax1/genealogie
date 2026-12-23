import { describe, expect, it } from 'vitest'
import {
  addClue, addHypothesis, blankCase, caseProblem, cluesFor, looseClues, nextId, questionAbout, readCase, readingsOf, withoutHypothesis,
  type CaseInput, type Clue, type Hypothesis,
} from './cases.ts'
import { EditError } from '../edit/edit.ts'
import { blankReading, type Reading } from './journal.ts'

const hypothesis = (id: number, more: Partial<Hypothesis> = {}): Hypothesis => ({ id, text: `Hypothèse ${id}`, personId: null, verdict: 'open', ...more })
const clue = (id: number, more: Partial<Clue> = {}): Clue => ({ id, text: `Indice ${id}`, reference: '', link: '', actId: null, weights: [], ...more })
const input = (more: Partial<CaseInput> = {}): CaseInput => ({ ...blankCase(), question: 'Qui est le père de Jean ?', personIds: [7], ...more })

describe('indices pour et contre', () => {
  const one = input({
    hypotheses: [hypothesis(1), hypothesis(2)],
    clues: [clue(1, { weights: [{ hypothesisId: 1, side: 'for' }, { hypothesisId: 2, side: 'against' }] }), clue(2, { weights: [{ hypothesisId: 1, side: 'against' }] }), clue(3)],
  })
  const ids = (list: readonly Clue[]) => list.map(({ id }) => id)

  it('un même indice peut appuyer une hypothèse et en contredire une autre', () => {
    expect([ids(cluesFor(one, 1, 'for')), ids(cluesFor(one, 1, 'against')), ids(cluesFor(one, 2, 'for')), ids(cluesFor(one, 2, 'against'))]).toEqual([[1], [2], [], [1]])
  })

  it('un indice sans poids reste à classer', () => expect(ids(looseClues(one))).toEqual([3]))

  it('retirer une hypothèse garde les indices, sans leur poids sur elle', () => {
    const rest = withoutHypothesis(one, 1)
    expect(ids(rest.hypotheses as unknown as Clue[])).toEqual([2])
    expect(rest.clues.map(({ weights }) => weights.length)).toEqual([1, 0, 0])
  })

  it('un numéro ajouté à la main ne rencontre jamais celui d’une piste de Claude', () => {
    expect(nextId([])).toBe(1)
    expect(nextId([{ id: -12 }])).toBe(1)
    expect(nextId([{ id: 4 }, { id: -12 }, { id: 2 }])).toBe(5)
  })
})

describe('saisie d’un dossier', () => {
  it('relit un dossier complet, et nettoie ses textes', () => {
    const full = input({ note: ' Reprendre en 1802\r\nà la lettre F ', state: 'paused', hypotheses: [hypothesis(1, { personId: 9, verdict: 'kept' }), hypothesis(-3)], clues: [clue(1, { reference: ' Vue 12 ', actId: 4, link: 'https://example.org', weights: [{ hypothesisId: -3, side: 'for' }] })] })
    expect(readCase(full)).toEqual({ ...full, note: 'Reprendre en 1802\nà la lettre F', clues: [{ ...full.clues[0], reference: 'Vue 12' }] })
  })

  it('retire ce qui se répète ou ne vise plus rien', () => {
    const read = readCase(input({ personIds: [7, 7], hypotheses: [hypothesis(1)], clues: [clue(1, { weights: [{ hypothesisId: 1, side: 'for' }, { hypothesisId: 1, side: 'against' }, { hypothesisId: 5, side: 'for' }] })] }))
    expect(read).toMatchObject({ personIds: [7], clues: [{ weights: [{ hypothesisId: 1, side: 'for' }] }] })
  })

  it('refuse une forme inconnue', () => {
    const bad = [
      null, {}, input({ state: 'autre' as 'open' }), input({ personIds: ['7' as unknown as number] }), input({ hypotheses: [hypothesis(1), hypothesis(1)] }), input({ hypotheses: [hypothesis(0)] }),
      input({ hypotheses: [hypothesis(1, { verdict: 'x' as 'open' })] }), input({ clues: [clue(1, { weights: [{ hypothesisId: 1, side: 'x' as 'for' }] })] }), input({ clues: [clue(1.5)] }), input({ note: 'a'.repeat(20_000) }),
    ]
    for (const one of bad) expect(readCase(one)).toBeUndefined()
  })

  it('dit ce qui manque', () => {
    expect(caseProblem(input())).toBeUndefined()
    expect(caseProblem(input({ question: ' ' }))).toMatch(/question/)
    expect(caseProblem(input({ hypotheses: [hypothesis(1, { text: '' })] }))).toMatch(/hypothèse/)
    // Une personne de l'arbre suffit à dire une hypothèse.
    expect(caseProblem(input({ hypotheses: [hypothesis(1, { text: '', personId: 3 })] }))).toBeUndefined()
    expect(caseProblem(input({ clues: [clue(1, { text: '' })] }))).toMatch(/indice/)
    expect(caseProblem(input({ clues: [clue(1, { link: 'javascript:alert(1)' })] }))).toMatch(/https/)
  })

  it('pose la question d’un parent inconnu', () => {
    expect(questionAbout('Jean Témoin', ['father', 'mother'])).toBe('Qui sont les parents de Jean Témoin ?')
    expect(questionAbout('Anne Fictif', ['father'])).toBe('Qui est le père d’Anne Fictif ?')
    expect(questionAbout('Anne Fictif', ['mother'])).toBe('Qui est la mère d’Anne Fictif ?')
    expect(questionAbout('Anne Fictif', [])).toBe('')
  })
})

describe('piste validée', () => {
  it('entre dans le dossier sous le numéro de sa proposition', () => {
    const first = addHypothesis(input(), 12, { text: 'Marc', personId: 9 })
    expect(first.hypotheses).toEqual([{ id: -12, text: 'Marc', personId: 9, verdict: 'open' }])
    const next = addClue(first, 13, { text: 'Parrain', reference: '', link: '', actId: null, weights: [{ hypothesisId: -12, side: 'for' }] })
    expect(cluesFor(next, -12, 'for')).toMatchObject([{ id: -13, text: 'Parrain' }])
  })

  it('refuse ce qui y est déjà, ou une hypothèse absente', () => {
    const one = input({ hypotheses: [hypothesis(1, { text: 'Marc, meunier' })], clues: [clue(1, { text: 'Parrain en 1802' })] })
    expect(() => addHypothesis(one, 2, { text: 'marc  meunier', personId: null })).toThrow(EditError)
    expect(() => addClue(one, 2, { ...clue(0), text: 'parrain en 1802' })).toThrow(/déjà/)
    expect(() => addClue(one, 2, { ...clue(0), text: 'Autre', weights: [{ hypothesisId: 9, side: 'for' }] })).toThrow(/hypothèse/)
  })
})

describe('registres déjà vus', () => {
  it('prend ceux lus pour les personnes du dossier ou d’une hypothèse', () => {
    const reading = (id: number, personIds: number[]): Reading => ({ ...blankReading('2026-12-01'), id, kinds: ['birth'], personIds })
    const list = [reading(1, [7]), reading(2, [8]), reading(3, [9, 8]), reading(4, [])]
    expect(readingsOf(input({ hypotheses: [hypothesis(1, { personId: 9 })] }), list).map(({ id }) => id)).toEqual([1, 3])
  })
})
