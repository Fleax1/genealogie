import { describe, expect, it } from 'vitest'
import type { CompactPerson } from '../tree/compact.ts'
import { whenText } from '../dates/date-format.ts'
import type { EventDetails } from '../tree/person-details.ts'
import { PlaceTeller, tellCouple, tellLife, type StoryTools } from './print-story.ts'
import { PRINT_CONTENTS } from './print.ts'

const nothing = { notes: [], citations: [], media: [] }
const event = (tag: string, label: string, more: Partial<EventDetails> = {}): EventDetails => ({ tag, label, associates: [], ...nothing, ...more })
const jean: CompactPerson = { id: 1, given: 'Jean Baptiste', surname: 'Témoin', sex: 'M' }
const toolsOf = (without: string[] = []): StoryTools => ({
  has: (one) => PRINT_CONTENTS.includes(one) && !without.includes(one),
  places: new PlaceTeller(), refsOf: ({ citations }) => citations.map((_, rank) => rank + 1),
  associate: ({ role, name }) => `${role} : ${name}`, partnersOf: () => 'Rose Exemple',
})
const life = (events: EventDetails[], person = jean, without: string[] = []) => tellLife(person, events, toolsOf(without)).map(({ text }) => text)

describe('dates dans une phrase', () => {
  it('accorde l’article avec ce que la date dit', () => {
    const cases = {
      '12 MAR 1802': 'le 12 mars 1802', '1 MAR 1802': 'le 1er mars 1802', 'MAR 1802': 'en mars 1802', 1802: 'en 1802', 'ABT 1802': 'vers 1802', 'AFT 1802': 'après 1802', 'BEF 3 MAR 1802': 'avant le 3 mars 1802',
      'BET 1800 AND 1802': 'entre 1800 et 1802', 'FROM 1800 TO 1802': 'de 1800 à 1802', 'FRENCH_R 9': 'en l’an IX (1800)', 'FRENCH_R 14 BRUM 9': 'le 14 brumaire an IX (5 novembre 1800)', 'un jour': '(un jour)',
    }
    for (const [raw, text] of Object.entries(cases)) expect(whenText(raw)).toBe(text)
  })
})

describe('lieux dans une phrase', () => {
  const tell = (place: string) => new PlaceTeller().tell(place)
  it('met la bonne préposition, et ne dit jamais « à Normandie »', () => {
    expect(tell('Testigny, 76000, Seine-Maritime, Normandie, France')).toBe('à Testigny (Seine-Maritime, Normandie)')
    expect(tell('Le Havre, France')).toBe('au Havre')
    expect(tell('Les Andelys')).toBe('aux Andelys')
    expect(tell('La Rochelle, Charente-Maritime')).toBe('à La Rochelle (Charente-Maritime)')
    expect(tell('Testigny, Belgique')).toBe('à Testigny (Belgique)')
    for (const vague of ['France', 'Normandie, France', 'Seine-Maritime, France', 'Côte de Malabar', 'Afrique', '12 rue du Moulin, Testigny', 'Hôpital de Testigny', '76000'])
      expect(tell(vague)).toBe(`(lieu : ${vague})`)
  })
  it('ne répète pas le département d’un lieu déjà situé', () => {
    const places = new PlaceTeller()
    expect([places.tell('Testigny, Eure'), places.tell('Testigny, Eure'), places.tell('Testigny, Orne')]).toEqual(['à Testigny (Eure)', 'à Testigny', 'à Testigny (Orne)'])
  })
})

describe('vie racontée', () => {
  it('raconte une vie en phrases, dans l’ordre, avec l’âge au décès', () => {
    expect(life([
      event('BIRT', 'Naissance', { date: '12 MAR 1832', place: 'Testigny, Eure' }), event('CHR', 'Baptême', { date: '13 MAR 1832', place: 'Testigny, Eure', associates: [{ role: 'Marraine', name: 'Anne' }] }),
      event('OCCU', 'Profession', { value: 'Meunier', date: '1857' }), event('MARR', 'Mariage', { date: '1859', familyId: 9 }), event('RESI', 'Résidence', { date: '1872', place: 'Bourg-Fictif' }),
      event('OCCU', 'Profession', { value: 'maire', date: '1870', place: 'Bourg-Fictif' }), event('CENS', 'Recensement', { date: '1881', place: 'Bourg-Fictif' }),
      event('DEAT', 'Décès', { date: '4 FEB 1901', place: 'Le Havre', cause: 'fièvre' }), event('BURI', 'Inhumation', { date: '1901' }),
    ])).toEqual([
      'Jean Baptiste naît le 12 mars 1832 à Testigny (Eure).', 'Son baptême a lieu le 13 mars 1832 à Testigny. Marraine : Anne.',
      'On lui connaît plusieurs métiers : meunier en 1857, maire en 1870 à Bourg-Fictif.', 'Il se marie avec Rose Exemple en 1859.', 'Il habite à Bourg-Fictif en 1872.',
      'Recensement : 1881, Bourg-Fictif.', 'Il meurt le 4 février 1901 au Havre, à 68 ans. Cause : fièvre.', 'Son inhumation a lieu en 1901.',
    ])
  })
  it('place un métier sans date avant la mort', () => {
    expect(life([event('DEAT', 'Décès', { date: '1850' }), event('OCCU', 'Profession', { value: 'fileuse' }), event('BURI', 'Inhumation', { date: '1850' })]))
      .toEqual(['On lui connaît un métier : fileuse.', 'Jean Baptiste meurt en 1850.', 'Son inhumation a lieu en 1850.'])
  })
  it('suit le sexe, et ne le devine pas', () => {
    const events = [event('RESI', 'Résidence', { place: 'Testigny' }), event('DEAT', 'Décès', { date: '1850' })]
    expect(life(events, { ...jean, given: 'Anne', sex: 'F' })).toEqual(['Anne habite à Testigny.', 'Elle meurt en 1850.'])
    expect(life(events, { id: 1, given: 'Camille', surname: 'Témoin' })).toEqual(['Camille habite à Testigny.', 'Camille meurt en 1850.'])
    expect(life(events, { id: 1, given: '', surname: 'Témoin' })[0]).toBe('Témoin habite à Testigny.')
  })
  it('ne donne un âge que si les deux dates sont exactes', () => {
    const death = event('DEAT', 'Décès', { date: '4 FEB 1901' })
    const at = (birth: string, more = {}) => life([event('BIRT', 'Naissance', { date: birth }), { ...death, ...more }])[1]
    expect(at('1832')).toBe('Il meurt le 4 février 1901.')
    expect(at('ABT 1832', { age: '68y' })).toBe('Il meurt le 4 février 1901. Âge indiqué : 68 ans.')
    expect(at('4 JAN 1901')).toBe('Il meurt le 4 février 1901, avant son premier anniversaire.')
    expect(at('4 FEB 1900')).toBe('Il meurt le 4 février 1901, à 1 an.')
    // Des dates qui se contredisent ne donnent pas d'âge.
    expect(at('4 FEB 1950')).toBe('Il meurt le 4 février 1901.')
  })
  it('garde tout ce qui n’a pas de phrase toute faite', () => {
    expect(life([event('EVEN', 'Départ en mer', { date: 'AFT 1820', value: 'mousse', address: 'quai 3\nport' }), event('BIRT', 'Naissance', { date: '1803', isOther: true }), event('NO', 'N’a pas eu lieu : mariage')]))
      .toEqual(['Départ en mer : mousse, après 1820. Adresse : quai 3, port.', 'Naissance (autre version) : 1803.', 'N’a pas eu lieu : mariage.'])
    expect(life([event('DEAT', 'Décès')])).toEqual(['La date et le lieu de son décès restent inconnus.'])
    expect(life([event('BIRT', 'Naissance', { datePhrase: 'à la Saint-Jean' })])).toEqual(['Jean Baptiste naît (à la Saint-Jean).'])
  })
  it('retire ce qui n’est pas coché, sans phrase vide', () => {
    const events = [event('BIRT', 'Naissance', { date: '1802', place: 'Testigny' }), event('OCCU', 'Profession', { value: 'meunier' }), event('DEAT', 'Décès', { date: '1850' })]
    expect(life(events, jean, ['dates'])).toEqual(['Jean Baptiste naît à Testigny.', 'On lui connaît un métier : meunier.'])
    expect(life(events, jean, ['dates', 'places', 'jobs'])).toEqual([])
  })
  it('relie chaque phrase à ses sources', () => {
    const citations = [{ title: 'Registre fictif', notes: [], media: [] }]
    expect(tellLife(jean, [event('BIRT', 'Naissance', { date: '1802', citations })], toolsOf())).toEqual([{ text: 'Jean Baptiste naît en 1802.', refs: [1] }])
  })
})

describe('couple', () => {
  const couple = (events: EventDetails[], more = {}) => tellCouple(events, { isCouple: true, ...more }, toolsOf()).map(({ text }) => text)
  it('raconte le mariage et sa fin', () => {
    expect(couple([event('MARC', 'Contrat de mariage', { date: '1 OCT 1859' }), event('MARR', 'Mariage', { date: '3 OCT 1859', place: 'Testigny' }), event('DIV', 'Divorce', { date: '1884' })]))
      .toEqual(['Leur contrat de mariage est passé le 1er octobre 1859.', 'Leur mariage a lieu le 3 octobre 1859 à Testigny.', 'Leur divorce est prononcé en 1884.'])
    expect(couple([event('MARR', 'Mariage', { date: '1859' })], { isCouple: false })).toEqual(['Son mariage a lieu en 1859.'])
    expect(couple([event('MARR', 'Mariage')])).toEqual(['La date et le lieu de leur mariage restent inconnus.'])
    expect(couple([], { isUnmarried: true })).toEqual(['Le fichier précise qu’il n’y a pas eu de mariage.'])
    expect(couple([])).toEqual([])
  })
})
