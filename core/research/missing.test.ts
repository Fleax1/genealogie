import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from '../dates/calendars.ts'
import { indexTree, type CompactFamily, type CompactPerson, type CompactTree } from '../tree/compact.ts'
import { eventFrom } from '../tree/life-events.ts'
import { assess, gapsOf, type FieldStatus, type MissingField } from './missing.ts'

const TODAY = gregorianToJdn(2026, 12, 22)
type Someone = Partial<CompactPerson> & { id: number }
const people = (...list: Someone[]) => list.map((one) => ({ given: `P${one.id}`, surname: 'Fictif', ...one }))

function status(field: MissingField, list: Someone[], families: CompactFamily[] = [], rest: Partial<CompactTree> = {}, id = 1, today = TODAY): FieldStatus {
  return assess(indexTree({ importedAt: 1, people: people(...list), families, ...rest }), today)(id)[field]
}

describe('naissance', () => {
  const birth = (event?: CompactPerson['birth']) => status('birth', [{ id: 1, ...(event && { birth: event }) }])

  it('est complète au jour près, dans tout calendrier', () => {
    expect(birth({ date: '12 MAR 1802' })).toMatchObject({ state: 'complete', text: '12 mars 1802' })
    expect(birth({ date: 'FRENCH_R 21 VENT 10' }).state).toBe('complete')
  })
  it.each(['ABT 1780', 'EST 1780', 'CAL 12 MAR 1780', 'BEF 1780', 'AFT 12 MAR 1780', 'BET 1780 AND 1782', '1802', 'MAR 1802', 'illisible'])(
    'est imprécise avec « %s »', (date) => expect(birth({ date }).state).toBe('vague'))
  it('garde le texte d’une date écrite en toutes lettres', () => {
    expect(birth({ phrase: 'le jour de la foire' })).toMatchObject({ state: 'vague', text: 'le jour de la foire' })
  })
  it('manque sans événement ou sans date', () => {
    expect(birth()).toEqual({ state: 'missing' })
    expect(birth({ place: 0 })).toEqual({ state: 'missing', note: 'Événement connu, date inconnue' })
  })
  it('accepte un baptême, avec sa mention', () => {
    expect(birth({ tag: 'CHR', date: '3 MAR 1780' })).toMatchObject({ state: 'complete', via: 'Baptême' })
  })
})

describe('eventFrom', () => {
  const tags = ['BIRT', 'CHR', 'BAPM']
  it('garde l’événement attendu, sauf si un autre a une meilleure date', () => {
    expect(eventFrom([{ tag: 'CHR', date: '3 MAR 1780' }, { tag: 'BIRT', date: '1 MAR 1780' }], tags)).toEqual({ date: '1 MAR 1780' })
    expect(eventFrom([{ tag: 'BIRT', date: 'ABT 1780' }, { tag: 'CHR', date: '3 MAR 1780' }], tags)).toEqual({ tag: 'CHR', date: '3 MAR 1780' })
    expect(eventFrom([{ tag: 'BIRT' }, { tag: 'BAPM', date: '1780' }], tags)).toEqual({ tag: 'BAPM', date: '1780' })
  })
  it('entre deux dates de même qualité, suit l’ordre du fichier', () => {
    expect(eventFrom([{ tag: 'BIRT', date: '1 MAR 1780' }, { tag: 'BIRT', date: '2 MAR 1780' }], tags)).toEqual({ date: '1 MAR 1780' })
  })
  it('prend le lieu et la preuve de l’un ou de l’autre', () => {
    expect(eventFrom([{ tag: 'BIRT', date: '1 MAR 1780' }, { tag: 'CHR', place: 4, hasProof: true }], tags)).toEqual({ date: '1 MAR 1780', place: 4, hasProof: true })
  })
  it('ignore les autres événements', () => {
    expect(eventFrom([{ tag: 'DEAT', date: '1780' }], tags)).toBeUndefined()
  })
})

describe('décès', () => {
  const death = (one: Partial<CompactPerson>, others: Someone[] = [], families: CompactFamily[] = []) => status('death', [{ id: 1, ...one }, ...others], families)

  it('suit la date connue, inhumation comprise', () => {
    expect(death({ death: { date: '2 JAN 1850' } }).state).toBe('complete')
    expect(death({ death: { tag: 'BURI', date: '1850' } })).toMatchObject({ state: 'vague', via: 'Inhumation' })
    expect(death({ birth: { date: '1990' }, death: {} })).toEqual({ state: 'missing', note: 'Événement connu, date inconnue' })
  })
  it('est sans objet pour une personne née il y a moins de 100 ans', () => {
    expect(death({ birth: { date: '23 DEC 1926' } })).toEqual({ state: 'none', note: 'Personne présumée vivante' })
    expect(death({ birth: { date: '21 DEC 1926' } }).state).toBe('missing')
    expect(death({ birth: { date: 'ABT 1950' } }).state).toBe('none')
  })
  it('lit « après » et « avant » comme des bornes', () => {
    expect(death({ birth: { date: 'AFT 1780' } }).state).toBe('missing')
    expect(death({ birth: { date: 'AFT 1960' } }).state).toBe('none')
    expect(death({ birth: { date: 'BEF 1800' } }).state).toBe('missing')
  })
  it('sans date, estime l’époque d’après les parents, les conjoints et les enfants', () => {
    const family: CompactFamily = { id: 9, partners: [1, 2], children: [3] }
    const estimated = { state: 'none', note: 'Personne présumée vivante, d’après ses proches' }
    expect(death({}, [{ id: 2, birth: { date: '1960' } }, { id: 3 }], [family])).toEqual(estimated)
    expect(death({}, [{ id: 2, birth: { date: '1760' } }, { id: 3 }], [family]).state).toBe('missing')
    expect(death({}, [{ id: 2 }, { id: 3, birth: { date: '1990' } }], [family])).toEqual(estimated)
    expect(death({}, [{ id: 2 }, { id: 3, birth: { date: '1890' } }], [family]).state).toBe('missing')
    const asChild: CompactFamily = { id: 9, partners: [2, 3], children: [1] }
    expect(death({}, [{ id: 2, birth: { date: '1950' } }, { id: 3 }], [asChild])).toEqual(estimated)
    expect(death({}, [{ id: 2, death: { date: '1820' } }, { id: 3 }], [asChild]).state).toBe('missing')
    expect(death({}, [], [{ id: 9, partners: [1], children: [], marriage: { date: '1985' } }])).toEqual(estimated)
  })
  it('une estimation ne contredit jamais une borne connue', () => {
    const family: CompactFamily = { id: 9, partners: [2], children: [1] }
    expect(death({ birth: { date: 'BEF 1920' } }, [{ id: 2, birth: { date: '1950' } }], [family]).state).toBe('missing')
  })
  it('manque sans aucun indice', () => expect(death({})).toEqual({ state: 'missing' }))
})

describe('mariage', () => {
  const couple = (id: number, partner: number, rest: Partial<CompactFamily> = {}): CompactFamily => ({ id, partners: [1, partner], children: [], ...rest })
  const marriage = (families: CompactFamily[], one: Partial<CompactPerson> = {}) => status('marriage', [{ id: 1, ...one }, { id: 2 }, { id: 3 }], families)

  it('est sans objet si ni union ni enfant n’est connu', () => {
    expect(marriage([])).toEqual({ state: 'none', note: 'Aucune union connue' })
    expect(marriage([{ id: 9, partners: [1], children: [] }]).state).toBe('none')
  })
  it('manque dès qu’une union ou un enfant est connu', () => {
    expect(marriage([couple(9, 2)])).toEqual({ state: 'missing' })
    expect(marriage([{ id: 9, partners: [1], children: [3] }]).state).toBe('missing')
    expect(marriage([{ id: 9, partners: [1], children: [], marriage: {} }]).state).toBe('missing')
  })
  it('affiche l’union la moins complète', () => {
    const complete = couple(9, 2, { marriage: { date: '3 MAR 1825' } })
    const vague = couple(10, 3, { marriage: { date: 'ABT 1840' } })
    expect(marriage([complete])).toMatchObject({ state: 'complete', text: '3 mars 1825' })
    expect(marriage([complete, vague])).toMatchObject({ state: 'vague', text: 'vers 1840', note: '2 unions, dont celle avec P3 Fictif' })
    expect(marriage([vague, couple(11, 2)])).toMatchObject({ state: 'missing' })
  })
  it('est sans objet pour un enfant mort avant 15 ans', () => {
    const young = { state: 'none', note: 'Décès avant 15 ans' }
    expect(marriage([], { birth: { date: '1 JAN 1800' }, death: { date: '31 DEC 1814' } })).toEqual(young)
    expect(marriage([], { birth: { date: '1 JAN 1800' }, death: { date: '2 JAN 1815' } })).toMatchObject({ note: 'Aucune union connue' })
    expect(marriage([], { birth: { date: 'AFT 1800' }, death: { date: '1802' } })).toMatchObject({ note: 'Aucune union connue' })
  })
  it('suit le fichier quand il dit qu’il n’y a pas eu de mariage', () => {
    const none = { state: 'none', note: 'Pas de mariage, d’après le fichier' }
    expect(marriage([couple(9, 2, { isUnmarried: true })])).toEqual(none)
    expect(marriage([couple(9, 2)], { isNeverMarried: true })).toEqual(none)
    expect(marriage([couple(9, 2, { isUnmarried: true }), couple(10, 3)]).state).toBe('missing')
  })
})

describe('lieux et acte', () => {
  const places = ['Villefictive, France', 'Testigny']
  const both = (one: Partial<CompactPerson>, families: CompactFamily[] = []) =>
    (['places', 'record'] as const).map((field) => status(field, [{ id: 1, ...one }, { id: 2 }], families, { places }))

  it('sont complets si chaque événement connu a le sien', () => {
    expect(both({ birth: { place: 0, hasProof: true }, death: { place: 1, hasProof: true } })).toEqual([
      { state: 'complete', text: 'Villefictive, France · Testigny' }, { state: 'complete', text: '2 sur 2' },
    ])
  })
  it('sont imprécis si c’est partiel, chaque mariage compris', () => {
    const families = [{ id: 9, partners: [1, 2], children: [], marriage: { date: '1825' } }]
    expect(both({ birth: { place: 0, hasProof: true } }, families)).toEqual([
      { state: 'vague', text: 'Villefictive, France', note: 'Sans lieu : mariage' }, { state: 'vague', text: '1 sur 2', note: 'Sans acte : mariage' },
    ])
  })
  it('manquent si aucun n’en a', () => {
    expect(both({ birth: { date: '1800' }, death: {} })).toEqual([
      { state: 'missing', note: 'Sans lieu : naissance, décès' }, { state: 'missing', note: 'Sans acte : naissance, décès' },
    ])
  })
  it('sont sans objet si aucun événement n’est connu', () => {
    expect(both({}).map(({ state }) => state)).toEqual(['none', 'none'])
  })
})

describe('métier et parents', () => {
  it('le métier est connu, manquant, ou sans objet pour un enfant', () => {
    expect(status('job', [{ id: 1, job: 'fileuse' }])).toEqual({ state: 'complete', text: 'fileuse' })
    expect(status('job', [{ id: 1 }])).toEqual({ state: 'missing' })
    expect(status('job', [{ id: 1, birth: { date: '1800' }, death: { date: '1803' } }]).state).toBe('none')
  })
  const parents = (families: CompactFamily[], father: Partial<CompactPerson> = {}) =>
    (['father', 'mother'] as const).map((field) => status(field, [{ id: 1 }, { id: 2, sex: 'M', ...father }, { id: 3, sex: 'F' }], families))
  it('chaque parent est cherché à part', () => {
    expect(parents([{ id: 9, partners: [2, 3], children: [1] }])).toEqual([{ state: 'complete', text: 'P2 Fictif' }, { state: 'complete', text: 'P3 Fictif' }])
    expect(parents([{ id: 9, partners: [3], children: [1] }])).toEqual([{ state: 'missing' }, { state: 'complete', text: 'P3 Fictif' }])
    expect(parents([])).toEqual([{ state: 'missing' }, { state: 'missing' }])
  })
  it('un parent sans nom ou par adoption reste à préciser', () => {
    expect(parents([{ id: 9, partners: [2, 3], children: [1] }], { given: '', surname: '' })[0]).toEqual({ state: 'vague', text: 'Sans nom' })
    expect(parents([{ id: 9, partners: [2, 3], children: [1], pedigrees: { 1: 'ADOPTED' } }])[0]).toMatchObject({ state: 'vague', note: 'Filiation adoptive seulement' })
    expect(parents([{ id: 9, partners: [2, 3], children: [1] }, { id: 10, partners: [3], children: [1] }])[0]).toMatchObject({ state: 'vague', note: 'Plusieurs filiations possibles' })
  })
  it('supporte une filiation en boucle', () => {
    expect(parents([{ id: 9, partners: [1, 3], children: [1] }])[1]!.state).toBe('complete')
  })
})

describe('enfant vivant de moins de 15 ans', () => {
  const child = { state: 'none', note: 'Moins de 15 ans' }
  const job = (one: Partial<CompactPerson>, today = TODAY, others: Someone[] = [], families: CompactFamily[] = []) =>
    status('job', [{ id: 1, ...one }, ...others], families, {}, 1, today)

  it('le métier est sans objet, même avec une année seule', () => {
    expect(job({ birth: { date: '2021' } })).toEqual(child)
    expect(job({ birth: { date: '3 MAR 2021' } })).toEqual(child)
    expect(job({ birth: { tag: 'CHR', date: 'ABT 2020' } })).toEqual(child)
    expect(job({ birth: { date: 'AFT 2015' } })).toEqual(child)
  })
  it('le métier redevient utile à 15 ans', () => {
    const birth = { date: '10 JUN 2011' }
    expect(job({ birth }, gregorianToJdn(2026, 6, 8))).toEqual(child)
    expect(job({ birth }, gregorianToJdn(2026, 6, 12))).toEqual({ state: 'missing' })
    expect(job({ birth: { date: '2021' } }, gregorianToJdn(2037, 1, 1))).toEqual({ state: 'missing' })
  })
  it('un métier connu reste affiché', () => {
    expect(job({ birth: { date: '2021' }, job: 'apprentie' })).toEqual({ state: 'complete', text: 'apprentie' })
  })
  it('« avant » ne prouve pas la jeunesse', () => {
    expect(job({ birth: { date: 'BEF 2021' } })).toEqual({ state: 'missing' })
    expect(job({ birth: { date: 'AFT 1960' } })).toEqual({ state: 'missing' })
  })
  it('sans date, l’âge est estimé d’après les proches', () => {
    const asChild: CompactFamily = { id: 9, partners: [2, 3], children: [1] }
    expect(job({}, TODAY, [{ id: 2, birth: { date: '1990' } }, { id: 3 }], [asChild])).toEqual({ state: 'none', note: 'Moins de 15 ans, d’après ses proches' })
    expect(job({}, TODAY, [{ id: 2, birth: { date: '1960' } }, { id: 3 }], [asChild])).toEqual({ state: 'missing' })
  })
  it('un décès sans date, né il y a moins de 15 ans, est celui d’un enfant', () => {
    expect(job({ birth: { date: '2018' }, death: {} })).toEqual({ state: 'none', note: 'Décès avant 15 ans' })
    expect(job({ birth: { date: '1950' }, death: {} })).toEqual({ state: 'missing' })
  })
  it('ni mariage, ni décès, ni acte ne sont réclamés, la naissance et les parents le restent', () => {
    const of = (field: MissingField) => status(field, [{ id: 1, birth: { date: '2021' } }])
    expect(of('marriage')).toEqual(child)
    expect(of('death')).toEqual({ state: 'none', note: 'Personne présumée vivante' })
    expect(of('birth').state).toBe('vague')
    expect(of('places')).toEqual({ state: 'missing', note: 'Sans lieu : naissance' })
    expect(of('record')).toEqual(child)
    expect(of('father').state).toBe('missing')
  })
  it('l’acte déjà cité reste affiché, et redevient à chercher à 15 ans ou après un décès', () => {
    const record = (one: Partial<CompactPerson>, today = TODAY) => status('record', [{ id: 1, ...one }], [], {}, 1, today)
    expect(record({ birth: { date: '2021', hasProof: true } })).toEqual({ state: 'complete', text: '1 sur 1' })
    expect(record({ birth: { date: '2021' } }, gregorianToJdn(2037, 1, 1)).state).toBe('missing')
    expect(record({ birth: { date: '1800' }, death: { date: '1803' } }).state).toBe('missing')
  })
})

describe('marquage manuel', () => {
  const marks = { 1: ['birth' as const, 'job' as const] }
  it('ignore une lacune, sans rien perdre de ce qui est connu', () => {
    expect(status('job', [{ id: 1 }], [], { marks })).toEqual({ state: 'ignored' })
    expect(status('birth', [{ id: 1, birth: { tag: 'CHR', date: 'ABT 1780' } }], [], { marks })).toMatchObject({ state: 'ignored', text: 'vers 1780', via: 'Baptême' })
    expect(gapsOf(assess(indexTree({ importedAt: 1, people: people({ id: 1 }), families: [], marks }), TODAY)(1), ['birth', 'job', 'father'])).toEqual(['father'])
    expect(status('father', [{ id: 1 }], [], { marks }).state).toBe('missing')
  })
  it('s’efface devant une information complète', () => {
    expect(status('birth', [{ id: 1, birth: { date: '1 MAR 1780' } }], [], { marks }).state).toBe('complete')
  })
  it('une naissance ignorée garde son lieu, même vague, et n’attend plus son acte', () => {
    const one = { id: 1, birth: { place: 0 } }
    const rest = { marks: { 1: ['birth' as const] }, places: ['Pays fictif'] }
    expect(status('birth', [one], [], rest)).toEqual({ state: 'ignored', note: 'Événement connu, date inconnue' })
    expect(status('places', [one], [], rest)).toEqual({ state: 'complete', text: 'Pays fictif' })
    expect(status('record', [one], [], rest)).toEqual({ state: 'none', note: 'Événement ignoré' })
    // L'acte des autres événements reste à chercher.
    expect(status('record', [{ ...one, death: { date: '1850' } }], [], rest)).toEqual({ state: 'missing', note: 'Sans acte : décès' })
    expect(status('record', [{ ...one, death: { date: '1850', hasProof: true } }], [], rest)).toEqual({ state: 'complete', text: '1 sur 1' })
    expect(status('record', [{ id: 1, birth: { place: 0, hasProof: true } }], [], rest)).toEqual({ state: 'complete', text: '1 sur 1' })
  })
})

it('un acte qui dit la personne décédée laisse sa date de décès à chercher, même si elle est née il y a moins de 100 ans', () => {
  const [birth, deathSigns] = [{ date: '1950' }, [{ tag: 'MARR', date: '1990', role: 'FATH', of: 2 }]]
  expect(status('death', [{ id: 1, birth, deathSigns }])).toEqual({ state: 'missing', note: 'Cité comme décédé dans un acte' })
})
