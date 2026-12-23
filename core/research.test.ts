import { describe, expect, it } from 'vitest'
import { ancestorsOf, type AncestorFilter } from './ancestors.ts'
import { gregorianToJdn } from './calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson, type Marks } from './compact.ts'
import { assess } from './missing.ts'
import { searchPeriods } from './periods.ts'
import { frontTest, researchFront } from './research.ts'

const TODAY = gregorianToJdn(2026, 12, 23)
const PLACES = ['Villefictive', 'Testigny', 'Bourg-Modèle']
type Someone = Partial<CompactPerson> & { id: number }
interface Options { marks?: Marks; filter?: AncestorFilter; rootId?: number }

function frontOf(list: Someone[], families: CompactFamily[] = [], { marks = {}, filter, rootId = 1 }: Options = {}) {
  const tree = indexTree({ importedAt: 1, people: list.map((one) => ({ given: `P${one.id}`, surname: 'Fictif', ...one })), families, places: PLACES, marks })
  const statusesOf = assess(tree, TODAY)
  const periods = searchPeriods(tree, TODAY)
  return researchFront({ tree, ancestors: ancestorsOf(tree, rootId), statusesOf, periodsOf: (id) => periods(id, statusesOf(id)), today: TODAY }, filter)
}
const family = (id: number, partners: number[], children: number[], more: Partial<CompactFamily> = {}): CompactFamily => ({ id, partners, children, ...more })
const ids = (front: ReturnType<typeof frontOf>) => front.rows.map(({ id }) => id)

/** 1 est l'enfant de 2 (père) et 3 (mère). */
const couple = (father: Partial<CompactPerson>, mother: Partial<CompactPerson> = {}, union: Partial<CompactFamily> = {}, options?: Options) =>
  frontOf([{ id: 1, birth: { date: '4 MAY 1804', place: 0 } }, { id: 2, sex: 'M', ...father }, { id: 3, sex: 'F', ...mother }], [family(90, [2, 3], [1], union)], options)
const fatherOf = (...args: Parameters<typeof couple>) => couple(...args).rows.find(({ id }) => id === 2)!
const labels = (...args: Parameters<typeof couple>) => fatherOf(...args).acts.map(({ label }) => label)

describe('ancêtres dont un parent manque', () => {
  it('sont rangés par numéro Sosa, sans les autres personnes de l’arbre', () => {
    // 5 est le frère de 1, sans autre lien. 4 est la mère de 3, donc le numéro 7.
    const front = frontOf([1, 2, 3, 4, 5].map((id) => ({ id, sex: id > 2 ? 'F' : 'M' })), [family(90, [2, 3], [1, 5]), family(91, [4], [3])])
    expect(front.rows.map(({ id, sosa, wanted }) => ({ id, sosa, wanted }))).toEqual([
      { id: 2, sosa: [2n], wanted: ['father', 'mother'] }, { id: 3, sosa: [3n], wanted: ['father'] }, { id: 4, sosa: [7n], wanted: ['father', 'mother'] },
    ])
  })

  it('suivent les réglages du filtre « Ancêtres directs »', () => {
    expect(ids(couple({}, {}, {}, { filter: { side: 'maternal' } }))).toEqual([3])
    expect(ids(couple({}, {}, {}, { filter: { to: 1 } }))).toEqual([])
  })

  it('comptent une seule fois en cas d’implexe', () => {
    const front = frontOf([1, 2, 3, 4].map((id) => ({ id, sex: id === 3 ? 'F' : 'M' })), [family(90, [2, 3], [1]), family(91, [4], [2, 3])])
    expect(front.rows.find(({ id }) => id === 4)?.sosa).toEqual([4n, 6n])
  })

  it('restent si le parent n’a pas de nom, et ce parent n’est pas listé à sa place', () => {
    const front = couple({ given: '', surname: '' })
    expect(ids(front)).toEqual([1, 3])
    expect(front.rows[0]!.wanted).toEqual(['father'])
  })

  it('restent s’ils n’ont que des parents adoptifs', () => {
    const front = frontOf([{ id: 1 }, { id: 2 }], [family(90, [2], [1], { pedigrees: { 1: 'ADOPTED' } })])
    expect(front.rows).toMatchObject([{ id: 1, wanted: ['father', 'mother'] }])
  })

  it('disparaissent quand le parent est ignoré, et restent dans la liste des écartés', () => {
    expect(couple({}, {}, {}, { marks: { 2: ['father'] } }).rows[0]).toMatchObject({ id: 2, wanted: ['mother'] })
    const front = couple({}, {}, {}, { marks: { 2: ['father', 'mother'] } })
    expect(ids(front)).toEqual([3])
    expect(front.dropped).toEqual([{ id: 2, sosa: [2n], fields: ['father', 'mother'] }])
  })

  it('ne comptent pas un parent connu dont le doute est ignoré', () => {
    const doubt = { pedigrees: { 1: 'CHALLENGED' } }
    const front = frontOf([{ id: 1 }, { id: 2, sex: 'M' }], [family(90, [2], [1], doubt)], { marks: { 1: ['father', 'mother'] } })
    expect(front.dropped).toMatchObject([{ id: 1, fields: ['mother'] }])
  })

  it('ne disent rien d’une personne masquée, qui n’est pas non plus un parent manquant', () => {
    const front = frontOf([{ id: 1 }, { id: 2, isHidden: true }, { id: 3 }], [family(90, [2, 3], [1])])
    expect(ids(front)).toEqual([3])
  })
})

describe('prochain acte', () => {
  const [exact, about, wed] = [{ date: '3 FEB 1770', place: 0 }, { date: 'ABT 1770', place: 0 }, { date: '7 JAN 1800', place: 1 }]

  it('est la naissance si elle est datée au jour près', () => {
    expect(fatherOf({ birth: exact }, {}, { marriage: wed }).acts[0]).toMatchObject({ field: 'birth', label: 'Acte de baptême', tag: 'CHR', when: '3 février 1770', where: 'Villefictive' })
  })

  it('est le mariage si lui seul est daté au jour près', () => {
    expect(fatherOf({ birth: about }, {}, { marriage: wed }).acts[0]).toMatchObject({ field: 'marriage', label: 'Acte de mariage', partnerId: 3, when: '7 janvier 1800', where: 'Testigny' })
  })

  it('préfère une commune connue à une date seule', () => {
    expect(labels({ birth: { date: '3 FEB 1770' }, death: { date: '1840', place: 1 } })[0]).toBe('Acte de décès')
  })

  it('passe à l’acte suivant quand le premier est déjà cité', () => {
    expect(labels({ birth: { ...exact, hasProof: true } }, {}, { marriage: wed })).toEqual(['Acte de mariage', 'Acte de décès'])
  })

  it('reste à trouver si la source ne donne qu’une date approchée', () => {
    expect(labels({ birth: { ...about, hasProof: true } })).toContain('Acte de baptême')
  })

  it('n’est plus rien quand tout est déjà cité', () => {
    const read = { hasProof: true as const }
    const row = fatherOf({ birth: { ...exact, ...read }, death: { date: '5 MAY 1840', ...read } }, {}, { marriage: { ...wed, ...read } })
    expect(row).toMatchObject({ acts: [], stuck: 'read' })
  })

  it('ne propose pas ce qui est ignoré', () => {
    expect(labels({ birth: about }, {}, { marriage: { date: '1800' } }, { marks: { 2: ['birth', 'marriage'] } })).toEqual(['Acte de décès'])
    expect(fatherOf({ birth: about, death: { date: '1840' } }, {}, {}, { marks: { 2: ['record'] } })).toMatchObject({ acts: [], stuck: 'ignored' })
  })

  it('ne propose ni le mariage d’un couple non marié, ni le décès d’une personne présumée vivante', () => {
    expect(labels({ birth: { date: '3 FEB 1970', place: 0 } }, {}, { isUnmarried: true })).toEqual(['Acte de naissance'])
  })

  it('donne chaque mariage encore sans acte', () => {
    const front = frontOf([{ id: 1 }, { id: 2, sex: 'M' }, { id: 3, sex: 'F' }, { id: 4, sex: 'F' }],
      [family(90, [2, 3], [1]), family(91, [2, 4], [], { marriage: { date: '9 JUN 1820', place: 0 } })])
    expect(front.rows[0]!.acts.filter(({ field }) => field === 'marriage').map(({ partnerId }) => partnerId)).toEqual([4, 3])
  })

  it('porte le nom qu’il a dans les registres de l’époque', () => {
    expect(labels({ birth: { date: '1770' }, death: { date: '1790' } })).toEqual(expect.arrayContaining(['Acte de baptême', 'Acte de sépulture']))
    expect(labels({ birth: { date: '1793' }, death: { date: '1840' } })).toEqual(expect.arrayContaining(['Acte de naissance', 'Acte de décès']))
    expect(labels({ birth: { tag: 'CHR', date: '1850' } })).toContain('Acte de baptême')
    expect(labels({ birth: { date: '1792' } })).toContain('Acte de baptême ou de naissance')
    expect(frontOf([{ id: 1, death: { date: 'BEF 1840' } }]).rows[0]!.acts.map(({ label }) => label)).toContain('Acte de sépulture ou de décès')
  })

  it('signale une naissance ou un mariage de moins de 75 ans, pas un décès', () => {
    const { acts } = fatherOf({ birth: { date: '1940', place: 0 }, death: { date: '2001' } }, {}, { marriage: { date: '1965' } })
    expect(Object.fromEntries(acts.map(({ field, isRecent }) => [field, isRecent]))).toEqual({ birth: undefined, marriage: true, death: undefined })
    expect(fatherOf({ birth: { date: '1960', place: 0 } }).acts.find(({ field }) => field === 'birth')?.isRecent).toBe(true)
  })
})

describe('où et quand chercher', () => {
  it('donne la période probable quand la date manque', () => {
    const act = fatherOf({}, { birth: { date: '1780' } }).acts.find(({ field }) => field === 'marriage')
    expect(act).toMatchObject({ when: 'entre 1792 et 1804', period: { from: {}, to: {} } })
  })

  it('suggère un lieu voisin, avec sa raison, et jamais comme un fait', () => {
    const marriage = fatherOf({}).acts.find(({ field }) => field === 'marriage')!
    expect(marriage).toMatchObject({ hint: { place: 'Villefictive', label: 'naissance de son enfant', personIds: [1] } })
    expect(marriage.where).toBeUndefined()
    const death = fatherOf({ signs: [{ tag: 'RESI', date: '1830', place: 2 }] }).acts.find(({ field }) => field === 'death')
    expect(death?.hint).toMatchObject({ place: 'Bourg-Modèle', label: 'résidence' })
  })

  it('ne suggère rien quand aucun proche n’a de lieu', () => {
    const front = frontOf([{ id: 1 }])
    expect(front.rows[0]!.acts[0]).toEqual({ field: 'birth', label: 'Acte de naissance ou de baptême', tag: 'BIRT' })
  })
})

describe('filtre de la page', () => {
  it('cherche dans le nom, et dans le lieu du prochain acte', () => {
    const list = [{ id: 1 }, { id: 2, sex: 'M', given: 'Étienne', surname: 'Témoin', birth: { date: '1770', place: 1 } }, { id: 3, sex: 'F', given: 'Anne', surname: 'Fictif' }]
    const { rows } = frontOf(list, [family(90, [2, 3], [1])])
    const found = (text: string) => rows.filter(frontTest({ personOf: new Map(list.map((one) => [one.id, { given: '', surname: '', ...one }])) }, text)).map(({ id }) => id)
    expect(found('')).toEqual([2, 3])
    expect(found('temoin eti')).toEqual([2])
    expect(found('testi')).toEqual([2])
    expect(found('Étienne Testigny')).toEqual([])
  })
})
