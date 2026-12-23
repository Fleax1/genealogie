import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson } from './compact.ts'
import { assess } from '../research/missing.ts'
import { clueText, searchPeriods, type PeriodField } from './periods.ts'

const TODAY = gregorianToJdn(2026, 12, 22)
type Someone = Partial<CompactPerson> & { id: number }

function periodOf(field: PeriodField, list: Someone[], families: CompactFamily[] = [], marks = {}, id = 1) {
  const tree = indexTree({ importedAt: 1, people: list.map((one) => ({ given: `P${one.id}`, surname: 'Fictif', ...one })), families, marks })
  const period = searchPeriods(tree, TODAY)(id, assess(tree, TODAY)(id))[field]
  return period && { text: period.text, from: period.from && clueText(tree, period.from), to: period.to && clueText(tree, period.to) }
}
const textOf = (...args: Parameters<typeof periodOf>) => periodOf(...args)?.text
const born = (id: number, date: string, more: Partial<CompactPerson> = {}): Someone => ({ id, birth: { date }, ...more })
const parents = (partners: number[], children: number[], more: Partial<CompactFamily> = {}): CompactFamily => ({ id: 90, partners, children, ...more })

describe('décès', () => {
  const father = { id: 1, sex: 'M' }
  const mother = { id: 1, sex: 'F' }

  it('se place entre le dernier acte où la personne vit et le premier qui la dit morte', () => {
    // Témoin au mariage de sa fille en 1812, dit décédé à celui de son fils en 1820.
    const signs = [{ tag: 'MARR', date: '3 FEB 1812', role: 'WITN', of: 91 }]
    const families = [parents([1], [2, 3]), { id: 91, partners: [2, 4], children: [], marriage: { date: '3 FEB 1812' } }]
    expect(periodOf('death', [{ ...father, signs, death: { date: 'BEF 5 MAY 1820' } }, { id: 2 }, { id: 3 }, { id: 4 }], families)).toEqual({
      text: 'entre 1812 et 1820', from: 'Témoin : mariage de P2 Fictif et P4 Fictif, 3 février 1812', to: 'Date du fichier, avant le 5 mai 1820',
    })
  })

  it('s’arrête au premier acte qui dit la personne décédée', () => {
    // Père « en vie » au mariage de l'un, « décédé » à celui de l'autre.
    const families = [parents([1], [2, 3]), { id: 91, partners: [2, 4], children: [], marriage: { date: '3 FEB 1812' } }]
    const signs = [{ tag: 'MARR', date: '3 FEB 1812', role: 'FATH', of: 91 }]
    const deathSigns = [{ tag: 'BURI', date: '1830', role: 'FATH', of: 3 }, { tag: 'DEAT', date: '5 MAY 1820', role: 'FATH', of: 3 }]
    expect(periodOf('death', [{ ...father, signs, deathSigns }, { id: 2 }, { id: 3 }, { id: 4 }], families)).toEqual({
      text: 'entre 1812 et 1820', from: 'Père : mariage de P2 Fictif et P4 Fictif, 3 février 1812', to: 'Déjà décédé : décès de P3 Fictif, 5 mai 1820',
    })
  })

  it('suit la naissance d’un enfant : la mère était en vie, le père a pu mourir avant', () => {
    const list = (one: Someone) => [{ ...one, death: { date: 'BEF 1820' } }, born(2, '3 FEB 1812', { sex: 'F' })]
    expect(periodOf('death', list(mother), [parents([1], [2])])).toMatchObject({ text: 'entre 1812 et 1820', from: 'Naissance de sa fille P2 Fictif, 3 février 1812' })
    expect(textOf('death', list(father), [parents([1], [2])])).toBe('entre 1811 et 1820')
  })

  it('tient compte du délai d’un baptême', () => {
    const child = { id: 2, birth: { tag: 'CHR', date: '3 JAN 1812' } }
    expect(periodOf('death', [{ ...mother, death: { date: 'BEF 1820' } }, child], [parents([1], [2])])).toMatchObject({ text: 'entre 1811 et 1820', from: 'Baptême de son enfant P2 Fictif, 3 janvier 1812' })
  })

  it('suit son mariage, un recensement ou une résidence', () => {
    const wed = parents([1, 2], [], { marriage: { date: '1810' } })
    expect(periodOf('death', [born(1, '1780'), { id: 2 }], [wed])).toMatchObject({ text: 'entre 1810 et 1880', from: 'Son mariage avec P2 Fictif, 1810', to: 'Sa naissance, 1780 (100 ans au plus)' })
    expect(textOf('death', [born(1, '1780', { signs: [{ tag: 'CENS', date: '1836' }, { tag: 'RESI', date: '1831' }] }), { id: 2 }], [wed])).toBe('entre 1836 et 1880')
  })

  it('sans date de naissance, ne donne que la borne connue', () => {
    expect(textOf('death', [{ ...mother }, born(2, '1812')], [parents([1], [2])])).toBe('en 1812 ou après')
  })

  it('n’annonce rien si seule la naissance est connue, ou si la date est complète', () => {
    expect(periodOf('death', [born(1, '1780')])).toBeUndefined()
    expect(periodOf('death', [born(1, '1780', { death: { date: '3 MAR 1850' } }), born(2, '1812')], [parents([1], [2])])).toBeUndefined()
  })

  it('n’annonce rien si le fichier en dit déjà autant', () => {
    expect(periodOf('death', [{ ...mother, death: { date: '1850' } }, born(2, '1812')], [parents([1], [2])])).toBeUndefined()
    expect(periodOf('death', [{ ...mother, death: { date: 'BET 1830 AND 1835' } }, born(2, '1812')], [parents([1], [2])])).toBeUndefined()
  })

  it('n’annonce rien pour une personne présumée vivante, masquée, ou dont l’information est ignorée', () => {
    const family = [parents([1], [2])]
    expect(periodOf('death', [born(1, '1960'), born(2, '1990')], family)).toBeUndefined()
    expect(periodOf('death', [{ id: 1, isHidden: true }, born(2, '1812')], family)).toBeUndefined()
    expect(periodOf('death', [mother, born(2, '1812')], family, { 1: ['death'] })).toBeUndefined()
  })

  it('n’annonce rien si les faits se contredisent', () => {
    expect(periodOf('death', [{ ...mother, death: { date: 'BEF 1800' } }, born(2, '1812')], [parents([1], [2])])).toBeUndefined()
  })

  it('ne tire rien d’une adoption ni d’une filiation incertaine', () => {
    expect(periodOf('death', [mother, born(2, '1812')], [parents([1], [2], { pedigrees: { 2: 'ADOPTED' } })])).toBeUndefined()
    expect(periodOf('death', [mother, born(2, '1812'), { id: 3 }], [parents([1], [2]), { id: 91, partners: [3], children: [2] }])).toBeUndefined()
  })

  it('ne dépasse pas aujourd’hui', () => {
    expect(textOf('death', [born(1, '1950', { death: {} }), born(2, '1980')], [parents([1], [2])])).toBe('en 1979 ou après')
  })

  describe('remariage du conjoint', () => {
    const death = (first: string, second: string) => periodOf('death', [mother, { id: 2 }, { id: 3 }],
      [parents([1, 2], [], { marriage: { date: first } }), { id: 91, partners: [2, 3], children: [], marriage: { date: second } }])
    it('prouve le décès quand le divorce n’existait pas', () => {
      expect(death('1750', '1760')).toMatchObject({ text: 'entre 1750 et 1760', to: 'Remariage de P2 Fictif, 1760 (le divorce n’existait pas)' })
      expect(death('1820', '1830')?.text).toBe('entre 1820 et 1830')
    })
    it.each([['1795', '1800'], ['1810', '1830'], ['1880', '1890'], ['1791', '1820']])('ne prouve rien entre %s et %s', (first, second) =>
      expect(death(first, second)?.text).toBe(`en ${first} ou après`))
    it('ne prouve rien pour un mariage antérieur', () => expect(death('1760', '1750')?.text).toBe('en 1760 ou après'))
  })
})

describe('naissance', () => {
  it('se déduit d’un mariage, puis des enfants', () => {
    const wed = parents([1, 2], [3], { marriage: { date: '1800' } })
    expect(periodOf('birth', [{ id: 1, sex: 'F' }, { id: 2 }, born(3, '1815')], [wed])).toEqual({
      text: 'entre 1765 et 1788', from: 'Naissance de son enfant P3 Fictif, 1815 (rarement plus de 50 ans à la naissance d’un enfant)',
      to: 'Son mariage avec P2 Fictif, 1800 (12 ans au moins au mariage)',
    })
  })

  it('se déduit des parents', () => {
    const list = [{ id: 1 }, born(2, '1770', { sex: 'M', death: { date: '3 FEB 1805' } }), born(3, '1775', { sex: 'F', death: { date: '1801' } })]
    expect(textOf('birth', list, [parents([2, 3], [1])])).toBe('entre 1787 et 1801')
    expect(periodOf('birth', list, [parents([2, 3], [1], { marriage: { date: '1795' } })])).toMatchObject({ text: 'entre 1795 et 1801', from: 'Mariage de ses parents P2 Fictif et P3 Fictif, 1795 (les enfants naissent le plus souvent après)' })
  })

  it('peut suivre de peu le décès du père', () => {
    expect(textOf('birth', [{ id: 1 }, { id: 2, sex: 'M', death: { date: '1 DEC 1805' } }], [parents([2], [1])])).toBe('en 1806 ou avant')
  })

  it('resserre une date approchée', () => {
    expect(periodOf('birth', [born(1, 'ABT 1780', { sex: 'F' }), born(2, '1795')], [parents([1], [2])])).toMatchObject({ text: 'entre 1775 et 1783', from: 'Date du fichier, vers 1780' })
  })

  it('oublie une habitude que les faits contredisent', () => {
    // Né avant le mariage de ses parents.
    const list = [born(1, 'BEF 1790'), born(2, '1770', { sex: 'F' })]
    expect(textOf('birth', list, [parents([2], [1], { marriage: { date: '1795' } })])).toBe('entre 1782 et 1790')
  })

  it('n’annonce rien si seul le décès est connu', () => expect(periodOf('birth', [{ id: 1, death: { date: '1850' } }])).toBeUndefined())
  it('survit à une personne parent d’elle-même', () => expect(periodOf('birth', [{ id: 1 }], [parents([1], [1])])).toBeUndefined())
})

describe('mariage', () => {
  it('se place entre l’âge minimal des époux et leur premier enfant', () => {
    const list = [born(1, '1770', { sex: 'M' }), born(2, '1780', { sex: 'F' }), born(3, '1804'), born(4, '1802')]
    expect(periodOf('marriage', list, [parents([1, 2], [3, 4])])).toEqual({
      text: 'entre 1792 et 1802', from: 'Naissance de P2 Fictif, 1780 (12 ans au moins au mariage)',
      to: 'Naissance de leur enfant P4 Fictif, 1802 (le mariage précède le plus souvent les enfants)',
    })
  })

  it('précède le décès de chacun', () => {
    expect(periodOf('marriage', [{ id: 1, death: { date: '1820' } }, { id: 2 }], [parents([1, 2], [])])).toEqual({ text: 'en 1820 ou avant', to: 'Son décès, 1820' })
    expect(periodOf('marriage', [{ id: 1 }, { id: 2, death: { date: '1820' } }], [parents([1, 2], [])])).toMatchObject({ to: 'Décès de P2 Fictif, 1820' })
  })

  it('porte sur l’union la moins complète', () => {
    const list = [{ id: 1 }, { id: 2 }, { id: 3, death: { date: '1840' } }]
    expect(textOf('marriage', list, [parents([1, 2], [], { marriage: { date: '3 MAR 1810' } }), { id: 91, partners: [1, 3], children: [] }])).toBe('en 1840 ou avant')
  })

  it('n’annonce rien sans union connue', () => expect(periodOf('marriage', [born(1, '1780')])).toBeUndefined())
})
