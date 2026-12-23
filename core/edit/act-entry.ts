import {
  actTitle, blankAct, isCoupleAct, isRanks, otherEvent, planEvent, readAct, readActFields, writeAct, ACT_TAGS, type ActFields, type EventPlan,
} from './acts.ts'
import {
  applyEdit, cite, EditError, isFields, isRank, QUALITIES, readEditable, readLine, readList, rebuild, setText, structure, type EventInput, type Fields,
} from './edit.ts'
import { childOf, VOID_POINTER, type GedcomStructure } from '../gedcom/model.ts'
import { LIFE_TAG } from '../tree/life-signs.ts'
import { newPhotoRecord } from './photos.ts'
import {
  blankEvent, Draft, isBlank, link, nameOf, readDatedPlace, readWho, type DatedPlace, type RecordDraft, type RecordStore, type Who,
} from './relatives.ts'
import { searchKey } from '../text/text.ts'

/** Saisie d'un acte et de tout ce qu'il dit, en un seul changement. */

/** Rôles proposés pour une personne citée. */
export const CITED_ROLES = ['father', 'mother', 'spouse', 'witness', 'godfather', 'godmother', 'declarant', 'officiant', 'other'] as const
export type CitedRole = (typeof CITED_ROLES)[number]
/** Ce que l'acte dit d'elle. Vide s'il ne le dit pas. */
export type Life = '' | 'alive' | 'dead'

export interface CitedPerson {
  /** Quelqu'un de l'arbre, une nouvelle fiche, ou seulement un nom recopié. */
  who: Who | { name: string }
  role: CitedRole
  /** Rang de la personne concernée dont elle est le père, la mère ou le conjoint. */
  of: number
  life: Life
  job: string
  /** Rôle en toutes lettres, pour « other ». */
  words: string
}
export interface ActEntry {
  /** Acte déjà dans l'arbre, null pour un nouveau. */
  actId: number | null
  fields: ActFields
  event: EventPlan & DatedPlace & { tag: string; type: string }
  /** Naissance donnée par un baptême, décès donné par une sépulture. */
  other: DatedPlace
  /** Une personne, ou les deux époux. */
  people: { who: Who; job: string }[]
  /** Union que l'acte concerne, si elle est connue. */
  familyId: number | null
  cited: CitedPerson[]
  quality: string
}
export type ActEdit =
  /** Images déposées, à compléter plus tard. */
  | { kind: 'deposit'; title: string }
  | { kind: 'enter'; entry: ActEntry }
  /** `removed` : images à retirer de l'acte. */
  | { kind: 'update'; actId: number; fields: ActFields; removed: number[] }
  | { kind: 'delete'; actId: number }

export interface ActStore extends RecordStore {
  repositories: () => { xref: string; name: string }[]
}
export interface ActChange {
  records: RecordDraft[]
  actId: number
}

const ROLE_TAGS: Record<CitedRole, readonly [role: string, words?: string]> = {
  father: ['FATH'], mother: ['MOTH'], spouse: ['SPOU'], witness: ['WITN'], godfather: ['GODP', 'parrain'], godmother: ['GODP', 'marraine'],
  declarant: ['OTHER', 'déclarant'], officiant: ['OFFICIATOR'], other: ['OTHER'],
}
const PARENT_SEX: Partial<Record<CitedRole, string>> = { father: 'M', mother: 'F' }

const repositoryName = (repository: GedcomStructure | undefined) => (repository && childOf(repository, 'NAME')?.payload?.trim()) ?? ''

class ActDraft extends Draft {
  readonly #store: ActStore

  constructor(store: ActStore) {
    super(store)
    this.#store = store
  }

  fieldsOf(actId: number): ActFields {
    return readAct(this.get(actId, 'SOUR'), (xref) => {
      const id = this.idOf(xref)
      return id === undefined ? undefined : repositoryName(this.record(id)) || undefined
    })
  }

  #repositoryOf(name: string): string {
    const key = searchKey(name)
    const known = this.#store.repositories().find((one) => searchKey(one.name) === key)
    if (known) return known.xref
    const id = this.create('REPO', (xref) => ({ ...structure('REPO', undefined, [structure('NAME', name)]), xref }))
    return this.xref(id, 'REPO')
  }

  createAct(fields: ActFields): number {
    const id = this.create('SOUR', (xref) => ({ ...structure('SOUR'), xref }))
    this.set(id, writeAct(this.get(id, 'SOUR'), blankAct(), fields, (name) => this.#repositoryOf(name)))
    return id
  }

  updateAct(id: number, fields: ActFields) {
    this.set(id, writeAct(this.get(id, 'SOUR'), this.fieldsOf(id), fields, (name) => this.#repositoryOf(name)))
  }

  addImages(actId: number, names: readonly string[]) {
    for (const name of names) {
      const image = this.create('OBJE', (xref) => newPhotoRecord(xref, name))
      this.set(actId, rebuild(this.get(actId, 'SOUR'), new Map(), [link('OBJE', this.xref(image, 'OBJE'))]))
    }
  }

  /** Une image ajoutée dans l'application disparaît avec son acte, sauf si une autre fiche la montre. Celle d'un fichier importé reste en base. */
  #dropImage(actXref: number, pointer: string) {
    const photo = this.#store.photoOf(pointer)
    if (photo !== undefined && this.citing(pointer).every((one) => one === actXref)) this.set(photo, null)
  }

  removeImage(actId: number, imageId: number) {
    const act = this.get(actId, 'SOUR')
    const pointer = this.record(imageId)?.xref
    const at = act.children.findIndex((child) => child.tag === 'OBJE' && child.pointer !== undefined && child.pointer === pointer)
    if (at < 0) throw new EditError('Cette image n’est plus dans cet acte.')
    this.set(actId, rebuild(act, new Map([[at, null]])))
    this.#dropImage(actId, pointer!)
  }

  deleteAct(actId: number) {
    const act = this.get(actId, 'SOUR')
    const xref = this.xref(actId, 'SOUR')
    for (const id of this.citing(xref)) {
      const record = id === actId ? undefined : this.record(id)
      if (record) this.set(id, withoutSource(record, xref))
    }
    for (const { tag, pointer } of act.children) if (tag === 'OBJE' && pointer !== undefined) this.#dropImage(actId, pointer)
    this.set(actId, null)
  }

  /** Relie un parent cité, s'il ne l'est pas encore. */
  linkParent(childId: number, parentId: number) {
    if (this.parentsOf(childId).has(parentId)) return
    const open = this.familiesOf(childId, 'child').find((family) => {
      const partners = this.members(family, 'partner')
      const sex = this.sexOf(parentId)
      return partners.length < 2 && partners.every((one) => sex === '' || this.sexOf(one) !== sex)
    })
    if (open !== undefined) {
      this.joinParent(open, parentId)
      return
    }
    if (this.parentsOf(childId).size > 0) {
      const [parent, child] = [nameOf(this.get(parentId, 'INDI')), nameOf(this.get(childId, 'INDI'))]
      throw new EditError(`${child} a déjà un autre parent dans l’arbre à la place de ${parent}. Choisis ce parent, ou cite cette personne avec le rôle « Autre ».`)
    }
    const family = this.newFamily()
    this.addPartner(family, parentId)
    this.addChild(family, childId, 'birth')
  }

  linkSpouse(personId: number, spouseId: number) {
    const known = this.familiesOf(personId, 'partner').some((family) => this.members(family, 'partner').includes(spouseId))
    if (!known) this.coupleOf([personId, spouseId])
  }

  /** Union de ces personnes, créée au besoin. */
  coupleOf(people: readonly number[], familyId: number | null = null): number {
    const [first, second] = people
    const known = familyId ?? (second === undefined ? undefined : this.familiesOf(first!, 'partner').find((family) => {
      const partners = this.members(family, 'partner')
      return partners.length === 2 && partners.includes(second)
    }))
    const family = known ?? this.newFamily()
    const partners = this.members(family, 'partner')
    if (familyId !== null && !people.some((one) => partners.includes(one))) throw new EditError('Cette union n’est plus celle de ces personnes.')
    for (const one of people) if (!partners.includes(one)) this.addPartner(family, one)
    return family
  }

  /** Familles d'une personne, liens de ce changement compris. */
  familiesOf(personId: number, role: 'partner' | 'child'): number[] {
    const tag = role === 'child' ? 'FAMC' : 'FAMS'
    const drafted = this.get(personId, 'INDI').children.flatMap((child) => (child.tag === tag && child.pointer !== undefined ? (this.idOf(child.pointer) ?? []) : []))
    const known = this.#store.familiesOf(personId).flatMap((family) => (family.role === role ? [family.id] : []))
    return [...new Set([...known, ...drafted])].filter((family) => this.record(family)?.tag === 'FAM' && this.members(family, role).includes(personId))
  }

  sexOf(personId: number): string {
    return childOf(this.get(personId, 'INDI'), 'SEX')?.payload ?? ''
  }

  /** Ajoute ou complète un événement, puis rend son rang. */
  saveEvent(recordId: number, kind: 'INDI' | 'FAM', plan: EventPlan, tag: string, type: string, { date, place }: DatedPlace): number {
    const record = this.get(recordId, kind)
    if (plan.at === null) {
      const next = applyEdit(record, { kind: 'event', at: null, event: { ...blankEvent(tag, { date, place }), type } })
      this.set(recordId, next)
      return next.children.findLastIndex((child) => child.tag === tag)
    }
    const { at } = plan
    const input = readEditable(record).events.find((one) => one.at === at)?.input
    if (input?.tag !== tag) throw new EditError('Cet événement n’existe plus.')
    if (plan.mode === 'cite') return at
    const corrected: EventInput = { ...input, date: date || input.date, place: place || input.place }
    this.set(recordId, applyEdit(record, { kind: 'event', at, event: corrected }))
    return at
  }

  change(recordId: number, kind: 'INDI' | 'FAM', at: number, edit: (event: GedcomStructure) => GedcomStructure) {
    const record = this.get(recordId, kind)
    this.set(recordId, rebuild(record, new Map([[at, edit(record.children[at]!)]])))
  }

  /** Métier que donne l'acte. S'il est déjà connu, l'acte le confirme. */
  addJob(personId: number, job: string, dated: DatedPlace, source: string, quality: string) {
    if (job === '') return
    const person = this.get(personId, 'INDI')
    const known = person.children.findIndex(({ tag, payload }) => tag === 'OCCU' && searchKey(payload ?? '') === searchKey(job))
    if (known < 0) {
      const next = applyEdit(person, { kind: 'event', at: null, event: { ...blankEvent('OCCU', dated), value: job } })
      this.set(personId, next)
    }
    const at = known < 0 ? this.get(personId, 'INDI').children.findLastIndex(({ tag }) => tag === 'OCCU') : known
    this.change(personId, 'INDI', at, (event) => cite(event, source, quality))
  }
}

/** Retire, à tout niveau, les citations d'une source. */
function withoutSource(parent: GedcomStructure, xref: string): GedcomStructure {
  let isChanged = false
  const children = parent.children.flatMap((child) => {
    if (child.tag === 'SOUR' && child.pointer === xref) {
      isChanged = true
      return []
    }
    const next = withoutSource(child, xref)
    isChanged ||= next !== child
    return [next]
  })
  return isChanged ? { ...parent, children } : parent
}

/** Note qu'une personne est citée par l'événement, avec son rôle. Une citation déjà là est complétée. */
function associate(event: GedcomStructure, xref: string | undefined, name: string, role: string, words: string, life: Life): GedcomStructure {
  const isSame = (child: GedcomStructure) => {
    const own = childOf(child, 'ROLE')
    if (child.tag !== 'ASSO' || own?.payload !== role) return false
    return xref === undefined ? childOf(child, 'PHRASE')?.payload === name : child.pointer === xref && (words === '' || (childOf(own, 'PHRASE')?.payload ?? words) === words)
  }
  const code = life === '' ? '' : life === 'alive' ? 'ALIVE' : 'DEAD'
  const at = event.children.findIndex(isSame)
  if (at >= 0) return code === '' ? event : rebuild(event, new Map([[at, setText(event.children[at]!, LIFE_TAG, code)]]))
  return rebuild(event, new Map(), [link('ASSO', xref ?? VOID_POINTER, [
    ...(xref === undefined ? [structure('PHRASE', name)] : []),
    structure('ROLE', role, words === '' ? [] : [structure('PHRASE', words)]),
    ...(code === '' ? [] : [structure(LIFE_TAG, code)]),
  ])])
}

function enter(draft: ActDraft, { actId, fields, event, other, people, familyId, cited, quality }: ActEntry): number {
  const isCouple = isCoupleAct(event.tag)
  if (people.length === 0 || people.length > (isCouple ? 2 : 1)) throw new EditError('Choisis la personne que l’acte concerne.')
  const known = [...people.map(({ who }) => who), ...cited.flatMap(({ who }) => ('name' in who ? [] : [who]))].flatMap((who) => ('id' in who ? [who.id] : []))
  const principals = people.flatMap(({ who }) => ('id' in who ? [who.id] : []))
  if (principals.some((id) => known.filter((one) => one === id).length > 1)) throw new EditError('La même personne ne peut pas être à la fois celle que l’acte concerne et une personne citée.')
  if (cited.some(({ of }) => of >= people.length)) throw new EditError('Une personne citée n’est reliée à personne.')

  const ids = people.map(({ who }) => draft.person(who))
  // Le mariage relie les époux même si l'un d'eux seul était dans l'arbre.
  const [target, kind] = isCouple ? [draft.coupleOf(ids, familyId), 'FAM'] as const : [ids[0]!, 'INDI'] as const

  const title = fields.title || actTitle(event, ids.map((id) => nameOf(draft.get(id, 'INDI'))))
  const act = actId ?? draft.createAct({ ...fields, title })
  if (actId !== null) draft.updateAct(actId, { ...fields, title })
  const source = draft.xref(act, 'SOUR')
  const dated = { date: event.date, place: event.place }

  const at = draft.saveEvent(target, kind, event, event.tag, event.type, dated)
  draft.change(target, kind, at, (one) => cite(one, source, quality))
  const second = otherEvent(event.tag)
  if (second && !isBlank(other)) {
    const events = readEditable(draft.get(target, 'INDI')).events
    const plan = planEvent(events, { tag: second, type: '', date: other.date })
    // Le lieu connu reste : l'acte en donne souvent un moins précis.
    const place = events.find((one) => one.at === plan.at)?.input.place || other.place
    const rank = draft.saveEvent(target, 'INDI', plan, second, '', { date: other.date, place })
    draft.change(target, 'INDI', rank, (one) => cite(one, source, quality))
  }

  // Les rangs des événements ont pu bouger : l'événement de l'acte se retrouve par la citation qu'il vient de recevoir.
  const eventRank = () => draft.get(target, kind).children.findIndex(({ tag, children }) => tag === event.tag && children.some((one) => one.tag === 'SOUR' && one.pointer === source))
  for (const { who, role, of, life, job, words } of cited) {
    const principal = ids[of]!
    let id: number | undefined
    if (!('name' in who)) {
      const sex = PARENT_SEX[role]
      id = draft.person('person' in who && sex && who.person.sex === '' ? { person: { ...who.person, sex } } : who)
      if (role === 'father' || role === 'mother') draft.linkParent(principal, id)
      else if (role === 'spouse') draft.linkSpouse(principal, id)
    } else if (who.name === '') throw new EditError('Donne le nom de chaque personne citée.')
    const [tag, usual = ''] = ROLE_TAGS[role]
    const sex = draft.sexOf(principal)
    const side = isCouple && PARENT_SEX[role] ? `${role === 'father' ? 'père' : 'mère'} ${sex === 'F' ? 'de l’épouse' : sex === 'M' ? 'de l’époux' : 'd’un des époux'}` : usual
    // Un déclarant s'est présenté lui-même.
    const state = life === '' && role === 'declarant' ? 'alive' : life
    draft.change(target, kind, eventRank(), (one) => associate(one, id === undefined ? undefined : draft.xref(id, 'INDI'), 'name' in who ? who.name : '', tag, words || side, state))
    // « En son vivant cultivateur » : la date de l'acte n'est pas celle du métier d'un défunt.
    if (id !== undefined) draft.addJob(id, job, life === 'dead' ? { date: '', place: '' } : dated, source, quality)
  }
  for (const [rank, { job }] of people.entries()) draft.addJob(ids[rank]!, job, ['DEAT', 'BURI'].includes(event.tag) ? { date: '', place: '' } : dated, source, quality)
  return act
}

/** Fiches à écrire. `images` : fichiers déjà rangés avec les photos. Lève une EditError si le changement n'est pas possible. */
export function applyActEdit(store: ActStore, edit: ActEdit, images: readonly string[]): ActChange {
  const draft = new ActDraft(store)
  let actId: number
  if (edit.kind === 'deposit') {
    if (images.length === 0) throw new EditError('Choisis au moins une image.')
    actId = draft.createAct({ ...blankAct(), title: edit.title || 'Acte à compléter' })
  } else if (edit.kind === 'enter') actId = enter(draft, edit.entry)
  else {
    ({ actId } = edit)
    if (edit.kind === 'delete') {
      draft.deleteAct(actId)
      return { records: draft.changes(), actId }
    }
    if (edit.fields.title === '') throw new EditError('Donne un titre à cet acte.')
    draft.updateAct(actId, edit.fields)
    for (const id of edit.removed) draft.removeImage(actId, id)
  }
  draft.addImages(actId, images)
  return { records: draft.changes(), actId }
}

/** Ajoute un acte, ou change ses champs. `images` : fichiers déjà rangés avec les photos, à y joindre. */
export function applyActFields(store: ActStore, actId: number | null, fields: ActFields, images: readonly string[] = []): ActChange {
  if (fields.title === '') throw new EditError('Donne un titre à cet acte.')
  const draft = new ActDraft(store)
  if (actId !== null) draft.updateAct(actId, fields)
  const id = actId ?? draft.createAct(fields)
  draft.addImages(id, images)
  return { records: draft.changes(), actId: id }
}

/** Champs d'un acte de l'arbre. Lève une EditError s'il n'y est plus. */
export const actFieldsOf = (store: ActStore, actId: number): ActFields => new ActDraft(store).fieldsOf(actId)

// Lecture d'une demande venue du navigateur.

function readCited(value: Fields): CitedPerson | undefined {
  const role = CITED_ROLES.find((one) => one === value.role)
  const life = (['', 'alive', 'dead'] as const).find((one) => one === value.life)
  const [job, words] = [readLine(value.job), readLine(value.words)]
  const name = isFields(value.who) ? readLine(value.who.name) : undefined
  const who = name === undefined ? readWho(value.who) : { name }
  return who && role && life !== undefined && job !== undefined && words !== undefined && isRank(value.of) ? { who, role, of: value.of, life, job, words } : undefined
}

function readEntry(value: unknown): ActEntry | undefined {
  if (!isFields(value) || !isFields(value.event)) return undefined
  const { actId, familyId, event: own } = value
  const [fields, dated, other] = [readActFields(value.fields), readDatedPlace(own), readDatedPlace(value.other)]
  const [tag, type, quality] = [ACT_TAGS.find((one) => one === own.tag), readLine(own.type), readLine(value.quality)]
  // Les listes n'ont pas de rang d'origine : tout y est nouveau.
  const people = readList(value.people, (one) => {
    const [who, job] = [readWho(one.who), readLine(one.job)]
    return who && job !== undefined ? { who, job } : undefined
  })
  const cited = readList(value.cited, readCited)
  const isKnown = (id: unknown): id is number | null => id === null || isRank(id)
  if (!isKnown(actId) || !isKnown(familyId) || !isKnown(own.at) || (own.mode !== 'cite' && own.mode !== 'correct')) return undefined
  if (!fields || !dated || !other || !tag || type === undefined || quality === undefined || !people || !cited) return undefined
  if (quality !== '' && !(QUALITIES as readonly string[]).includes(quality)) return undefined
  return { actId, familyId, fields, other, people, cited, quality, event: { tag, type, ...dated, at: own.at, mode: own.mode } }
}

/** undefined si la demande n'a pas la bonne forme. */
export function readActEdit(value: unknown): ActEdit | undefined {
  if (!isFields(value)) return undefined
  const { kind, actId, removed } = value
  if (kind === 'deposit') {
    const title = readLine(value.title)
    return title === undefined ? undefined : { kind, title }
  }
  if (kind === 'enter') {
    const entry = readEntry(value.entry)
    return entry && { kind, entry }
  }
  if (!isRank(actId)) return undefined
  if (kind === 'delete') return { kind, actId }
  const fields = readActFields(value.fields)
  return kind === 'update' && fields && isRanks(removed) ? { kind, actId, fields, removed } : undefined
}
