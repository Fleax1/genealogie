import { nameOf as labelFor, summaryOf } from '../edit/changes.ts'
import { parseDate } from '../dates/dates.ts'
import { EditError, isFields, isRank, rebuild } from '../edit/edit.ts'
import { childOf, type GedcomStructure } from '../gedcom/model.ts'
import { FAMILY_EVENTS, INDIVIDUAL_EVENTS, readName } from '../gedcom/project.ts'
import { eventLabel } from '../text/labels.ts'
import { isSame, printOf } from './merge-record.ts'
import { UNNAMED } from '../text/names.ts'
import { PORTRAIT_TAG } from '../edit/photos.ts'
import { citeByName, Draft, LoopError, nameOf, type RecordDraft, type RecordStore } from '../edit/relatives.ts'
import { searchKey } from '../text/text.ts'

/**
 * Réunir deux fiches qui parlent de la même personne. Ce qu'une seule des deux dit est repris. Ce qu'elles disent
 * autrement se choisit, information par information. Notes, sources, photos et témoins restent toujours, quel que soit le
 * choix. Une fiche reste, et tout ce qui citait l'autre la cite.
 */

/** « kept » : ce que dit la fiche qui reste. « other » : ce que dit celle qui disparaît. */
export const MERGE_SIDES = ['kept', 'other', 'both'] as const
export type MergeSide = (typeof MERGE_SIDES)[number]
export type MergeChoices = Readonly<Record<string, MergeSide>>
export interface MergeEdit {
  keptId: number
  otherId: number
  choices: MergeChoices
}

/** Une information, telle que chaque fiche la donne. Prête à afficher. */
export interface MergeRow {
  key: string
  label: string
  kept: string[]
  other: string[]
  /** Absent s'il n'y a rien à choisir : tout est gardé. */
  options?: MergeSide[]
  /** Choix proposé. Absent si rien ne permet de trancher. */
  initial?: MergeSide
}
export interface PeopleMerge {
  records: RecordDraft[]
  rows: MergeRow[]
  /** Informations qui attendent un choix. */
  pending: string[]
}
/** Ce que l'écran reçoit avant de confirmer. `version` : celle de l'arbre lu. */
export interface MergePreview {
  version: string
  rows: MergeRow[]
}

/** undefined si la demande n'a pas la bonne forme. */
export function readMerge(value: unknown): MergeEdit | undefined {
  if (!isFields(value)) return undefined
  const { keptId, otherId, choices } = value
  if (!isRank(keptId) || !isRank(otherId) || keptId === otherId || !isFields(choices)) return undefined
  const list = Object.entries(choices)
  if (list.length > 500 || !list.every(([, side]) => MERGE_SIDES.includes(side as MergeSide))) return undefined
  return { keptId, otherId, choices: choices as MergeChoices }
}

type NameFor = (pointer: string) => string | undefined
const EVENTS = new Set([...INDIVIDUAL_EVENTS, ...FAMILY_EVENTS])
/** Une personne n'en a qu'un : deux versions différentes se choisissent. */
const SINGLE = new Set(['NAME', 'SEX', 'BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'MARR', 'DIV', 'ANUL', PORTRAIT_TAG])
const LINKS = new Set(['HUSB', 'WIFE', 'CHIL', 'FAMC', 'FAMS'])
/** Dates de modification du logiciel d'origine : elles ne parlent que de leur fiche. */
const SOFTWARE = new Set(['CHAN', 'CREA'])
/** Identifiants : repris, mais rien à lire. */
const SILENT = new Set(['UID', 'EXID', 'REFN', 'RESN', 'ALIA'])
/** Dans une ligne, ce qui peut se répéter. */
const REPEATED = new Set(['NOTE', 'SNOTE', 'SOUR', 'OBJE', 'ASSO', 'UID', 'EXID', 'REFN', 'PHON', 'EMAIL', 'FAX', 'WWW', 'TRAN'])
const isRepeated = ({ tag }: GedcomStructure) => REPEATED.has(tag) || tag.startsWith('_')
const NAME_PARTS = new Set(['NPFX', 'GIVN', 'SPFX', 'SURN', 'NSFX', 'TYPE'])

/** Ce qu'une ligne concerne : « NO DEAT » parle du décès. */
const subjectOf = ({ tag, payload }: GedcomStructure) => (tag === 'NO' && payload !== undefined && SINGLE.has(payload) ? payload : tag)
const payloadOf = (one: GedcomStructure, tag: string) => searchKey(childOf(one, tag)?.payload ?? '')
const dateOf = (one: GedcomStructure) => {
  const date = childOf(one, 'DATE')
  return date?.payload ?? searchKey((date && childOf(date, 'PHRASE')?.payload) ?? '')
}
const isWhollyIn = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>) => [...a].every((one) => b.has(one))
const isEither = (a: string, b: string) => a === '' || b === '' || a === b
const ownText = ({ payload }: GedcomStructure) => (payload === 'Y' ? '' : searchKey(payload ?? ''))

/** Deux lignes du même tag, qui ne se contredisent pas. `isEvent` : la date et le lieu doivent aussi s'accorder. */
function agrees(a: GedcomStructure, b: GedcomStructure): boolean {
  if (a.tag !== b.tag) return false
  if (a.tag === 'NAME') {
    const [x, y] = [readName(a), readName(b)]
    return x.given === y.given && x.surname === y.surname
  }
  if (a.tag === 'SEX') return a.payload === b.payload
  if (!EVENTS.has(a.tag)) return isSame(a, b)
  return isEither(ownText(a), ownText(b)) && isEither(dateOf(a), dateOf(b)) && ['PLAC', 'CAUS', 'TYPE', 'AGE'].every((tag) => isEither(payloadOf(a, tag), payloadOf(b, tag)))
}

/** La première ligne, complétée par ce que l'autre est seule à dire. */
function complete(lead: GedcomStructure, other: GedcomStructure): GedcomStructure {
  let { children } = lead
  for (const child of other.children) {
    if (lead.tag === 'NAME' && NAME_PARTS.has(child.tag)) continue
    // Une date de tri ne vaut qu'avec sa date.
    if (child.tag === 'SDATE' && childOf(lead, 'DATE')) continue
    if (!isRepeated(child)) {
      if (!children.some(({ tag }) => tag === child.tag)) children = [...children, child]
      continue
    }
    children = addTo(children, child)
  }
  const payload = lead.payload ?? other.payload
  if (children === lead.children && payload === lead.payload) return lead
  return { ...lead, ...(payload !== undefined && { payload }), children }
}
/** Ajoute une ligne à une liste, ou complète celle qui dit déjà la même chose. */
function addTo(list: GedcomStructure[], added: GedcomStructure): GedcomStructure[] {
  const at = list.findIndex((one) => isSameLine(one, added))
  if (at < 0) return rebuild({ tag: '', children: list, line: 0, lineCount: 0 }, new Map(), [added]).children
  const known = complete(list[at]!, added)
  return known === list[at] ? list : list.with(at, known)
}
function isSameLine(a: GedcomStructure, b: GedcomStructure): boolean {
  if (a.tag !== b.tag || a.pointer !== b.pointer) return false
  if (a.tag === 'SOUR' && a.pointer !== undefined) return payloadOf(a, 'PAGE') === payloadOf(b, 'PAGE') && isEither(payloadOf(a, 'QUAY'), payloadOf(b, 'QUAY'))
  if (a.tag === 'OBJE' && a.pointer !== undefined) return isEither(payloadOf(a, 'TITL'), payloadOf(b, 'TITL'))
  if (a.tag === 'NOTE') return a.payload === b.payload
  // Un métier répété avec une date en plus est le même. Sans texte, deux événements ne se reconnaissent qu'à leur date.
  if (EVENTS.has(a.tag)) return agrees(a, b) && ownText(a) === ownText(b) && payloadOf(a, 'TYPE') === payloadOf(b, 'TYPE') && (ownText(a) !== '' || (dateOf(a) !== '' && dateOf(a) === dateOf(b)))
  return isSame(a, b)
}

/** Vrai si une date tient tout entière dans l'autre, plus large. */
function isWithin(inner: GedcomStructure, outer: GedcomStructure): boolean {
  const [a, b] = [inner, outer].map((one) => {
    const parsed = childOf(one, 'DATE')?.payload ? parseDate(childOf(one, 'DATE')!.payload!) : null
    return parsed && [parsed.min ?? -Infinity, parsed.max ?? Infinity] as const
  })
  return Boolean(a && b) && a![0] >= b![0] && a![1] <= b![1] && (a![0] > b![0] || a![1] < b![1])
}
/** La version la plus complète, quand elle ne contredit pas l'autre. */
function betterOf(kept: GedcomStructure, other: GedcomStructure): MergeSide | undefined {
  const { tag } = kept
  if (tag !== other.tag) return undefined
  if (tag === PORTRAIT_TAG) return 'kept'
  if (tag === 'NAME') {
    const [a, b] = [kept, other].map((one) => new Set(readName(one).key.split(' ').filter(Boolean))) as [Set<string>, Set<string>]
    // Seule l'écriture change, une majuscule ou un accent : le nom de la fiche qui reste convient.
    return isWhollyIn(b, a) ? 'kept' : isWhollyIn(a, b) ? 'other' : 'both'
  }
  const bare = (one: GedcomStructure) => ({ ...one, children: one.children.filter((child) => child.tag !== 'DATE') })
  if (!agrees(bare(kept), bare(other))) return undefined
  return isWithin(kept, other) ? 'kept' : isWithin(other, kept) ? 'other' : undefined
}

/** Réunit le contenu de deux fiches, hors liens de famille. `choose` rend le choix fait pour une information. */
class Merger {
  readonly rows: MergeRow[] = []
  readonly pending: string[] = []
  readonly #choices: MergeChoices
  readonly #nameFor: NameFor

  constructor(choices: MergeChoices, nameFor: NameFor) {
    this.#choices = choices
    this.#nameFor = nameFor
  }

  choose(row: Omit<MergeRow, 'initial'> & { options: MergeSide[]; initial?: MergeSide | undefined }): MergeSide {
    const { initial, ...rest } = row
    this.rows.push({ ...rest, ...(initial && { initial }) })
    const asked = Object.hasOwn(this.#choices, row.key) ? this.#choices[row.key]! : initial
    if (asked !== undefined && row.options.includes(asked)) return asked
    this.pending.push(row.key)
    return 'kept'
  }

  #textOf(one: GedcomStructure): string {
    if (one.tag === 'NO') return 'Jamais eu lieu'
    return summaryOf(one, this.#nameFor)
  }

  /** `prefix` et `about` distinguent les informations d'une union de celles de la personne. */
  content(kept: GedcomStructure, other: GedcomStructure, prefix = '', about = ''): GedcomStructure[] {
    const groups = Map.groupBy(other.children.filter(({ tag }) => !LINKS.has(tag) && !SOFTWARE.has(tag)), subjectOf)
    const result: GedcomStructure[] = []
    const settled = new Map<string, GedcomStructure[]>()
    const own = Map.groupBy(kept.children, subjectOf)
    for (const subject of SINGLE) {
      const [mine, theirs] = [own.get(subject) ?? [], groups.get(subject) ?? []]
      groups.delete(subject)
      if (mine.length > 0 || theirs.length > 0) settled.set(subject, this.#settle(`${prefix}${subject}`, subject, mine, theirs, about))
    }
    for (const child of kept.children) {
      const list = settled.get(subjectOf(child))
      if (!list) {
        result.push(child)
        continue
      }
      result.push(...list)
      settled.set(subjectOf(child), [])
    }
    let children = [...settled.values()].flat().reduce((list, added) => rebuild({ ...kept, children: list }, new Map(), [added]).children, result)
    for (const child of [...groups.values()].flat()) children = addTo(children, child)
    this.#describeLists(own, groups, prefix, about)
    return children
  }

  /** Une information unique : la même, complétée, ou au choix. */
  #settle(key: string, subject: string, mine: readonly GedcomStructure[], theirs: readonly GedcomStructure[], about: string): GedcomStructure[] {
    const [kept, other] = [mine[0], theirs[0]]
    const label = `${EVENTS.has(subject) ? eventLabel(subject) : labelFor((kept ?? other)!)}${about}`
    const row = { key, label, kept: mine.map((one) => this.#textOf(one)), other: theirs.map((one) => this.#textOf(one)) }
    if (!kept || !other || agrees(kept, other) || (kept.tag === 'NO' && isSame(kept, other))) {
      this.rows.push(row)
      if (!kept || !other) return [...mine, ...theirs]
      return withExtras([complete(kept, other)], [...mine.slice(1), ...theirs.slice(1)])
    }
    if (subject === 'SEX' && [kept, other].some(({ payload }) => payload === 'U')) {
      this.rows.push(row)
      return [kept.payload === 'U' ? other : kept]
    }
    const isAlone = subject === 'SEX' || subject === PORTRAIT_TAG || kept.tag !== other.tag
    const side = this.choose({ ...row, options: isAlone ? ['kept', 'other'] : [...MERGE_SIDES], initial: betterOf(kept, other) })
    if (isAlone) return side === 'kept' ? [...mine] : [...theirs]
    const extras = [...mine.slice(1), ...theirs.slice(1)]
    if (side === 'both') return withExtras([...mine, other], theirs.slice(1))
    return withExtras([side === 'kept' ? complete(kept, other) : complete(other, kept)], extras)
  }

  /** Métiers, notes, sources… : tout est gardé, l'écran le montre seulement. */
  #describeLists(own: ReadonlyMap<string, readonly GedcomStructure[]>, others: ReadonlyMap<string, readonly GedcomStructure[]>, prefix: string, about: string) {
    const rows = new Map<string, MergeRow>()
    for (const [side, groups] of [['kept', own], ['other', others]] as const) {
      for (const one of [...groups.values()].flat()) {
        if (SINGLE.has(subjectOf(one)) || LINKS.has(one.tag) || SOFTWARE.has(one.tag) || SILENT.has(one.tag)) continue
        const [label, text] = [`${labelFor(one)}${about}`, this.#textOf(one)]
        if (text === '') continue
        const row = rows.get(label) ?? { key: `${prefix}${one.tag}+${label}`, label, kept: [], other: [] }
        rows.set(label, row)
        if (!row[side].includes(text)) row[side].push(text)
      }
    }
    this.rows.push(...rows.values())
  }
}
/** Ajoute les autres versions qu'une fiche gardait déjà, sans en répéter une. */
const withExtras = (list: GedcomStructure[], extras: readonly GedcomStructure[]) =>
  extras.reduce((all, one) => (all.some((known) => printOf(known) === printOf(one)) ? all : [...all, one]), list)

/**
 * Fiches à écrire pour réunir deux personnes. Rien n'est décidé à la place de l'utilisateur : `pending` nomme ce qui attend
 * encore un choix. Lève une EditError si ces deux fiches ne peuvent pas être la même personne.
 */
export function mergePeople(store: RecordStore, { keptId, otherId, choices }: MergeEdit): PeopleMerge {
  if (keptId === otherId) throw new EditError('Choisis deux personnes différentes.')
  const draft = new Draft(store)
  const names = [keptId, otherId].map((id) => nameOf(draft.get(id, 'INDI')))
  const familiesOf = (id: number) => store.familiesOf(id)
  const all = [...familiesOf(keptId), ...familiesOf(otherId)]
  const ownFamilies = new Set(familiesOf(keptId).map(({ id }) => id))
  for (const { id } of all) draft.family(id)
  if (all.some(({ id }) => [keptId, otherId].every((one) => draft.members(id, 'partner').includes(one)))) throw new EditError('Ces deux personnes forment un couple : elles ne peuvent pas être la même.')
  if (draft.isAbove(keptId, [otherId]) || draft.isAbove(otherId, [keptId])) throw new LoopError(`Impossible : ${names[0]} serait son propre ancêtre.`)

  const nameFor: NameFor = (pointer) => {
    const id = draft.idOf(pointer)
    const one = id === undefined ? undefined : (draft.record(id) ?? store.read(id))
    if (one?.tag === 'INDI') return nameOf(one)
    return one && (childOf(one, 'TITL') ?? childOf(one, 'ABBR') ?? childOf(one, 'NAME'))?.payload
  }
  const merger = new Merger(choices, nameFor)

  // Une famille peut entrer dans l'autre si elle ne dit rien de plus sur qui est parent de qui.
  const asKept = (ids: readonly number[]) => new Set(ids.map((id) => (id === otherId ? keptId : id)))
  const fits = (from: number, to: number) => {
    const [partners, others] = [from, to].map((id) => asKept(draft.members(id, 'partner'))) as [Set<number>, Set<number>]
    if (!isWhollyIn(partners, others)) return false
    if (partners.size === 2) return true
    return isWhollyIn(asKept(draft.members(from, 'child')), asKept(draft.members(to, 'child')))
  }

  // 1. Le contenu des fiches. Les lignes se lisent avant que les identifiants ne changent.
  const [xref, gone] = [draft.xref(keptId, 'INDI'), draft.xref(otherId, 'INDI')]
  const content = merger.content(draft.get(keptId, 'INDI'), draft.get(otherId, 'INDI'))

  // 2. Les parents, s'ils ne sont pas les mêmes des deux côtés.
  const parentsOf = (id: number) => familiesOf(id).flatMap((family) => (family.role === 'child' ? [family.id] : []))
  const [mine, theirs] = [parentsOf(keptId), parentsOf(otherId)]
  /** `id` devient l'enfant des deux familles : elles se comparent comme si c'était fait. */
  const isSettled = mine.length === 0 || theirs.length === 0 || theirs.every((one) => mine.some((own) => own === one || fitsAsParents(own, one)))
  function fitsAsParents(own: number, one: number) {
    return fits(own, one) || fits(one, own)
  }
  const couples = (list: readonly number[]) => list.map((id) => draft.members(id, 'partner').map((one) => nameOf(draft.get(one, 'INDI'))).join(' et ') || 'Parents inconnus')
  const row = { key: 'parents', label: 'Parents', kept: couples(mine), other: couples(theirs) }
  if (isSettled) {
    if (mine.length > 0 || theirs.length > 0) merger.rows.push(row)
  } else {
    const side = merger.choose({ ...row, options: [...MERGE_SIDES] })
    const [id, dropped] = side === 'kept' ? [otherId, theirs.filter((one) => !mine.includes(one))] : side === 'other' ? [keptId, mine.filter((one) => !theirs.includes(one))] : [0, []]
    for (const family of dropped) {
      draft.unlink(family, id, 'child')
      draft.tidy(family)
    }
  }

  // 3. Une seule fiche : elle garde ses liens de famille et prend ceux de l'autre.
  const linksOf = (id: number) => draft.get(id, 'INDI').children.filter(({ tag }) => LINKS.has(tag))
  const name = names[1] === UNNAMED ? names[0]! : names[1]!
  const merged = content.flatMap((child): GedcomStructure[] => {
    if (LINKS.has(child.tag)) return linksOf(keptId).some((one) => one === child) ? [child] : []
    if (child.pointer !== gone && child.pointer !== xref) return [child]
    // « Peut-être la même personne » n'a plus lieu d'être. Un autre lien avec soi-même se garde en toutes lettres.
    return child.tag === 'ALIA' ? [] : [citeByName(child, name)]
  })
  draft.set(keptId, rebuild({ ...draft.get(keptId, 'INDI'), children: merged }, new Map(), linksOf(otherId)))
  draft.set(otherId, null)
  draft.redirect(gone, xref)

  // 4. Le même couple noté deux fois n'a plus qu'une union.
  const left = [...new Set(all.map(({ id }) => id))].filter((id) => draft.record(id))
  for (const from of left.toReversed()) {
    const to = left.find((id) => id !== from && draft.record(id) && draft.members(id, 'partner').concat(draft.members(id, 'child')).includes(keptId) && fits(from, id))
    if (to === undefined || !draft.record(from)) continue
    // À gauche, toujours ce que disait la fiche qui reste.
    const [first, second] = ownFamilies.has(from) && !ownFamilies.has(to) ? [from, to] : [to, from]
    const partner = draft.members(to, 'partner').find((id) => id !== keptId)
    const isUnion = draft.members(to, 'partner').includes(keptId)
    const about = !isUnion ? ' de ses parents' : partner === undefined ? '' : ` avec ${nameOf(draft.get(partner, 'INDI'))}`
    const children = merger.content(draft.get(first, 'FAM'), draft.get(second, 'FAM'), `${to}.`, about).filter(({ tag }) => !LINKS.has(tag))
    const target = draft.get(to, 'FAM')
    const links = target.children.filter(({ tag }) => LINKS.has(tag))
    draft.set(to, { ...target, children: [...links, ...children] })
    draft.absorb(from, to)
  }
  return { records: draft.changes(), rows: merger.rows, pending: merger.pending }
}
