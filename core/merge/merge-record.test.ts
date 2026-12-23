import { describe, expect, it } from 'vitest'
import { recordLines, parse, toLines } from '../../tests/support/gedcom.ts'
import { mergeRecord, type Side } from './merge-record.ts'

const read = (lines: string[]) => (lines.length === 0 ? null : parse('7.0', '0 @I1@ INDI', ...lines).records[1]!)
/** Fusionne trois versions d'une même personne et rend ses lignes, sans la première. */
function merge(base: string[] | null, mine: string[], file: string[], choices: Side[] = [], takesChanges = true) {
  const versions = [base, mine, file].map((lines) => (lines === null ? null : parse('7.0', '0 @I1@ INDI', ...lines).records[1]!))
  const { structure, conflicts } = mergeRecord(versions[0]!, versions[1]!, versions[2]!, { takesChanges, pick: (rank) => choices[rank] ?? 'mine' })
  return { lines: toLines([structure]).slice(1), conflicts: conflicts.map(({ mine: own, file: other }) => [own, other].map((one) => (one ? toLines([one]).join(' | ') : null))) }
}
const birth = (date: string, ...more: string[]) => ['1 BIRT', `2 DATE ${date}`, ...more]
const NAME = '1 NAME Jean /Témoin/'

describe('un seul côté a changé', () => {
  it('garde une saisie de l’appli quand le fichier n’a pas bougé, et l’inverse', () => {
    const [old, next] = [[NAME, ...birth('1802')], [NAME, ...birth('12 MAR 1802'), '1 OCCU fileur']]
    expect(merge(old, next, old)).toEqual({ lines: next, conflicts: [] })
    expect(merge(old, old, next)).toEqual({ lines: next, conflicts: [] })
    expect(merge(old, old, next, [], false)).toEqual({ lines: old, conflicts: [] })
  })
  it('un retrait compte comme un changement', () => {
    const [old, next] = [[NAME, '1 OCCU fileur', '1 NOTE Vu'], [NAME, '1 NOTE Vu']]
    expect(merge(old, next, old).lines).toEqual(next)
    expect(merge(old, old, next).lines).toEqual(next)
  })
})

describe('les deux côtés ont changé des choses différentes', () => {
  it('réunit deux informations sans rapport', () => {
    expect(merge([NAME, ...birth('1802')], [NAME, ...birth('1802'), '1 OCCU fileur'], [NAME, ...birth('3 MAR 1802'), '1 DEAT', '2 DATE 1850']))
      .toEqual({ lines: [NAME, ...birth('3 MAR 1802'), '1 DEAT', '2 DATE 1850', '1 OCCU fileur'], conflicts: [] })
  })
  it('réunit deux parties d’un même événement', () => {
    expect(merge(birth('1802'), birth('1802', '2 SOUR @S1@', '3 QUAY 3'), birth('12 MAR 1802', '2 PLAC Testigny')))
      .toEqual({ lines: birth('12 MAR 1802', '2 PLAC Testigny', '2 SOUR @S1@', '3 QUAY 3'), conflicts: [] })
  })
  it('garde deux métiers ajoutés chacun de leur côté, et réunit le même', () => {
    expect(merge([NAME], [NAME, '1 OCCU fileur'], [NAME, '1 OCCU maire']).lines.sort()).toEqual([NAME, '1 OCCU fileur', '1 OCCU maire'].sort())
    expect(merge([NAME], [NAME, '1 OCCU Fileur'], [NAME, '1 OCCU fileur', '2 DATE 1830']).lines.filter((line) => line.startsWith('1 OCCU'))).toHaveLength(1)
    expect(merge([NAME], [NAME, '1 OCCU fileur', '2 DATE 1820'], [NAME, '1 OCCU fileur', '2 DATE 1830']).lines).toHaveLength(5)
  })
  it('ne confond pas deux sources ni deux notes', () => {
    expect(merge(['1 SOUR @S1@'], ['1 SOUR @S1@', '1 SOUR @S2@'], ['1 SOUR @S3@']).lines.sort()).toEqual(['1 SOUR @S2@', '1 SOUR @S3@'])
    expect(merge(['1 NOTE a'], ['1 NOTE a', '1 NOTE b'], ['1 NOTE c', '1 NOTE a']).lines.sort()).toEqual(['1 NOTE a', '1 NOTE b', '1 NOTE c'])
  })
  it('garde un tag inconnu des deux côtés', () => {
    expect(merge(['1 _PERSO a'], ['1 _PERSO a', '1 _AUTRE x'], ['1 _PERSO a', '1 _AUTRE y']).lines.sort()).toEqual(['1 _AUTRE x', '1 _AUTRE y', '1 _PERSO a'])
  })
})

describe('conflits', () => {
  it('deux dates différentes : rien n’est tranché tout seul', () => {
    const versions: [string[], string[], string[]] = [birth('1802'), birth('12 MAR 1802'), birth('13 MAR 1802', '2 PLAC Testigny')]
    expect(merge(...versions)).toEqual({ lines: birth('12 MAR 1802', '2 PLAC Testigny'), conflicts: [['0 BIRT | 1 DATE 12 MAR 1802', '0 BIRT | 1 DATE 13 MAR 1802 | 1 PLAC Testigny']] })
    expect(merge(...versions, ['file']).lines).toEqual(birth('13 MAR 1802', '2 PLAC Testigny'))
    // Refuser les autres changements du fichier laisse la ligne de l'arbre entière.
    expect(merge(...versions, ['mine'], false).lines).toEqual(birth('12 MAR 1802'))
  })
  it('prendre le fichier ne perd pas la source ajoutée dans l’appli', () => {
    expect(merge(birth('1802'), birth('1803', '2 SOUR @S1@'), birth('1804'), ['file']).lines).toEqual(birth('1804', '2 SOUR @S1@'))
  })
  it('retiré d’un côté, corrigé de l’autre', () => {
    expect(merge([NAME, ...birth('1802')], [NAME], [NAME, ...birth('1803')])).toEqual({ lines: [NAME], conflicts: [[null, '0 BIRT | 1 DATE 1803']] })
    expect(merge([NAME, ...birth('1802')], [NAME], [NAME, ...birth('1803')], ['file']).lines).toEqual([NAME, ...birth('1803')])
    expect(merge([NAME, ...birth('1802')], [NAME, ...birth('1803')], [NAME]).lines).toEqual([NAME, ...birth('1803')])
  })
  it('une naissance saisie des deux côtés est la même', () => {
    expect(merge([NAME], [NAME, ...birth('1802')], [NAME, ...birth('1802', '2 PLAC Testigny')])).toEqual({ lines: [NAME, ...birth('1802', '2 PLAC Testigny')], conflicts: [] })
    expect(merge([NAME], [NAME, ...birth('1802')], [NAME, ...birth('1803')]).conflicts).toHaveLength(1)
    expect(merge(null, [NAME, '1 SEX M'], [NAME, '1 SEX F']).conflicts).toEqual([['0 SEX M', '0 SEX F']])
  })
  it('un nom et ses parties se choisissent ensemble', () => {
    const name = (given: string, surname: string) => [`1 NAME ${given} /${surname}/`, `2 GIVN ${given}`, `2 SURN ${surname}`]
    const versions: [string[], string[], string[]] = [name('Jean', 'Temoin'), name('Jean', 'Témoin'), [...name('Jehan', 'Temoin'), '2 NICK Jeannot']]
    expect(merge(...versions).lines).toEqual([...name('Jean', 'Témoin'), '2 NICK Jeannot'])
    expect(merge(...versions, ['file']).lines).toEqual([...name('Jehan', 'Temoin'), '2 NICK Jeannot'])
  })
  it('un lieu corrigé ne reçoit pas les coordonnées de l’autre version', () => {
    const { lines, conflicts } = merge(birth('1802', '2 PLAC Testigni'), birth('1802', '2 PLAC Testigny'), birth('1802', '2 PLAC Testigni', '3 MAP', '4 LATI N1', '4 LONG E1'))
    expect(lines).toEqual(birth('1802', '2 PLAC Testigny'))
    expect(conflicts).toHaveLength(1)
  })
  it('compte plusieurs conflits, chacun avec son choix', () => {
    const [base, mine, file] = [[NAME, ...birth('1'), '1 DEAT', '2 DATE 50'], [NAME, ...birth('2'), '1 DEAT', '2 DATE 51'], [NAME, ...birth('3'), '1 DEAT', '2 DATE 52']]
    expect(merge(base!, mine!, file!, ['mine', 'file']).lines).toEqual([NAME, ...birth('2'), '1 DEAT', '2 DATE 52'])
  })
})

describe('ordre', () => {
  const [a, b, c] = [birth('1802'), birth('1803'), birth('1804')]
  it('une version préférée dans l’appli le reste', () => {
    expect(merge([...a, ...b], [...b, ...a], [...a, ...b, '1 SEX M']).lines).toEqual([...b, ...a, '1 SEX M'])
    expect(merge(a, [...b, ...a], [...a, '1 SEX M']).lines).toEqual([...b, ...a, '1 SEX M'])
  })
  it('l’ordre du fichier est repris s’il est seul à changer', () => {
    expect(merge([...a, ...b], [...a, ...b, '1 SEX M'], [...b, ...a]).lines).toEqual([...b, ...a, '1 SEX M'])
  })
  it('garde trois versions qui se contredisent', () => {
    expect(merge(a, [...a, ...b], [...a, ...c]).lines).toHaveLength(6)
  })
})

it('des essais au hasard ne perdent ni n’inventent aucune ligne', () => {
  let seed = 7
  const random = (size: number) => (seed = (seed * 16807) % 2147483647) % size
  const pool = [NAME, '1 SEX M', '1 OCCU fileur', '1 OCCU maire', '1 NOTE a', '1 NOTE b', '1 SOUR @S1@', '1 SOUR @S2@', '1 _X 1', '1 RESI Testigny']
  for (let turn = 0; turn < 500; turn++) {
    const [base, mine, file] = [0, 1, 2].map(() => pool.filter(() => random(3) > 0))
    const { lines } = merge(base!, mine!, file!)
    for (const line of lines) expect([...mine!, ...file!]).toContain(line)
    expect(new Set(lines).size).toBe(lines.length)
    // Présent des deux côtés : gardé.
    for (const line of mine!.filter((one) => file!.includes(one))) expect(lines).toContain(line)
    // Un résultat fusionné de nouveau avec le même fichier ne bouge plus.
    expect(merge(file!, lines, file!).lines).toEqual(lines)
  }
  expect(read([])).toBeNull()
  expect(recordLines('7.0', ...['0 @I1@ INDI', NAME])).toHaveLength(2)
})
