import { describe, expect, it } from 'vitest'
import { gregorianToJdn } from '../dates/calendars.ts'
import {
  ancestorList, cutText, findPeople, gapList, MAX_ROWS, nextActs, openForClaude, personSheet, relationshipReport, statisticsReport, TEXT_MAX, type PeopleQuery,
} from './claude.ts'
import { blankReading, checkJournal } from '../research/journal.ts'
import type { CompactPerson, CompactTree } from '../tree/compact.ts'
import type { PersonDetails } from '../tree/person-details.ts'

const today = gregorianToJdn(2026, 12, 23)
const people: CompactPerson[] = [
  { id: 1, given: 'Personne vivante', surname: '', sex: 'F', isHidden: true },
  { id: 2, given: 'Jean', surname: 'Témoin', sex: 'M', life: '1802 – 1850', birth: { date: '12 MAR 1802', place: 0 }, death: { date: '1850', place: 1 }, job: 'fileur' },
  { id: 3, given: 'Rose', surname: 'Modèle', sex: 'F', birth: { date: 'AFT 1805', tag: 'CHR' } },
  { id: 4, given: 'Pierre', surname: 'Témoin', sex: 'M', birth: { date: 'ABT 1770', place: 0 }, job: 'fileur' },
  { id: 5, given: 'Anne', surname: 'Fictif', sex: 'F' },
  { id: 6, given: 'Paul', surname: 'Témoin', sex: 'M', birth: { date: '3 MAY 1810' } },
]
const compact: CompactTree = {
  importedAt: 1, people, places: ['Villefictive, France', 'Testigny, France'],
  families: [
    { id: 10, partners: [2, 3], children: [1], marriage: { date: '1825', place: 1 }, married: '1825' },
    { id: 11, partners: [4, 5], children: [2, 6] },
  ],
}
const source = openForClaude(compact, 1, today)
const find = (query: PeopleQuery) => findPeople(source, query).people.map(({ id }) => id)

describe('recherche', () => {
  it('décrit une personne en une ligne, avec son numéro Sosa', () => {
    expect(findPeople(source, { name: 'jean temoin' })).toEqual({
      total: 1, offset: 0,
      people: [{ id: 2, name: 'Jean Témoin', sosa: ['2'], birth: '12 mars 1802, Villefictive, France', death: '1850, Testigny, France', job: 'fileur' }],
    })
  })
  it('dit qu’une date vient d’un baptême et qu’« après » n’est qu’une borne', () => {
    expect(findPeople(source, { name: 'rose' }).people[0]!.birth).toBe('Baptême : après 1805')
  })
  it('combine le nom, le lieu, les années de naissance et les ancêtres directs', () => {
    expect(find({ name: 'temoin' }).toSorted()).toEqual([2, 4, 6])
    expect(find({ name: 'temoin', place: 'villefictive' }).toSorted()).toEqual([2, 4])
    expect(find({ name: 'temoin', bornFrom: 1800, bornTo: 1809 })).toEqual([2])
    expect(find({ name: 'temoin', directAncestors: true }).toSorted()).toEqual([2, 4])
    expect(find({ bornFrom: 1800 }).toSorted()).toEqual([2, 3, 6])
  })
  it('ne propose jamais une personne masquée', () => {
    expect(find({ name: 'vivante' })).toEqual([])
    expect(find({})).not.toContain(1)
  })
  it('rend une page à la fois, et dit comment lire la suite', () => {
    const page = findPeople(source, { limit: 2 })
    expect(page).toMatchObject({ total: 5, offset: 0, nextOffset: 2 })
    expect(findPeople(source, { limit: 2, offset: 4 })).not.toHaveProperty('nextOffset')
    const crowd = { ...compact, people: Array.from({ length: 80 }, (_, id) => ({ id, given: `P${id}`, surname: 'Fictif' })), families: [] }
    expect(findPeople(openForClaude(crowd, null, today), { limit: 500 }).people).toHaveLength(MAX_ROWS)
  })
})

describe('fiche', () => {
  const nothing = { notes: [], citations: [], media: [] }
  const long = 'mot '.repeat(TEXT_MAX)
  const details: PersonDetails = {
    id: 2, names: [{ text: 'Jean Témoin', nickname: 'Le Fileur', ...nothing }], about: { ...nothing, notes: [{ text: long, citations: [] }] }, unions: [],
    associates: [], appearances: [{ personIds: [6], role: 'Témoin', event: 'Mariage', date: '1840' }], isPartial: true,
    events: [
      {
        tag: 'BIRT', label: 'Naissance', date: '12 MAR 1802', place: 'Villefictive, France', associates: [{ personId: 5, role: 'Marraine' }, { name: 'Un voisin', role: 'Témoin', life: 'dead' }],
        ...nothing, citations: [{ actId: 40, title: 'Registre fictif', page: 'vue 3', text: 'Le douze mars…', notes: [], media: [{ recordId: 41, position: 0, title: 'Acte', kind: 'image', state: 'stored' }] }],
      },
      { tag: 'MARR', label: 'Mariage', familyId: 10, date: '1825', age: '23y', associates: [], ...nothing },
    ],
  }
  const sheet = personSheet(source, details)

  it('réunit les événements, leurs témoins et leurs sources', () => {
    expect(sheet).toMatchObject({ id: 2, sex: 'M', sosa: ['2'], names: [{ name: 'Jean Témoin', nickname: 'Le Fileur' }], isPartial: true })
    expect(sheet.events![0]).toEqual({
      event: 'Naissance', date: '12 mars 1802', place: 'Villefictive, France',
      people: [{ id: 5, name: 'Anne Fictif', role: 'Marraine' }, { name: 'Un voisin', role: 'Témoin', life: 'décédé' }],
      sources: [{ actId: 40, title: 'Registre fictif', page: 'vue 3', text: 'Le douze mars…', images: 1 }],
    })
    expect(sheet.events![1]).toMatchObject({ event: 'Mariage', with: [{ id: 3, name: 'Rose Modèle' }], age: '23 ans' })
    expect(sheet.citedIn).toEqual([{ people: [{ id: 6, name: 'Paul Témoin' }], role: 'Témoin', event: 'Mariage', date: '1840' }])
  })
  it('donne les proches avec leurs identifiants, et garde la place d’une personne masquée sans rien en dire', () => {
    expect(sheet.family).toEqual({
      parents: [{ people: [{ id: 4, name: 'Pierre Témoin' }, { id: 5, name: 'Anne Fictif' }] }],
      unions: [{ partners: [{ id: 3, name: 'Rose Modèle' }], children: [{ id: 1, name: 'Personne vivante', isHidden: true }], married: '1825' }],
      siblings: [{ id: 6, name: 'Paul Témoin' }],
    })
    const hidden = personSheet(source, { ...details, id: 1, names: [{ text: 'Personne vivante', ...nothing }], events: [], about: nothing, appearances: [] })
    expect(hidden).toEqual({ id: 1, name: 'Personne vivante', isHidden: true, sosa: ['1'], family: { parents: [{ people: [{ id: 2, name: 'Jean Témoin' }, { id: 3, name: 'Rose Modèle' }] }] } })
  })
  it('signale ce qui manque, avec la période où chercher et ce qui la justifie', () => {
    const { gaps } = personSheet(source, { ...details, id: 4 })
    expect(gaps!.find(({ field }) => field === 'death')).toMatchObject({ label: 'Décès', state: 'Manquant', searchPeriod: { text: expect.stringContaining('18'), from: expect.stringContaining('Paul Témoin') } })
    expect(gaps!.find(({ field }) => field === 'birth')).toMatchObject({ state: 'Imprécis', known: expect.any(String) })
    // Une information complète n'est pas citée.
    expect(sheet.gaps!.map(({ field }) => field)).not.toContain('birth')
  })
  it('coupe un texte long en le disant, sauf si le texte entier est demandé', () => {
    expect(sheet.notes![0]!.text).toContain('texte coupé')
    expect(sheet.notes![0]!.text.length).toBeLessThan(TEXT_MAX + 100)
    expect(personSheet(source, details, true).notes![0]!.text).toBe(long)
    expect(cutText('court')).toBe('court')
  })
})

describe('prochains actes à trouver', () => {
  it('donne, par numéro Sosa, l’acte à chercher d’abord et ce qui le situe', () => {
    const list = nextActs(source)!
    expect(list).toMatchObject({ total: 3, ignoredAncestors: 0 })
    expect(list.people.map(({ id, sosa, missingParents }) => ({ id, sosa, missingParents }))).toEqual([
      { id: 3, sosa: ['3'], missingParents: ['père', 'mère'] }, { id: 4, sosa: ['4'], missingParents: ['père', 'mère'] }, { id: 5, sosa: ['5'], missingParents: ['père', 'mère'] },
    ])
    expect(list.people[0]!.acts[0]).toMatchObject({ act: 'Acte de mariage', with: [{ id: 2, name: 'Jean Témoin' }], place: 'Testigny, France' })
    expect(list.people[2]!.acts.find(({ act }) => act === 'Acte de mariage')).toMatchObject({
      startWith: { place: 'Villefictive, France', because: 'naissance de son enfant Jean Témoin' }, notAfter: expect.stringContaining('Jean Témoin'),
    })
  })
  it('se filtre par nom, commune ou côté, et se lit page par page', () => {
    const ids = (query: Parameters<typeof nextActs>[1]) => nextActs(source, query)!.people.map(({ id }) => id)
    expect(ids({ search: 'temoin' })).toEqual([4])
    expect(ids({ search: 'testigny' })).toEqual([3])
    expect(ids({ side: 'paternal' })).toEqual([4, 5])
    expect(nextActs(source, { limit: 1 })).toMatchObject({ total: 3, nextOffset: 1 })
  })
  it('ne réclame rien de ce qui est ignoré, ni d’une personne masquée', () => {
    const marked = nextActs(openForClaude({ ...compact, marks: { 3: ['father', 'mother'], 4: ['birth'], 5: ['record'] } }, 1, today))!
    expect(marked.people.map(({ id }) => id)).toEqual([4, 5])
    expect(marked.ignoredAncestors).toBe(1)
    expect(marked.people[0]!.acts.map(({ act }) => act)).not.toContain('Acte de baptême')
    // Une personne masquée peut être la racine : elle n'est pas dans la liste pour autant.
    expect(nextActs(source)!.people.map(({ id }) => id)).not.toContain(1)
  })
  it('saute un registre déjà lu', () => {
    const read = (from: number, to: number) => nextActs({ ...source, checkJournal: checkJournal([{ ...blankReading('2026-12-01'), id: 1, kinds: ['marriage'], place: 'Testigny, France', from, to }]) })!.people[0]!
    expect(read(1700, 1900).acts.map(({ act }) => act)).not.toContain('Acte de mariage')
    // Le registre d'une autre époque ne change rien.
    expect(read(1500, 1510).acts[0]).toMatchObject({ act: 'Acte de mariage' })
  })
  it('demande une racine', () => expect(nextActs(openForClaude(compact, null, today))).toBeUndefined())
})

describe('informations manquantes', () => {
  it('compte chaque information et liste les personnes', () => {
    const list = gapList(source, { fields: ['death'] })
    expect(list.people.map(({ id }) => id).toSorted()).toEqual([2, 3, 4, 5, 6])
    expect(list.counts.find(({ field }) => field === 'death')).toEqual({ field: 'death', label: 'Décès', missing: 4, vague: 1, ignored: 0 })
    expect(list.people.find(({ id }) => id === 4)!.gaps.map(({ field }) => field)).toEqual(['death'])
  })
  it('accepte plusieurs informations, un état et un lieu', () => {
    const ids = (query: Parameters<typeof gapList>[1]) => gapList(source, query).people.map(({ id }) => id).toSorted()
    expect(ids({ fields: ['death'], state: 'vague' })).toEqual([2])
    expect(ids({ fields: ['death', 'birth'], state: 'vague' })).toEqual([2, 3, 4])
    expect(ids({ fields: ['death'], place: 'villefictive' })).toEqual([2, 4])
    expect(ids({ fields: ['death'], directAncestors: true })).toEqual([2, 3, 4, 5])
  })
})

describe('ascendance', () => {
  it('va de la racine aux générations demandées, place masquée comprise', () => {
    expect(ancestorList(source, {})).toMatchObject({
      total: 5, from: { id: 1, name: 'Personne vivante', isHidden: true },
      people: [{ id: 1, generation: 1, numbers: ['1'] }, { id: 2, generation: 2, numbers: ['2'] }, { id: 3, numbers: ['3'] }, { id: 4, generation: 3, numbers: ['4'] }, { id: 5, numbers: ['5'] }],
    })
    expect(ancestorList(source, { generations: 2 })!.people).toHaveLength(3)
    expect(ancestorList(source, { side: 'maternal' })!.people.map(({ id }) => id)).toEqual([1, 3])
    expect(ancestorList(source, { personId: 2 })!.people.map(({ id }) => id)).toEqual([2, 4, 5])
  })
  it('ne répond rien pour une personne absente, ou sans racine choisie', () => {
    expect(ancestorList(source, { personId: 99 })).toBeUndefined()
    expect(ancestorList(openForClaude(compact, null, today), {})).toBeUndefined()
  })
})

it('parenté : la phrase de l’appli et les degrés', () => {
  expect(relationshipReport(source, 2, 6)).toEqual({ sentence: 'Jean Témoin est le frère de Paul Témoin, par Pierre Témoin et Anne Fictif.', civilDegree: '2e degré', canonicalDegree: '1er degré' })
  expect(relationshipReport(source, 2, 3)).toEqual({ sentence: expect.stringContaining('Rose Modèle') })
  expect(relationshipReport(source, 2, 99)).toBeUndefined()
})

it('statistiques : les personnes masquées ne comptent pas', () => {
  const report = statisticsReport(source, {})
  expect(report).toMatchObject({
    people: 5, sexes: { men: 3, women: 2, unknown: 0 }, surnames: [{ label: 'Témoin', people: 3 }, { label: 'Fictif', people: 1 }, { label: 'Modèle', people: 1 }],
    jobs: [{ label: 'Fileur', people: 2 }], birthplaces: [{ label: 'Villefictive', people: 2 }],
  })
  expect(statisticsReport(source, { directAncestors: true }).people).toBe(4)
  expect(JSON.stringify(report)).not.toContain('vivante')
})
