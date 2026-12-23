import { describe, expect, it } from 'vitest'
import { ancestorsOf } from '../tree/ancestors.ts'
import { gregorianToJdn } from '../dates/calendars.ts'
import { birthClash, deathClash, DEFAULT_LIMITS, findIssues, isImpossible, LIMIT_NAMES, readException, readLimits, sortIssues, splitIssues, type CheckRule, type Issue } from './checks.ts'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'

const TODAY = gregorianToJdn(2026, 12, 23)
type Someone = Partial<CompactPerson> & { id: number }

const treeOf = (list: Someone[], families: CompactFamily[] = []) =>
  indexTree({ importedAt: 1, people: list.map((one) => ({ given: `P${one.id}`, surname: 'Fictif', ...one })), families })
const issuesOf = (list: Someone[], families: CompactFamily[] = [], limits = {}) => findIssues(treeOf(list, families), TODAY, { ...DEFAULT_LIMITS, ...limits })
const rulesOf = (...args: Parameters<typeof issuesOf>) => issuesOf(...args).map(({ rule }) => rule)
/** Le seul point trouvé, en clair : chaque fait avec sa date et sa note. */
function only(rule: CheckRule, ...args: Parameters<typeof issuesOf>) {
  const issues = issuesOf(...args)
  expect(issues.map((one) => one.rule)).toEqual([rule])
  return issues[0]!.facts.map(({ label, personIds, date, note }) => [label, ...personIds.map((id) => `P${id}`), date, note].filter(Boolean).join(' | '))
}
const life = (id: number, birth?: string, death?: string, more: Partial<CompactPerson> = {}): Someone => ({ id, ...(birth && { birth: { date: birth } }), ...(death && { death: { date: death } }), ...more })
const F = { sex: 'F' }
const M = { sex: 'M' }
const union = (partners: number[], children: number[] = [], date?: string, more: Partial<CompactFamily> = {}): CompactFamily => ({ id: 90, partners, children, ...(date && { marriage: { date } }), ...more })

describe('naissance et décès', () => {
  it('signale un décès avant la naissance, sans répéter ce qui en découle', () => {
    expect(only('death-before-birth', [life(1, '3 MAR 1850', '3 MAR 1820', M), life(2), life(3, '1875')], [union([1, 2], [3], '1872')])).toEqual(['Sa naissance | 3 mars 1850', 'Son décès | 3 mars 1820 | 30 ans plus tôt'])
  })

  it('laisse le doute à une date approchée, à un baptême tardif et à « après »', () => {
    expect(rulesOf([life(1, 'ABT 1850', '1846')])).toEqual([])
    expect(rulesOf([life(1, 'ABT 1850', '1840')])).toEqual(['death-before-birth'])
    // Mort avant son baptême, dans le mois : possible.
    expect(rulesOf([{ id: 1, birth: { tag: 'CHR', date: '20 MAR 1850' }, death: { date: '10 MAR 1850' } }])).toEqual([])
    expect(rulesOf([life(1, 'AFT 1850', '1820')])).toEqual([])
    expect(rulesOf([life(1, '1850', 'AFT 1820')])).toEqual([])
    expect(rulesOf([life(1, '1850', 'BEF 1820')])).toEqual(['death-before-birth'])
  })

  it('ne réclame jamais un décès absent', () => {
    expect(rulesOf([life(1, '1650'), life(2, '1650', undefined, { deathSigns: [{ tag: 'MARR', date: '1700' }] })])).toEqual([])
  })

  it('signale une vie très longue, selon le seuil', () => {
    expect(only('long-life', [life(1, '3 MAR 1800', '4 MAR 1906')])).toEqual(['Sa naissance | 3 mars 1800', 'Son décès | 4 mars 1906 | à 106 ans'])
    expect(rulesOf([life(1, '3 MAR 1800', '2 MAR 1906')])).toEqual([])
    expect(rulesOf([life(1, '1800', '1897')], [], { life: 95 })).toEqual(['long-life'])
  })

  it('signale une date dans le futur', () => {
    expect(only('future', [life(1, '2062')])).toEqual(['Sa naissance | 2062'])
    expect(rulesOf([life(1, '1980')], [union([1], [], '3 MAR 2027')])).toEqual(['future'])
    expect(rulesOf([life(1, '2026')])).toEqual([])
  })
})

describe('faits d’une vie', () => {
  it('signale en une fois tout ce qui suit le décès', () => {
    const signs = [{ tag: 'CENS', date: '1836' }, { tag: 'BIRT', date: '4 MAY 1831', role: 'WITN', of: 4 }]
    const list = [life(1, '1790', '3 FEB 1830', { ...F, signs }), life(2), life(3, '3 FEB 1833'), life(4, '4 MAY 1831')]
    expect(only('after-death', list, [union([1, 2], [3], '1829')])).toEqual([
      'Son décès | 3 février 1830', 'Recensement | 1836 | au moins 5 ans après son décès', 'Témoin : naissance de | P4 | 4 mai 1831 | 15 mois après son décès', 'Naissance de son enfant | P3 | 3 février 1833 | 3 ans après son décès',
    ])
  })

  it('admet un enfant né après la mort de son père, pas de sa mère', () => {
    const list = (more: object) => [life(1, '1790', '3 FEB 1830', more), life(2, '3 OCT 1830')]
    expect(rulesOf(list(M), [union([1], [2])])).toEqual([])
    expect(rulesOf(list(F), [union([1], [2])])).toEqual(['after-death'])
  })

  it('signale en une fois tout ce qui précède la naissance', () => {
    expect(only('before-birth', [life(1, '1800', undefined, M), life(2), life(3, '1790')], [union([1, 2], [3], '1788')])).toEqual([
      'Sa naissance | 1800', 'Son mariage avec | P2 | 1788 | au moins 11 ans avant sa naissance', 'Naissance de son enfant | P3 | 1790 | au moins 9 ans avant sa naissance',
    ])
  })

  it('signale un acte qui le dit déjà décédé', () => {
    const deathSigns = [{ tag: 'MARR', date: '1820', role: 'FATH', of: 90 }]
    expect(only('dead-too-soon', [life(1, '1770', '3 MAR 1830', { deathSigns }), life(2)], [union([2], [], '1820')])).toEqual(['Son décès | 3 mars 1830', 'Déjà décédé : mariage de | P2 | 1820 | au moins 9 ans avant son décès'])
  })

  it('dit où corriger chaque date', () => {
    const signs = [{ tag: 'MARR', date: '1836', role: 'WITN', of: 91 }]
    const [issue] = issuesOf([life(1, '1790', '1830', { signs }), life(2), life(3)], [union([2, 1], [], '1832'), { id: 91, partners: [3], children: [], marriage: { date: '1836' } }])
    expect(issue!.facts.map(({ at }) => at)).toEqual([
      { recordId: 1, personId: 1, tag: 'DEAT', raw: '1830' }, { recordId: 90, personId: 1, tag: 'MARR', raw: '1832' }, { recordId: 91, personId: 3, tag: 'MARR', raw: '1836' },
    ])
  })
})

describe('âges et écarts', () => {
  it('signale un mariage ou un parent très jeune', () => {
    expect(only('young-spouse', [life(1, '3 MAR 1800'), life(2)], [union([1, 2], [], '2 MAR 1812')])).toEqual(['Sa naissance | 3 mars 1800', 'Son mariage avec | P2 | 2 mars 1812 | à 11 ans'])
    expect(only('young-parent', [life(1, '3 MAR 1800'), life(2, '1810')], [union([1], [2])])).toEqual(['Sa naissance | 3 mars 1800', 'Naissance de son enfant | P2 | 1810 | à 10 ans au plus'])
    expect(rulesOf([life(1, '3 MAR 1800'), life(2, '3 MAR 1814')], [union([1], [2])])).toEqual([])
  })

  it('signale une mère ou un père très âgé, chacun avec son seuil', () => {
    const list = (more: object) => [life(1, '3 MAR 1800', undefined, more), life(2, '4 MAR 1851')]
    expect(only('old-parent', list(F), [union([1], [2])])).toEqual(['Sa naissance | 3 mars 1800', 'Naissance de son enfant | P2 | 4 mars 1851 | à 51 ans'])
    expect(rulesOf(list(M), [union([1], [2])])).toEqual([])
    expect(rulesOf(list({}), [union([1], [2])])).toEqual([])
    expect(rulesOf(list(F), [union([1], [2])], { mother: 55 })).toEqual([])
  })

  it('ne compare pas un enfant adopté ou incertain à ses parents', () => {
    const list = [life(1, '1800'), life(2, '1805')]
    for (const type of ['ADOPTED', 'FOSTER', 'CHALLENGED']) expect(rulesOf(list, [union([1], [2], undefined, { pedigrees: { 2: type } })])).toEqual([])
  })

  it('signale des naissances trop rapprochées, sauf des jumeaux', () => {
    const children = (...dates: string[]) => [life(1, undefined, undefined, F), ...dates.map((date, rank) => life(rank + 2, date))]
    const all = (count: number) => [union([1], Array.from({ length: count }, (_, rank) => rank + 2))]
    expect(only('close-births', children('3 AUG 1830', '3 MAR 1830'), all(2))).toEqual(['Naissance de son enfant | P3 | 3 mars 1830', 'Naissance de son enfant | P2 | 3 août 1830 | 5 mois plus tard'])
    expect(only('close-births', children('3 MAR 1830', '3 AUG 1830', '3 JAN 1831'), all(3))).toHaveLength(3)
    for (const pair of [['3 MAR 1830', '4 MAR 1830'], ['3 MAR 1830', '3 JAN 1831'], ['1830', '1830'], ['1830', '3 AUG 1830']]) expect(rulesOf(children(...pair), all(2))).toEqual([])
  })

  it('compare aussi les enfants de deux unions d’une même mère', () => {
    expect(rulesOf([life(1, undefined, undefined, F), life(2, '3 MAR 1830'), life(3, '3 JUN 1830')], [union([1], [2]), { id: 91, partners: [1], children: [3] }])).toEqual(['close-births'])
    expect(rulesOf([life(1, undefined, undefined, M), life(2, '3 MAR 1830'), life(3, '3 JUN 1830')], [union([1], [2]), { id: 91, partners: [1], children: [3] }])).toEqual([])
  })

  it('signale un grand écart d’âge dans un couple, l’aîné d’abord', () => {
    const [issue] = issuesOf([life(1, '1850'), life(2, '1800')], [union([1, 2])])
    expect(issue).toMatchObject({ rule: 'couple-gap', personIds: [2, 1] })
    expect(issue!.facts[1]!.note).toBe('49 ans au moins d’écart')
    expect(rulesOf([life(1, '1840'), life(2, '1800')], [union([1, 2])])).toEqual([])
  })
})

describe('contradictions entre proches', () => {
  it('signale une naissance sans date que les proches rendent impossible', () => {
    // Sa mère est née en 1800, mais son enfant en 1815.
    const list = [life(1), life(2, '1800', undefined, F), life(3, '1815')]
    const families = [union([2], [1]), { id: 91, partners: [1], children: [3] }]
    expect(only('no-room', list, families)).toEqual(['Naissance de sa mère | P2 | 1800 | 12 ans au moins à la naissance d’un enfant', 'Naissance de son enfant | P3 | 1815 | 12 ans au moins à la naissance d’un enfant'])
    expect(issuesOf(list, families)[0]!.text).toBe('Sa naissance devrait avoir lieu à la fois après le premier fait et avant le second.')
  })

  it('signale un décès sans date, dit avant la naissance d’un enfant', () => {
    const deathSigns = [{ tag: 'MARR', date: '1820', role: 'MOTH', of: 91 }]
    expect(rulesOf([life(1, undefined, undefined, { ...F, deathSigns }), life(2, '1825')], [union([1], [2])])).toEqual(['no-room'])
  })

  it('signale un mariage sans date avec une personne morte enfant, une seule fois', () => {
    const [issue, ...others] = issuesOf([life(1, '1800', '1806'), life(2, '1801')], [union([1, 2])])
    expect([issue!.rule, issue!.personIds, others]).toEqual(['no-room', [1, 2], []])
  })

  it('n’ajoute rien quand une date déjà signalée l’explique', () => {
    expect(rulesOf([life(1, '1800', '1790'), life(2, '1801')], [union([1, 2])])).toEqual(['death-before-birth'])
  })

  it('ne tire rien d’une date « après »', () => {
    expect(rulesOf([life(1), life(2, 'AFT 1800', undefined, F), life(3, '1805')], [union([2], [1]), { id: 91, partners: [1], children: [3] }])).toEqual([])
  })
})

describe('dates du fichier', () => {
  it('oppose deux dates d’un même événement, si aucune ne contient l’autre', () => {
    expect(birthClash([{ tag: 'BIRT', date: '1800' }, { tag: 'BIRT', date: '3 MAR 1802' }])).toEqual({ rule: 'two-dates', dates: [{ tag: 'BIRT', date: '1800' }, { tag: 'BIRT', date: '3 MAR 1802' }] })
    for (const date of ['3 MAR 1800', 'ABT 1804', 'AFT 1810', 'hier']) expect(birthClash([{ tag: 'BIRT', date: '1800' }, { tag: 'BIRT', date }, { tag: 'BIRT' }])).toBeUndefined()
  })

  it('oppose un baptême ou une inhumation trop tôt, jamais trop tard', () => {
    expect(birthClash([{ tag: 'CHR', date: '1799' }, { tag: 'BIRT', date: '1800' }])?.rule).toBe('rite-order')
    expect(deathClash([{ tag: 'DEAT', date: '3 MAR 1850' }, { tag: 'BURI', date: '2 MAR 1850' }])?.rule).toBe('rite-order')
    expect(birthClash([{ tag: 'BIRT', date: '1800' }, { tag: 'CHR', date: '1812' }])).toBeUndefined()
  })

  it('les montre avec leur événement', () => {
    const clashes = { birth: birthClash([{ tag: 'BIRT', date: '1800' }, { tag: 'BIRT', date: '1802' }])! }
    expect(only('two-dates', [life(1, '1800', undefined, { clashes })])).toEqual(['Naissance | 1800', 'Naissance | 1802'])
    expect(rulesOf([life(1), life(2)], [union([1, 2], [], '1830', { clash: { rule: 'two-dates', dates: [{ tag: 'MARR', date: '1830' }, { tag: 'MARR', date: '1832' }] } })])).toEqual(['two-dates'])
  })
})

describe('boucles', () => {
  it('signale chaque boucle une fois', () => {
    const issues = issuesOf([life(1), life(2), life(3), life(4)], [union([2], [1, 4]), { id: 91, partners: [3], children: [2] }, { id: 92, partners: [1], children: [3] }])
    expect(issues).toMatchObject([{ rule: 'loop', personIds: [1], otherIds: [2, 3], text: 'P1 Fictif est enfant de P2 Fictif, enfant de P3 Fictif, enfant de P1 Fictif.' }])
    expect(issuesOf([life(1)], [union([1], [1])])[0]!.text).toBe('P1 Fictif est noté comme son propre parent.')
  })

  it('ne confond pas un implexe ou une adoption avec une boucle', () => {
    expect(rulesOf([life(1), life(2), life(3), life(4)], [union([2, 3], [1]), { id: 91, partners: [4], children: [2, 3] }])).toEqual([])
    expect(rulesOf([life(1), life(2)], [union([2], [1]), { id: 91, partners: [1], children: [2], pedigrees: { 2: 'ADOPTED' } }])).toEqual([])
  })
})

describe('exceptions', () => {
  const issues = (death: string, given = 'Jean') => issuesOf([life(1, '1850', death, { given })])

  it('retient un point jugé normal, jusqu’à ce qu’une de ses dates change', () => {
    const [{ rule, personIds, print }] = issues('1820') as [Issue]
    const exception = readException(JSON.parse(JSON.stringify({ rule, personIds, print })))!
    expect(splitIssues(issues('1820', 'Paul'), [exception])).toMatchObject({ open: [], normal: [{ rule }] })
    expect(splitIssues(issues('1821'), [exception])).toMatchObject({ open: [{ rule }], normal: [] })
  })

  it('refuse un point mal formé', () => {
    const good = { rule: 'loop', personIds: [1], print: '0123456789abcdef' }
    expect(readException(good)).toEqual(good)
    for (const more of [{ rule: 'autre' }, { personIds: [] }, { personIds: [1, 2, 3] }, { personIds: ['1'] }, { personIds: [-1] }, { print: 'x' }, { print: undefined }]) expect(readException({ ...good, ...more })).toBeUndefined()
  })

  it('refuse un seuil absent ou hors bornes', () => {
    expect(readLimits(DEFAULT_LIMITS)).toEqual(DEFAULT_LIMITS)
    for (const name of LIMIT_NAMES) for (const value of [undefined, 0, 500, 20.5, '20']) expect(readLimits({ ...DEFAULT_LIMITS, [name]: value })).toBeUndefined()
    expect(readLimits(null)).toBeUndefined()
  })
})

it('met l’impossible d’abord, puis les ancêtres directs du plus proche au plus lointain', () => {
  const list = [life(1, '1900'), life(2, '1800', '1950'), life(3, '1700', '1690'), life(4, '1700', '1690'), life(5, '1700', '1850')]
  const tree = treeOf(list, [union([2], [1]), { id: 91, partners: [4], children: [2], pedigrees: {} }])
  const sorted = sortIssues(findIssues(tree, TODAY), ancestorsOf(tree, 1))
  expect(sorted.map(({ rule, personIds }) => `${rule} ${personIds}`)).toEqual(['death-before-birth 4', 'death-before-birth 3', 'old-parent 2', 'long-life 2', 'long-life 5'])
  expect(sorted.map(({ rule }) => isImpossible(rule))).toEqual([true, true, false, false, false])
})
