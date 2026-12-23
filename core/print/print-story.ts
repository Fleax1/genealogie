import { isCountry, formerCountryCode } from '../places/countries.ts'
import type { CompactPerson } from '../tree/compact.ts'
import { formatAge, formatDate, whenText } from '../dates/date-format.ts'
import { parseDate } from '../dates/dates.ts'
import { isFrenchArea } from '../places/french-areas.ts'
import { isZone } from '../places/gazetteer.ts'
import { lowerFirst } from '../tree/kinship.ts'
import { displayName } from '../text/names.ts'
import type { Associate, EventDetails } from '../tree/person-details.ts'
import { breakable, type PrintContent, type PrintedNote } from './print.ts'
import { communeOf, completedYears } from '../statistics/statistics.ts'
import { searchKey } from '../text/text.ts'

/**
 * Une vie en phrases, pour le livre. Rien n'est inventé : une phrase ne dit que ce que l'arbre donne, et ce qui n'a pas de
 * phrase toute faite garde son nom, « Recensement : 1881 ». Les tournures évitent d'accorder avec un sexe inconnu.
 */
export interface StoryTools {
  has: (content: PrintContent) => boolean
  places: PlaceTeller
  /** Numéros des sources d'un événement. */
  refsOf: (event: EventDetails) => number[]
  associate: (one: Associate) => string | undefined
  /** Conjoints d'une union. Vide s'ils sont inconnus. */
  partnersOf: (familyId: number) => string
}

/** Une adresse ou un bâtiment ne se dit pas « à ». */
const NOT_A_TOWN = /^(\d|(rue|avenue|boulevard|place|quai|impasse|chemin|route|ferme|hameau|lieu dit|eglise|chapelle|hopital|hospice|clinique|maternite|cimetiere|chateau|maison|paroisse|pres|environs|region|cote|port de)\b)/

/** Lieux dans une phrase. Un lieu déjà situé n'est plus que nommé. */
export class PlaceTeller {
  readonly #known = new Set<string>()

  /** « à Rouen (Seine-Maritime) », « au Havre ». Un lieu vague reste tel quel : « (lieu : Afrique) ». */
  tell(place: string): string {
    const town = communeOf(place)
    const isBroad = !town || isCountry(town) || formerCountryCode(town) !== undefined || isFrenchArea(town) || isZone(town) || NOT_A_TOWN.test(searchKey(town))
    if (isBroad) return `(lieu : ${place})`
    const others = place.split(',').map((part) => part.trim()).filter((part) => /\p{L}/u.test(part) && part !== town && !part.startsWith(town))
    const around = others.filter((part) => searchKey(part) !== 'france').join(', ')
    const isKnown = this.#known.has(place)
    this.#known.add(place)
    const named = /^les /i.test(town) ? `aux ${town.slice(4)}` : /^le /i.test(town) ? `au ${town.slice(3)}` : `à ${town}`
    return around && !isKnown ? `${named} (${around})` : named
  }
}

const SENTENCES: Record<string, string> = { CHR: 'Son baptême a lieu', BAPM: 'Son baptême a lieu', BURI: 'Son inhumation a lieu', CREM: 'Sa crémation a lieu' }
const COUPLE_SENTENCES: Record<string, string> = {
  MARR: 'Leur mariage a lieu', MARC: 'Leur contrat de mariage est passé', MARB: 'Les bans sont publiés', ENGA: 'Leurs fiançailles ont lieu', DIV: 'Leur divorce est prononcé',
}

const dayOf = (event: EventDetails | undefined) => {
  const date = event?.date === undefined ? null : parseDate(event.date)
  return date?.kind === 'exact' && date.min !== null && date.min === date.max ? date.min : undefined
}
/** « , à 68 ans ». Rien si l'une des deux dates est imprécise, ou si elles se contredisent. */
function ageAt(birth: EventDetails | undefined, death: EventDetails): string {
  const [from, to] = [dayOf(birth), dayOf(death)]
  if (from === undefined || to === undefined || to < from) return ''
  const years = completedYears(from, to)
  if (years > 120) return ''
  return years === 0 ? ', avant son premier anniversaire' : `, à ${years} ${years === 1 ? 'an' : 'ans'}`
}

class Teller {
  readonly #tools: StoryTools

  constructor(tools: StoryTools) {
    this.#tools = tools
  }

  /** « le 3 octobre 1859 à Testigny ». Vide s'il n'y a rien à dire, ou rien de coché. */
  whenWhere({ date, datePhrase, place }: EventDetails): string {
    const { has, places } = this.#tools
    return [
      has('dates') && date && whenText(date), has('dates') && datePhrase && `(${datePhrase})`,
      has('places') && place && places.tell(place),
    ].filter(Boolean).join(' ')
  }
  /** Témoins, cause, adresse et âge : une courte phrase chacun. */
  details(event: EventDetails, hasAge = false): string[] {
    const { has, associate } = this.#tools
    const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ', ')
    return [
      ...event.associates.map(associate),
      event.cause && `Cause : ${event.cause}`,
      event.address && has('places') && `Adresse : ${oneLine(event.address)}`,
      event.age && !hasAge && has('dates') && `Âge indiqué : ${formatAge(event.age)}`,
    ].flatMap((text) => (text ? [closed(text)] : []))
  }
  sentence(event: EventDetails, text: string, hasAge = false): PrintedNote {
    return { text: breakable([closed(text), ...this.details(event, hasAge)].join(' ')), refs: this.#tools.refsOf(event) }
  }
  /** « Recensement : 1881, Bourg-Fictif. » undefined si rien n'est coché. */
  plain(event: EventDetails): PrintedNote | undefined {
    const { has } = this.#tools
    const said = [
      event.value, has('dates') && event.date && formatDate(event.date), has('dates') && event.datePhrase, has('places') && event.place,
    ].filter(Boolean).join(', ')
    // Un événement sans date ni lieu a quand même eu lieu. Il ne disparaît que si c'est l'utilisateur qui a tout décoché.
    if (!said && (event.date || event.datePhrase || event.place) && this.details(event).length === 0) return undefined
    return this.sentence(event, `${event.label}${event.isOther ? ' (autre version)' : ''}${said ? ` : ${said}` : ''}`)
  }
  /** Phrase toute faite, ou l'aveu que rien n'est connu. undefined si l'utilisateur a décoché ce qui l'était. */
  told(event: EventDetails, start: string, unknown?: string, end = ''): PrintedNote | undefined {
    const when = this.whenWhere(event)
    if (when) return this.sentence(event, `${start} ${when}${end}`, end !== '')
    const isBare = !event.date && !event.datePhrase && !event.place
    if (isBare && unknown && this.#tools.has('dates') && this.#tools.has('places')) return this.sentence(event, unknown)
    const [first, ...rest] = this.details(event)
    return first ? { text: breakable([`${event.label}.`, first, ...rest].join(' ')), refs: this.#tools.refsOf(event) } : undefined
  }
}

const closed = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`)

const LAST_TAGS = ['DEAT', 'BURI', 'CREM', 'PROB']
/** Un métier sans date se range en dernier dans une fiche. Dans un récit, il vient avant la mort. */
function lifeOrder(events: readonly EventDetails[]): EventDetails[] {
  const end = events.findIndex(({ tag }) => LAST_TAGS.includes(tag))
  if (end < 0) return [...events]
  const after = events.slice(end)
  const isVague = ({ tag, date }: EventDetails) => date === undefined && !LAST_TAGS.includes(tag)
  return [...events.slice(0, end), ...after.filter(isVague), ...after.filter((event) => !isVague(event))]
}

/** Vie d'une personne, événement par événement. Les notes n'y sont pas. */
export function tellLife(person: CompactPerson, events: readonly EventDetails[], tools: StoryTools): PrintedNote[] {
  const teller = new Teller(tools)
  const given = person.given.trim() || displayName(person)
  const pronoun = person.sex === 'M' ? 'Il' : person.sex === 'F' ? 'Elle' : given
  let isNamed = false
  /** Le prénom la première fois, puis « il » ou « elle ». */
  const who = (verb: string) => {
    const subject = isNamed ? pronoun : given
    return `${subject} ${verb}`
  }
  const birth = events.find(({ tag, isOther }) => tag === 'BIRT' && !isOther)
  const jobs = tools.has('jobs') ? events.filter(({ tag, value }) => tag === 'OCCU' && value) : []
  const tellJobs = (): PrintedNote => {
    const list = jobs.map((job) => {
      const value = job.value!
      // « Meunier » perd sa majuscule, pas « SNCF ».
      const text = /^\p{Lu}\p{Ll}/u.test(value) ? lowerFirst(value) : value
      return [text, teller.whenWhere(job)].filter(Boolean).join(' ')
    })
    const start = list.length === 1 ? 'On lui connaît un métier' : 'On lui connaît plusieurs métiers'
    return {
      text: breakable([closed(`${start} : ${list.join(jobs.some(({ value }) => value!.includes(',')) ? ' ; ' : ', ')}`), ...jobs.flatMap((job) => teller.details(job))].join(' ')),
      refs: [...new Set(jobs.flatMap(tools.refsOf))].sort((a, b) => a - b),
    }
  }

  const tell = (event: EventDetails): PrintedNote | undefined => {
    const { tag, isOther, familyId, value, place } = event
    if (tag === 'OCCU' && value) return event === jobs[0] ? tellJobs() : undefined
    if (tag === 'OCCU' && !tools.has('jobs')) return undefined
    if (isOther || value) return teller.plain(event)
    if (tag === 'BIRT') return teller.told(event, who('naît'), 'La date et le lieu de sa naissance restent inconnus')
    if (tag === 'DEAT') {
      const age = tools.has('dates') ? ageAt(birth, event) : ''
      return teller.told(event, who('meurt'), 'La date et le lieu de son décès restent inconnus', age)
    }
    if (SENTENCES[tag]) return teller.told(event, SENTENCES[tag]) ?? teller.plain(event)
    if (tag === 'MARR') {
      const partners = familyId === undefined ? '' : tools.partnersOf(familyId)
      return teller.sentence(event, [who('se marie'), partners && `avec ${partners}`, teller.whenWhere(event)].filter(Boolean).join(' '))
    }
    if (tag === 'RESI' && place && tools.has('places')) {
      const where = tools.places.tell(place)
      if (where.startsWith('(')) return teller.plain(event)
      const when = tools.has('dates') ? [event.date && whenText(event.date), event.datePhrase && `(${event.datePhrase})`] : []
      return teller.sentence(event, [who('habite'), where, ...when].filter(Boolean).join(' '))
    }
    const said = teller.plain(event)
    // Une union racontée ailleurs que chez le couple dit avec qui.
    const partners = said && familyId !== undefined ? tools.partnersOf(familyId) : ''
    return said && partners ? { ...said, text: breakable(`${said.text} Avec ${partners}.`) } : said
  }
  return lifeOrder(events).flatMap((event) => {
    const told = tell(event)
    if (told?.text.startsWith(`${given} `)) isNamed = true
    return told ? [told] : []
  })
}

/** Événements d'une union. `isCouple` : les deux conjoints sont connus. */
export function tellCouple(events: readonly EventDetails[], { isCouple, isUnmarried }: { isCouple: boolean; isUnmarried?: true | undefined }, tools: StoryTools): PrintedNote[] {
  const teller = new Teller(tools)
  const own = (text: string) => (isCouple ? text : text.replace(/^Leur /, 'Son ').replace(/^Leurs /, 'Ses '))
  const told = events.flatMap((event) => {
    const { tag, isOther, value } = event
    const start = isOther || value ? undefined : COUPLE_SENTENCES[tag]
    if (!start) return teller.plain(event) ?? []
    const unknown = tag === 'MARR' ? `La date et le lieu de ${isCouple ? 'leur' : 'son'} mariage restent inconnus` : undefined
    return teller.told(event, own(start), unknown) ?? (tag === 'MARR' ? [] : (teller.plain(event) ?? []))
  })
  if (isUnmarried && !events.some(({ tag }) => tag === 'MARR')) told.push({ text: 'Le fichier précise qu’il n’y a pas eu de mariage.', refs: [] })
  return told
}
