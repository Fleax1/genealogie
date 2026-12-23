import { describe, expect, it } from 'vitest'
import { parse, toLines } from '../../tests/support/gedcom.ts'
import { actTitle, blankAct, isWebAddress, planEvent, readAct, readActFields, writeAct, type KnownEvent } from './acts.ts'

const source = (...lines: string[]) => parse('7.0', '0 @S1@ SOUR', ...lines).records.find(({ xref }) => xref === '@S1@')!
const names = (xref: string) => (xref === '@R1@' ? 'Archives de Testigny' : undefined)
const full = [
  '1 TITL Mariage Témoin', '1 AUTH Le greffier', '1 REPO @R1@', '2 CALN 3 E 12', '3 MEDI BOOK', '1 _REGISTER 1801-1805', '1 _VIEW 43', '1 _LINK https://exemple.fr/43', '1 TEXT L’an dix', '2 CONT le vingt',
]

describe('champs d’un acte', () => {
  it('se lisent dans la source, son dépôt et sa cote', () => {
    expect(readAct(source(...full), names)).toEqual({
      title: 'Mariage Témoin', repository: 'Archives de Testigny', callNumber: '3 E 12', register: '1801-1805', view: '43', link: 'https://exemple.fr/43', transcription: 'L’an dix\nle vingt',
    })
  })

  it('s’écrivent sans toucher au reste, et ne changent rien s’ils sont les mêmes', () => {
    const before = source(...full)
    const fields = readAct(before, names)
    const never = () => { throw new Error('Aucun dépôt à chercher') }
    expect(writeAct(before, fields, fields, never)).toBe(before)
    const lines = toLines([writeAct(before, fields, { ...fields, callNumber: '3 E 13', view: '' }, never)])
    expect(lines).toContain('1 AUTH Le greffier')
    expect(lines).toContain('2 CALN 3 E 13')
    expect(lines).toContain('3 MEDI BOOK')
    expect(lines.some((line) => line.includes('_VIEW'))).toBe(false)
  })

  it('gardent une cote sans dépôt, et retirent un dépôt vidé', () => {
    const only = writeAct(source(), blankAct(), { ...blankAct(), callNumber: '4 E 1' }, () => '@R9@')
    expect(toLines([only])).toEqual(['0 @S1@ SOUR', '1 REPO @VOID@', '2 CALN 4 E 1'])
    const fields = readAct(only, names)
    expect(fields).toMatchObject({ repository: '', callNumber: '4 E 1' })
    expect(toLines([writeAct(only, fields, { ...fields, repository: 'Mairie' }, () => '@R9@')])).toEqual(['0 @S1@ SOUR', '1 REPO @R9@', '2 CALN 4 E 1'])
    expect(toLines([writeAct(only, fields, blankAct(), () => '@R9@')])).toEqual(['0 @S1@ SOUR'])
  })

  it('n’acceptent qu’une adresse web comme lien', () => {
    expect(['https://exemple.fr/a?b=1', 'http://exemple.fr'].every(isWebAddress)).toBe(true)
    expect(['javascript:alert(1)', 'exemple.fr', 'https://', 'https://a b', ' https://exemple.fr'].some(isWebAddress)).toBe(false)
    expect(() => writeAct(source(), blankAct(), { ...blankAct(), link: 'javascript:alert(1)' }, () => '')).toThrow('lien')
    // Un lien du fichier importé, même mauvais, n'empêche pas de corriger le reste.
    const old = source('1 TITL A', '1 _LINK ftp://vieux')
    const fields = readAct(old, names)
    expect(readAct(writeAct(old, fields, { ...fields, title: 'B' }, () => ''), names)).toMatchObject({ title: 'B', link: 'ftp://vieux' })
  })

  it('refusent une demande mal formée', () => {
    expect(readActFields({ ...blankAct(), title: ' A b ' })).toMatchObject({ title: 'A b' })
    expect(readActFields({ ...blankAct(), view: 3 })).toBeUndefined()
    expect(readActFields({ title: 'A' })).toBeUndefined()
  })
})

it('propose un titre d’après la personne et la date', () => {
  expect(actTitle({ tag: 'MARR', type: '', date: '12/03/1802' }, ['Jean Témoin', 'Anne Modèle'])).toBe('Mariage de Jean Témoin et Anne Modèle, 12 mars 1802')
  expect(actTitle({ tag: 'BIRT', type: '', date: '' }, ['Anne Modèle'])).toBe('Naissance d’Anne Modèle')
  expect(actTitle({ tag: 'EVEN', type: 'Bail à ferme', date: '1810' }, [])).toBe('Bail à ferme, 1810')
})

describe('ce qu’un acte change à un fait connu', () => {
  const known = (date: string, tag = 'BIRT', at = 5, type = ''): KnownEvent => ({ at, input: { tag, type, date, place: '' } })
  const plan = (date: string, ...list: KnownEvent[]) => planEvent(list, { tag: 'BIRT', type: '', date })

  it('ajoute ce qui manque', () => {
    expect(plan('1802')).toEqual({ at: null, mode: 'cite' })
    expect(plan('1802', known('1802', 'DEAT'))).toEqual({ at: null, mode: 'cite' })
  })
  it('confirme la même date, écrite autrement ou non, et une date absente de l’acte', () => {
    expect(plan('12/03/1802', known('12 mars 1802'))).toEqual({ at: 5, mode: 'cite' })
    expect(plan('', known('1802'))).toEqual({ at: 5, mode: 'cite' })
  })
  it('précise une date vague ou absente, mais jamais l’inverse', () => {
    expect(plan('12 mars 1802', known('1802'))).toEqual({ at: 5, mode: 'correct' })
    expect(plan('12 mars 1802', known(''))).toEqual({ at: 5, mode: 'correct' })
    expect(plan('1802', known('12 mars 1802'))).toEqual({ at: 5, mode: 'cite' })
  })
  it('garde deux dates contradictoires côte à côte', () => {
    expect(plan('1803', known('1802'))).toEqual({ at: null, mode: 'cite' })
    expect(plan('1803', known('1802'), known('1803', 'BIRT', 8))).toEqual({ at: 8, mode: 'cite' })
  })
  it('ne confond pas deux recensements, ni deux événements nommés', () => {
    expect(planEvent([known('1836', 'CENS')], { tag: 'CENS', type: '', date: '' })).toEqual({ at: null, mode: 'cite' })
    expect(planEvent([known('1836', 'CENS')], { tag: 'CENS', type: '', date: '1836' })).toEqual({ at: 5, mode: 'cite' })
    expect(planEvent([known('1836', 'EVEN', 5, 'Bail')], { tag: 'EVEN', type: 'Vente', date: '1836' })).toEqual({ at: null, mode: 'cite' })
  })
})
