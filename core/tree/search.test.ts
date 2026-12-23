import { describe, expect, it } from 'vitest'
import type { CompactPerson } from './compact.ts'
import { buildSearchIndex, lettersOf, listByName, searchIndexSteps, searchPeople } from './search.ts'

const names: [string, string, Partial<CompactPerson>?][] = [
  ['Jean', 'Témoin'], ['Jeanne', 'Témoin'], ['Étienne', 'Lefèvre'], ['Anne', 'Lefebvre'], ['Zoé', 'Modèle', { otherNames: ['Zoé Lefèvre'] }],
  ['Rose', 'Le Fèvre'], ['Marie-Jeanne', 'Beaujean'], ['', ''], ['François', 'Fictif'],
]
const people = names.map(([given, surname, rest], index) => ({ id: index + 1, given, surname, ...rest }))
const index = buildSearchIndex(people)
const find = (query: string, limit = 20) => searchPeople(index, query, limit)
const found = (query: string) => find(query).results.map(({ person }) => `${person.given} ${person.surname}`.trim())

describe('searchPeople', () => {
  it('ignore les accents, la casse et l’ordre des mots', () => {
    expect(found('TEMOIN jean')).toEqual(['Jean Témoin', 'Jeanne Témoin'])
    expect(found('etienne')).toEqual(['Étienne Lefèvre'])
  })

  it('cherche pendant la frappe, du plus proche au plus lointain', () => {
    expect(found('jean')).toEqual(['Jean Témoin', 'Marie-Jeanne Beaujean', 'Jeanne Témoin'])
    expect(found('modè')).toEqual(['Zoé Modèle'])
  })

  it('trouve une orthographe voisine et le signale', () => {
    const results = find('lefevre').results
    expect(results.map(({ person, isClose }) => [person.id, isClose])).toEqual([[6, false], [3, false], [5, false], [4, true]])
    expect(found('Fransois')).toEqual(['François Fictif'])
  })

  it('rapproche un nom écrit en un ou deux mots', () => {
    expect(found('le fevre')).toContain('Étienne Lefèvre')
    expect(found('lefevre')).toContain('Rose Le Fèvre')
  })

  it('trouve par un autre nom, un nom d’épouse par exemple', () => {
    expect(found('zoe lefevre')).toEqual(['Zoé Modèle'])
  })

  it('demande que chaque mot corresponde', () => {
    expect(found('jean lefevre')).toEqual([])
    expect(found('%')).toHaveLength(people.length)
  })

  it('sans mot, rend les personnes dans l’ordre du fichier, avec le total', () => {
    const { results, total } = find('', 2)
    expect(results.map(({ person }) => person.id)).toEqual([1, 2])
    expect(total).toBe(people.length)
    expect(find('temoin', 1)).toMatchObject({ total: 2, results: [{ person: { id: 1 } }] })
  })

  it('se limite aux personnes gardées par le filtre, total compris', () => {
    const only = (id: number) => id !== 1
    expect(searchPeople(index, 'temoin', 20, only)).toMatchObject({ total: 1 })
    expect(searchPeople(index, '', 1, only)).toMatchObject({ total: people.length - 1, results: [{ person: { id: 2 } }] })
    expect(listByName(index, (id) => id < 3).map(({ id }) => id).toSorted()).toEqual([1, 2])
  })
})

describe('listByName', () => {
  it('range par nom puis par prénom, sans tenir compte des accents, les sans-nom à la fin', () => {
    const list = [['Zoé', 'Émond'], ['Anne', ''], ['Rose', 'Fictif'], ['Élise', 'Fictif'], ['Jean', 'Émile']] as const
    const index = buildSearchIndex(list.map(([given, surname], id) => ({ id, given, surname })))
    expect(listByName(index).map(({ id }) => id)).toEqual([4, 0, 3, 2, 1])
  })
})

describe('lettersOf', () => {
  it('dit où commence chaque lettre, sans tenir compte des accents, les sans-nom à la fin', () => {
    const list = [['Zoé', 'Émond'], ['Anne', ''], ['Rose', 'Fictif'], ['Élise', 'Fictif'], ['Jean', 'Emile'], ['Luc', 'de Témoin']] as const
    const people = listByName(buildSearchIndex(list.map(([given, surname], id) => ({ id, given, surname }))))
    expect(lettersOf(people)).toEqual([{ letter: 'D', at: 0 }, { letter: 'E', at: 1 }, { letter: 'F', at: 3 }, { letter: '#', at: 5 }])
  })
})

describe('index construit par étapes', () => {
  it('rend la main après chaque personne et donne le même index', () => {
    const steps = searchIndexSteps(people)
    let count = 0
    let step = steps.next()
    while (!step.done) {
      count++
      step = steps.next()
    }
    expect(count).toBe(people.filter(({ isHidden }) => !isHidden).length)
    expect(step.value).toEqual(index)
  })
})
