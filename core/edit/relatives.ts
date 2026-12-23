import {
  applyEdit, EditError, isFields, isRank, readLine, rebuild, SEXES, structure, type EventInput,
} from './edit.ts'
import { pedigreeOf } from '../gedcom/family-links.ts'
import { childOf, VOID_POINTER, type GedcomStructure } from '../gedcom/model.ts'
import { readName, readRecord } from '../gedcom/project.ts'
import { displayName, UNNAMED } from '../text/names.ts'

/**
 * Ajouter, relier, détacher et supprimer des personnes. Un lien de famille est toujours écrit des deux côtés, comme le
 * demande la norme : HUSB, WIFE ou CHIL dans la famille, FAMS ou FAMC dans la fiche de la personne.
 */

/** Natures de filiation proposées. */
export const PEDIGREE_CHOICES = ['birth', 'recognized', 'adopted', 'uncertain'] as const
export type PedigreeChoice = (typeof PEDIGREE_CHOICES)[number]

export interface DatedPlace {
  /** En français, comme pour tout événement. */
  date: string
  place: string
}
export interface NewPerson {
  given: string
  surname: string
  sex: string
  birth: DatedPlace
  isDead: boolean
  /** Lu seulement si la personne est décédée. */
  death: DatedPlace
}
/** Quelqu'un de l'arbre, ou une nouvelle fiche. */
export type Who = { id: number } | { person: NewPerson }

/** `familyId` : la famille à compléter, null pour en commencer une. */
export type RelativeEdit =
  | { kind: 'person'; who: Who }
  | { kind: 'parent' | 'child' | 'sibling'; of: number; familyId: number | null; who: Who; pedigree: PedigreeChoice }
  | { kind: 'partner'; of: number; familyId: number | null; who: Who; marriage: DatedPlace }
  | { kind: 'pedigree'; personId: number; familyId: number; pedigree: PedigreeChoice }
  | { kind: 'unlink'; personId: number; familyId: number; role: 'partner' | 'child' }
  | { kind: 'delete'; personId: number }

/** Enregistrements que l'application sait créer. */
export type RecordKind = 'INDI' | 'FAM' | 'OBJE' | 'SOUR' | 'REPO'

/** Accès aux fiches de l'arbre, tel qu'il est avant le changement. */
export interface RecordStore {
  read: (id: number) => GedcomStructure | undefined
  /** Première fiche qui porte cet identifiant : c'est elle que vise un lien. */
  idOf: (xref: string) => number | undefined
  /** Numéro et identifiant libres, pour une nouvelle fiche. Une copie peut en créer de toute sorte. */
  reserve: (kind: string) => { id: number; xref: string }
  /** Identifiant libre pour une fiche qui n'en a pas, ou qui partage le sien. */
  freeXref: (kind: string, id: number) => string
  members: (familyId: number) => { id: number; role: 'partner' | 'child' }[]
  familiesOf: (personId: number) => { id: number; role: 'partner' | 'child' }[]
  /** Fiches qui visent cet identifiant, à tout niveau. */
  citing: (xref: string) => number[]
  /** Enregistrement d'une photo ajoutée dans l'application. undefined pour une image importée. */
  photoOf: (xref: string) => number | undefined
  /** Son nom ne doit pas passer dans la fiche d'un autre. */
  isLiving: (personId: number) => boolean
}

/** `before` est null pour une fiche créée, `after` pour une fiche supprimée. */
export interface RecordDraft {
  recordId: number
  before: GedcomStructure | null
  after: GedcomStructure | null
}
export interface RelativeChange {
  records: RecordDraft[]
  /** Personne ajoutée ou reliée. */
  personId: number | null
}

/** Refus dont le message nomme quelqu'un. `plain` dit la même chose sans le nommer. */
export class LoopError extends EditError {
  readonly plain = 'Impossible : une personne serait son propre ancêtre.'
}

type Role = 'partner' | 'child'
const PARTNER_TAGS = ['HUSB', 'WIFE']
const MEMBER_TAGS = [...PARTNER_TAGS, 'CHIL']
const FAMILY_LINKS = new Set([...MEMBER_TAGS, 'FAMC', 'FAMS'])
export const isRole = ({ tag, pointer }: GedcomStructure, role: Role) => pointer !== undefined && pointer !== VOID_POINTER && (role === 'child' ? tag === 'CHIL' : PARTNER_TAGS.includes(tag))
/** Ce qu'une famille peut perdre sans que l'on perde une information. */
export const EMPTY_FAMILY_TAGS = new Set([...MEMBER_TAGS, 'CHAN', 'CREA', 'UID', 'REFN', 'EXID'])

export const link = (tag: string, pointer: string, children: GedcomStructure[] = []): GedcomStructure => ({ ...structure(tag, undefined, children), pointer })
const insertAt = (parent: GedcomStructure, at: number, child: GedcomStructure) => ({ ...parent, children: parent.children.toSpliced(at < 0 ? parent.children.length : at, 0, child) })
const without = (parent: GedcomStructure, isOut: (child: GedcomStructure) => boolean): GedcomStructure =>
  (parent.children.some(isOut) ? { ...parent, children: parent.children.filter((child) => !isOut(child)) } : parent)

export const nameOf = (person: GedcomStructure) => {
  const name = childOf(person, 'NAME')
  return name ? displayName(readName(name)) : UNNAMED
}

/** Écrit la nature d'une filiation. Le reste du lien, ses notes par exemple, reste en place. */
function withPedigree(famc: GedcomStructure, pedigree: PedigreeChoice): GedcomStructure {
  // « Prouvé » reste vrai, sauf pour une filiation mise en doute.
  const bare = without(famc, ({ tag, payload }) => tag === 'PEDI' || (tag === 'STAT' && (payload !== 'PROVEN' || pedigree === 'uncertain')))
  const own = {
    birth: structure('PEDI', 'BIRTH'),
    adopted: structure('PEDI', 'ADOPTED'),
    // La norme n'a pas de mot pour un enfant reconnu : elle demande « OTHER » et une phrase.
    recognized: structure('PEDI', 'OTHER', [structure('PHRASE', 'Enfant reconnu')]),
    uncertain: structure('STAT', 'CHALLENGED'),
  }[pedigree]
  return { ...bare, children: [own, ...bare.children] }
}
export const pedigreeChoice = (pedigree: string | undefined): PedigreeChoice | undefined =>
  pedigree === 'ADOPTED' ? 'adopted' : pedigree === 'RECOGNIZED' ? 'recognized' : pedigree === 'CHALLENGED' ? 'uncertain' : pedigree === undefined || pedigree === 'BIRTH' ? 'birth' : undefined

export const blankEvent = (tag: string, { date, place }: DatedPlace): EventInput => ({ tag, type: '', value: '', date, place, cause: '', notes: [] })
export const isBlank = ({ date, place }: DatedPlace) => date === '' && place === ''

function newPerson(xref: string, { given, surname, sex, birth, isDead, death }: NewPerson): GedcomStructure {
  if (given === '' && surname === '') throw new EditError('Donne au moins un prénom ou un nom de famille.')
  let person: GedcomStructure = { ...structure('INDI'), xref }
  person = applyEdit(person, { kind: 'identity', names: [{ at: null, given, surname, nickname: '', type: '' }], sex })
  if (!isBlank(birth)) person = applyEdit(person, { kind: 'event', at: null, event: blankEvent('BIRT', birth) })
  if (isDead) person = applyEdit(person, { kind: 'event', at: null, event: blankEvent('DEAT', death) })
  return person
}

/** Premier jour possible de la naissance, sinon du baptême. */
function birthOf(person: GedcomStructure): number | undefined {
  const { events } = readRecord(person)
  for (const tags of [['BIRT'], ['CHR', 'BAPM']]) {
    const found = events.find(({ tag, dateMin }) => tags.includes(tag) && dateMin !== undefined)
    if (found) return found.dateMin
  }
  return undefined
}

/** Le même lien, sans fiche au bout : un témoin ou un parrain garde son nom en toutes lettres. */
export function citeByName(link: GedcomStructure, name: string): GedcomStructure {
  if (link.tag !== 'ASSO' && link.tag !== 'ALIA') return { ...link, pointer: VOID_POINTER }
  const known = childOf(link, 'PHRASE')
  const phrase = known ? `${known.payload ?? ''} (${name})` : name
  return { ...link, pointer: VOID_POINTER, children: [structure('PHRASE', phrase), ...link.children.filter((child) => child !== known)] }
}

/** Une personne effacée reste citée en toutes lettres comme témoin, parrain… */
function forget(parent: GedcomStructure, xref: string, name: string): GedcomStructure {
  let isChanged = false
  const children = parent.children.flatMap((child): GedcomStructure[] => {
    const next = forget(child, xref, name)
    if (child.pointer !== xref) {
      isChanged ||= next !== child
      return [next]
    }
    isChanged = true
    if (parent.xref !== undefined && [...MEMBER_TAGS, 'FAMC', 'FAMS'].includes(child.tag)) return []
    return [citeByName(next, name)]
  })
  return isChanged ? { ...parent, children } : parent
}

function repoint(one: GedcomStructure, from: string, to: string): GedcomStructure {
  const children = one.children.map((child) => repoint(child, from, to))
  if (one.pointer !== from && children.every((child, rank) => child === one.children[rank])) return one
  return { ...one, ...(one.pointer === from && { pointer: to }), children }
}
/** Deux fois le même lien de famille, une fois deux fiches réunies. */
function withoutTwins(record: GedcomStructure): GedcomStructure {
  const kept = new Map<string, GedcomStructure>()
  for (const child of record.children) {
    if (!FAMILY_LINKS.has(child.tag) || child.pointer === undefined || child.pointer === VOID_POINTER) continue
    const key = `${child.tag} ${child.pointer}`
    if (child.children.length > (kept.get(key)?.children.length ?? -1)) kept.set(key, child)
  }
  const seen = new Set<string>()
  const children = record.children.flatMap((child) => {
    const key = `${child.tag} ${child.pointer}`
    if (!kept.has(key)) return [child]
    if (seen.has(key)) return []
    seen.add(key)
    return [kept.get(key)!]
  })
  return children.length === record.children.length ? record : { ...record, children }
}

const GONE: Record<RecordKind, string> = {
  INDI: 'Cette personne n’est plus dans l’arbre.', FAM: 'Cette famille n’est plus dans l’arbre.', OBJE: 'Cette image n’est plus dans l’arbre.',
  SOUR: 'Cet acte n’est plus dans l’arbre.', REPO: 'Ce dépôt n’est plus dans l’arbre.',
}

/** Changement en préparation : rien n'est écrit tant qu'il n'est pas complet. */
export class Draft {
  readonly #store: RecordStore
  readonly #records = new Map<number, RecordDraft>()
  readonly #newIds = new Map<string, number>()
  readonly #checked = new Set<number>()

  constructor(store: RecordStore) {
    this.#store = store
  }

  changes(): RecordDraft[] {
    return [...this.#records.values()].filter(({ before, after }) => before !== after)
  }

  get(id: number, kind: RecordKind): GedcomStructure {
    const draft = this.#records.get(id)
    const found = draft ? draft.after : this.#store.read(id)
    if (found?.tag !== kind) throw new EditError(GONE[kind])
    return found
  }

  set(id: number, after: GedcomStructure | null) {
    const draft = this.#records.get(id)
    this.#records.set(id, { recordId: id, before: draft ? draft.before : (this.#store.read(id) ?? null), after })
  }

  create(kind: string, build: (xref: string) => GedcomStructure): number {
    const { id, xref } = this.#store.reserve(kind)
    this.#records.set(id, { recordId: id, before: null, after: build(xref) })
    this.#newIds.set(xref, id)
    if (kind === 'FAM') this.#checked.add(id)
    return id
  }

  idOf(xref: string): number | undefined {
    return this.#newIds.get(xref) ?? this.#store.idOf(xref)
  }

  /** Identifiant qui désigne bien cette fiche. Il en faut un pour la relier. */
  xref(id: number, kind: RecordKind): string {
    const own = this.get(id, kind)
    if (own.xref !== undefined && this.idOf(own.xref) === id) return own.xref
    const xref = this.#store.freeXref(kind, id)
    this.set(id, { ...own, xref })
    this.#newIds.set(xref, id)
    return xref
  }

  /** La famille, avec tous ses liens écrits des deux côtés : un fichier peut n'en noter qu'un. */
  family(id: number): GedcomStructure {
    if (this.#checked.has(id)) return this.get(id, 'FAM')
    this.#checked.add(id)
    this.get(id, 'FAM')
    const xref = this.xref(id, 'FAM')
    for (const member of this.#store.members(id)) {
      const own = this.xref(member.id, 'INDI')
      if (!this.get(id, 'FAM').children.some((child) => child.pointer === own && isRole(child, member.role))) this.#write(id, member.id, member.role)
      const tag = member.role === 'child' ? 'FAMC' : 'FAMS'
      const person = this.get(member.id, 'INDI')
      if (!person.children.some((child) => child.tag === tag && child.pointer === xref)) this.set(member.id, rebuild(person, new Map(), [link(tag, xref)]))
    }
    return this.get(id, 'FAM')
  }

  members(familyId: number, role: Role): number[] {
    const ids = this.family(familyId).children.flatMap((child) => (isRole(child, role) ? (this.idOf(child.pointer!) ?? []) : []))
    return [...new Set(ids)]
  }

  record(id: number): GedcomStructure | undefined {
    const draft = this.#records.get(id)
    return (draft ? draft.after : this.#store.read(id)) ?? undefined
  }

  person(who: Who): number {
    if ('person' in who) return this.create('INDI', (xref) => newPerson(xref, who.person))
    this.get(who.id, 'INDI')
    return who.id
  }

  newFamily(): number {
    return this.create('FAM', (xref) => ({ ...structure('FAM'), xref }))
  }

  /** Ajoute la ligne de la famille, à sa place. */
  #write(familyId: number, personId: number, role: Role) {
    const family = this.get(familyId, 'FAM')
    const [person, xref] = [this.get(personId, 'INDI'), this.xref(personId, 'INDI')]
    const { children } = family
    const firstChild = children.findIndex(({ tag }) => tag === 'CHIL')
    if (role === 'partner') {
      const free = PARTNER_TAGS.filter((tag) => !children.some((child) => child.tag === tag && child.pointer !== VOID_POINTER))
      if (free.length === 0) throw new EditError('Cette famille a déjà deux parents ou conjoints.')
      const wished = childOf(person, 'SEX')?.payload === 'F' ? 'WIFE' : 'HUSB'
      const tag = free.includes(wished) ? wished : free[0]!
      // « @VOID@ » dit seulement qu'il est inconnu : il laisse sa place.
      const cleared = without(family, (child) => child.tag === tag)
      const before = tag === 'HUSB' ? ['WIFE', 'CHIL'] : ['CHIL']
      this.set(familyId, insertAt(cleared, cleared.children.findIndex((child) => before.includes(child.tag)), link(tag, xref)))
      return
    }
    // La norme demande l'ordre des naissances. Sans date, le nouvel enfant va à la fin.
    const birth = birthOf(person)
    const later = birth === undefined ? -1 : children.findIndex((child) => {
      const id = isRole(child, 'child') ? this.idOf(child.pointer!) : undefined
      const other = id === undefined ? undefined : birthOf(this.get(id, 'INDI'))
      return other !== undefined && other > birth
    })
    const last = firstChild < 0 ? -1 : children.findLastIndex(({ tag }) => tag === 'CHIL') + 1
    this.set(familyId, insertAt(family, later < 0 ? last : later, link('CHIL', xref)))
  }

  /** Parents d'une personne, liens de ce changement compris. Rien n'est écrit. */
  parentsOf(id: number): Set<number> {
    const drafted = (one: number, isKept: (child: GedcomStructure) => boolean) =>
      (this.#records.get(one)?.after?.children ?? []).flatMap((child) => (child.pointer !== undefined && isKept(child) ? (this.idOf(child.pointer) ?? []) : []))
    const families = new Set([
      ...this.#store.familiesOf(id).flatMap((family) => (family.role === 'child' ? [family.id] : [])),
      ...drafted(id, ({ tag }) => tag === 'FAMC'),
    ])
    return new Set([...families].flatMap((family) => [
      ...this.#store.members(family).flatMap((member) => (member.role === 'partner' ? [member.id] : [])),
      ...drafted(family, (child) => isRole(child, 'partner')),
    ]))
  }

  /** Vrai si `id` est l'une de ces personnes, ou l'un de leurs ascendants. */
  isAbove(id: number, people: readonly number[]): boolean {
    const [seen, next] = [new Set(people), [...people]]
    for (let one = next.pop(); one !== undefined; one = next.pop()) {
      if (one === id) return true
      for (const parent of this.parentsOf(one)) {
        if (seen.has(parent)) continue
        seen.add(parent)
        next.push(parent)
      }
    }
    return false
  }

  refuseLoop(parents: readonly number[], children: readonly number[]) {
    const child = children.find((one) => this.isAbove(one, parents))
    if (child !== undefined) throw new LoopError(`Impossible : ${nameOf(this.get(child, 'INDI'))} serait son propre ancêtre.`)
  }

  addPartner(familyId: number, personId: number) {
    const [partners, children] = [this.members(familyId, 'partner'), this.members(familyId, 'child')]
    if (partners.includes(personId)) throw new EditError('Cette personne est déjà dans cette famille.')
    this.refuseLoop([personId], children)
    this.#write(familyId, personId, 'partner')
    this.set(personId, rebuild(this.get(personId, 'INDI'), new Map(), [link('FAMS', this.xref(familyId, 'FAM'))]))
  }

  addChild(familyId: number, personId: number, pedigree: PedigreeChoice) {
    if (this.members(familyId, 'child').includes(personId)) throw new EditError('Cette personne est déjà dans cette famille.')
    this.refuseLoop(this.members(familyId, 'partner'), [personId])
    this.#write(familyId, personId, 'child')
    this.set(personId, rebuild(this.get(personId, 'INDI'), new Map(), [withPedigree(link('FAMC', this.xref(familyId, 'FAM')), pedigree)]))
  }

  /** Union déjà connue de ces deux personnes. */
  unionOf(one: number, other: number, except: number): number | undefined {
    return this.#store.familiesOf(one).find(({ id, role }) =>
      id !== except && role === 'partner' && this.members(id, 'partner').length === 2 && this.members(id, 'partner').includes(other))?.id
  }

  /** Passe les enfants d'une famille dans une autre, avec la nature de leur filiation. */
  moveChildren(from: number, to: number) {
    const [old, xref] = [this.xref(from, 'FAM'), this.xref(to, 'FAM')]
    const [children, known] = [this.members(from, 'child'), this.members(to, 'child')]
    this.refuseLoop(this.members(to, 'partner'), children)
    for (const child of children) {
      if (!known.includes(child)) this.#write(to, child, 'child')
      const person = this.get(child, 'INDI')
      const moved = person.children.map((one) => (one.tag === 'FAMC' && one.pointer === old ? { ...one, pointer: xref } : one))
      this.set(child, { ...person, children: known.includes(child) ? person.children.filter((one) => one.tag !== 'FAMC' || one.pointer !== old) : moved })
    }
    this.set(from, without(this.get(from, 'FAM'), ({ tag }) => tag === 'CHIL'))
    this.tidy(from)
  }

  /** Tout ce qui cite `from` cite `to`. Un lien de famille ne s'écrit qu'une fois : le plus détaillé reste. */
  redirect(from: string, to: string) {
    const drafted = [...this.#records].flatMap(([id, { after }]) => (after ? [id] : []))
    for (const id of new Set([...this.#store.citing(from), ...drafted])) {
      const record = this.record(id)
      const next = record && withoutTwins(repoint(record, from, to))
      if (next && next !== record) this.set(id, next)
    }
  }

  /** Fait entrer une famille dans une autre, dont les conjoints sont déjà les siens. Ses informations y sont déjà. */
  absorb(from: number, to: number) {
    const known = new Set(this.members(to, 'child'))
    for (const child of this.members(from, 'child')) if (!known.has(child)) this.#write(to, child, 'child')
    const [old, xref] = [this.xref(from, 'FAM'), this.xref(to, 'FAM')]
    this.set(from, null)
    this.redirect(old, xref)
  }

  /** Donne un parent à une famille. Si les deux parents forment déjà un couple dans l'arbre, ses enfants rejoignent cette union. */
  joinParent(familyId: number, parentId: number) {
    const [other, ...more] = this.members(familyId, 'partner')
    const known = other === undefined || more.length > 0 || !this.isBare(familyId) ? undefined : this.unionOf(parentId, other, familyId)
    if (known !== undefined) this.moveChildren(familyId, known)
    else this.addPartner(familyId, parentId)
  }

  isBare(familyId: number): boolean {
    return this.family(familyId).children.every(({ tag }) => EMPTY_FAMILY_TAGS.has(tag))
  }

  unlink(familyId: number, personId: number, role: Role) {
    if (!this.members(familyId, role).includes(personId)) throw new EditError('Cette personne n’est plus dans cette famille.')
    const [family, person] = [this.xref(familyId, 'FAM'), this.xref(personId, 'INDI')]
    this.set(familyId, without(this.get(familyId, 'FAM'), (child) => child.pointer === person && isRole(child, role)))
    const tag = role === 'child' ? 'FAMC' : 'FAMS'
    this.set(personId, without(this.get(personId, 'INDI'), (child) => child.tag === tag && child.pointer === family))
  }

  /** Une famille qui ne relie plus personne disparaît, sauf si elle porte encore une information. */
  tidy(familyId: number) {
    const left = [...this.members(familyId, 'partner'), ...this.members(familyId, 'child')]
    if (left.length > 1 || (left.length === 1 && !this.isBare(familyId))) return
    this.#remove(familyId, 'FAM', '')
  }

  #remove(id: number, kind: 'INDI' | 'FAM', name: string) {
    const xref = this.xref(id, kind)
    const drafted = [...this.#records].filter(([, { after }]) => after).map(([one]) => one)
    for (const one of new Set([...this.#store.citing(xref), ...drafted])) {
      if (one === id) continue
      const draft = this.#records.get(one)
      const record = draft ? draft.after : this.#store.read(one)
      const next = record && forget(record, xref, name)
      if (next && next !== record) this.set(one, next)
    }
    this.set(id, null)
  }

  /** Les photos ajoutées à cette personne partent avec elle, sauf si une autre fiche les montre. */
  #removePhotos(id: number) {
    for (const { tag, pointer } of this.get(id, 'INDI').children) {
      const photo = tag === 'OBJE' && pointer !== undefined ? this.#store.photoOf(pointer) : undefined
      if (photo !== undefined && this.#store.citing(pointer!).every((one) => one === id)) this.set(photo, null)
    }
  }

  /** Fiches qui citent cet identifiant, dans leur état avant ce changement. */
  citing(xref: string): number[] {
    return this.#store.citing(xref)
  }

  deletePerson(id: number) {
    const name = nameOf(this.get(id, 'INDI'))
    this.#removePhotos(id)
    const families = this.#store.familiesOf(id)
    for (const { id: familyId, role } of families) this.unlink(familyId, id, role)
    for (const familyId of new Set(families.map((family) => family.id))) this.tidy(familyId)
    const isCited = this.#store.citing(this.xref(id, 'INDI')).length > 0
    this.#remove(id, 'INDI', name === UNNAMED || (isCited && this.#store.isLiving(id)) ? 'Personne supprimée de l’arbre' : name)
  }
}

/** Fiches à écrire pour un changement. Lève une EditError s'il n'est pas possible. */
export function applyRelativeEdit(store: RecordStore, edit: RelativeEdit): RelativeChange {
  const draft = new Draft(store)
  const done = (personId: number | null = null): RelativeChange => ({ records: draft.changes(), personId })

  switch (edit.kind) {
    case 'person':
      return done(draft.person(edit.who))
    case 'delete':
      draft.deletePerson(edit.personId)
      return done()
    case 'unlink':
      draft.unlink(edit.familyId, edit.personId, edit.role)
      draft.tidy(edit.familyId)
      return done()
    case 'pedigree': {
      if (!draft.members(edit.familyId, 'child').includes(edit.personId)) throw new EditError('Cette personne n’est plus dans cette famille.')
      const [person, xref] = [draft.get(edit.personId, 'INDI'), draft.xref(edit.familyId, 'FAM')]
      const children = person.children.map((child) =>
        (child.tag === 'FAMC' && child.pointer === xref && pedigreeChoice(pedigreeOf(child)) !== edit.pedigree ? withPedigree(child, edit.pedigree) : child))
      if (children.some((child, at) => child !== person.children[at])) draft.set(edit.personId, { ...person, children })
      return done(edit.personId)
    }
  }

  const { of, who } = edit
  draft.get(of, 'INDI')
  if ('id' in who && who.id === of) throw new EditError('Choisis une autre personne : celle-ci ne peut pas être son propre proche.')
  const added = draft.person(who)
  const isOwn = edit.kind === 'parent' || edit.kind === 'sibling' ? 'child' : 'partner'
  if (edit.familyId !== null && !draft.members(edit.familyId, isOwn).includes(of)) throw new EditError('Cette famille n’est plus celle de cette personne.')
  const familyId = edit.familyId ?? draft.newFamily()
  if (edit.familyId === null) {
    if (isOwn === 'partner') draft.addPartner(familyId, of)
    // Sans parents connus, une fratrie est une famille sans conjoint.
    else if (edit.kind === 'sibling') draft.addChild(familyId, of, 'birth')
  }

  if (edit.kind === 'child' || edit.kind === 'sibling') draft.addChild(familyId, added, edit.pedigree)
  else if (edit.kind === 'partner') {
    draft.addPartner(familyId, added)
    if (!isBlank(edit.marriage)) draft.set(familyId, applyEdit(draft.get(familyId, 'FAM'), { kind: 'event', at: null, event: blankEvent('MARR', edit.marriage) }))
  } else {
    draft.joinParent(familyId, added)
    if (edit.familyId === null) draft.addChild(familyId, of, edit.pedigree)
  }
  return done(added)
}

// Lecture d'une demande venue du navigateur.

export function readDatedPlace(value: unknown): DatedPlace | undefined {
  if (!isFields(value)) return undefined
  const [date, place] = [readLine(value.date), readLine(value.place)]
  return date === undefined || place === undefined ? undefined : { date, place }
}

export function readNewPerson(value: unknown): NewPerson | undefined {
  if (!isFields(value)) return undefined
  const [given, surname, sex, birth, death] = [readLine(value.given), readLine(value.surname), readLine(value.sex), readDatedPlace(value.birth), readDatedPlace(value.death)]
  const { isDead } = value
  if (given === undefined || surname === undefined || sex === undefined || !birth || !death || typeof isDead !== 'boolean') return undefined
  return sex === '' || (SEXES as readonly string[]).includes(sex) ? { given, surname, sex, birth, isDead, death } : undefined
}

export function readWho(value: unknown): Who | undefined {
  if (!isFields(value)) return undefined
  if (isRank(value.id)) return { id: value.id }
  const person = readNewPerson(value.person)
  return person && { person }
}

/** undefined si la demande n'a pas la bonne forme. */
export function readRelativeEdit(value: unknown): RelativeEdit | undefined {
  if (!isFields(value)) return undefined
  const { kind, personId, familyId, of, role } = value
  const pedigree = PEDIGREE_CHOICES.find((one) => one === value.pedigree)
  if (kind === 'delete') return isRank(personId) ? { kind, personId } : undefined
  if (kind === 'unlink') return isRank(personId) && isRank(familyId) && (role === 'partner' || role === 'child') ? { kind, personId, familyId, role } : undefined
  if (kind === 'pedigree') return isRank(personId) && isRank(familyId) && pedigree ? { kind, personId, familyId, pedigree } : undefined

  const who = readWho(value.who)
  if (!who || !isRank(of) || (familyId !== null && !isRank(familyId))) return undefined
  if (kind === 'partner') {
    const marriage = readDatedPlace(value.marriage)
    return marriage && { kind, of, familyId, who, marriage }
  }
  return (kind === 'parent' || kind === 'child' || kind === 'sibling') && pedigree ? { kind, of, familyId, who, pedigree } : undefined
}
