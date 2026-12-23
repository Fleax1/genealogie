import { describeActChange, describeChange, describeLine, type ChangeLine } from '../edit/changes.ts'
import { familyLinks, indexRecords, type FamilyLink } from '../gedcom/family-links.ts'
import { childOf, VOID_POINTER, type GedcomStructure } from '../gedcom/model.ts'
import { projectTree, readRecord, type ProjectedTree } from '../gedcom/project.ts'
import { lifespan } from '../dates/lifespan.ts'
import { FAMILY_LINKS, isSame, mergeRecord, printOf, type MergedRecord, type RecordChoices, type Side } from './merge-record.ts'
import { PORTRAIT_TAG } from '../edit/photos.ts'
import { matchIndividuals, matchRecords, type MatchableRecord } from './reimport.ts'
import { citeByName, link, nameOf } from '../edit/relatives.ts'
import { searchKey } from '../text/text.ts'
import type { ImportAnswers, ImportChoices, MergeItem, MergeKind, ReimportCounts } from '../tree/trees.ts'

/**
 * Réimport : l'arbre est comparé au nouveau fichier et au fichier précédent. Ce que seul le fichier a changé est repris, ce
 * que seule l'application a changé est gardé, et le reste est montré à l'utilisateur, avec un choix par défaut qui ne fait
 * perdre aucune saisie. Rien n'est écrit ici : le résultat est la liste des fiches de l'arbre à venir.
 */

/** Une fiche de l'arbre. `base` : ce que le fichier précédent en disait, null s'il ne l'avait pas. `mine` : null si elle a été supprimée dans l'appli. */
export interface PlacedRecord {
  id: number
  base: GedcomStructure | null
  mine: GedcomStructure | null
}
export interface MergeSource {
  records: readonly PlacedRecord[]
  file: ProjectedTree
  rootId: number | null
  /** Personnes dont une information est ignorée. */
  marked: ReadonlySet<number>
  /** Personnes que cite le journal de recherche. */
  sought: ReadonlySet<number>
  /** Personnes qui ont une photo ajoutée ou un portrait. */
  pictured: ReadonlySet<number>
  /** Photos ajoutées dans l'application. */
  photos: ReadonlySet<number>
  /** Son nom ne doit pas passer dans la fiche d'un autre. */
  isLiving: (personId: number) => boolean
}

export interface MergedTreeRecord {
  /** null pour une fiche que l'arbre n'avait pas. */
  id: number | null
  structure: GedcomStructure
  /** Ce qu'en dit le fichier, s'il ne dit pas la même chose : null s'il ne l'a pas. */
  base?: GedcomStructure | null
}
export interface MergeQuestion {
  personId: number
  /** Clés du nouveau fichier. Vide si personne ne lui ressemble. */
  candidates: string[]
}
export interface MergedTree {
  records: MergedTreeRecord[]
  /** Fiches du fichier qui n'entrent pas dans l'arbre, à retenir pour ne pas les proposer de nouveau. */
  leftOut: { id: number | null; structure: GedcomStructure }[]
  items: MergeItem[]
  questions: MergeQuestion[]
  /** Vrai s'il reste une question sans réponse. */
  isPending: boolean
  counts: ReimportCounts
  /** Fiches que l'application a changées depuis le fichier précédent. Les photos et les actes ajoutés ne comptent pas. */
  edited: ReadonlySet<number>
}

type Node = GedcomStructure | null
interface Entry {
  id: number | null
  kind: string
  /** Propre à la fiche, dans l'arbre ou dans le fichier. */
  name: string
  base: Node
  mine: Node
  file: Node
  /** Fiche à venir. null si elle n'entre pas dans l'arbre. */
  next: Node
}
interface Link extends Pick<FamilyLink, 'role' | 'side'> {
  family: Entry
  person: Entry
  base: boolean
  mine: boolean
  file: boolean
}

function relink(one: GedcomStructure, names: ReadonlyMap<string, string>): GedcomStructure {
  const children = one.children.map((child) => relink(child, names))
  const pointer = one.pointer === undefined ? undefined : names.get(one.pointer)
  const isKept = (pointer === undefined || pointer === one.pointer) && children.every((child, rank) => child === one.children[rank])
  return isKept ? one : { ...one, ...(pointer !== undefined && { pointer }), children }
}
function* pointersOf(one: GedcomStructure): Generator<string> {
  if (one.pointer !== undefined && one.pointer !== VOID_POINTER) yield one.pointer
  for (const child of one.children) yield* pointersOf(child)
}
const withoutLinks = (one: GedcomStructure): GedcomStructure => ({ ...one, children: one.children.filter(({ tag }) => !FAMILY_LINKS.has(tag)) })

/** Sans ce qui ne se montre pas : les dates de modification du logiciel, et les liens, que l'union dit déjà. */
const bare = (one: GedcomStructure): GedcomStructure => ({ ...one, children: one.children.filter(({ tag }) => !FAMILY_LINKS.has(tag) && tag !== 'CHAN' && tag !== 'CREA') })
/** Une différence que l'application ne sait pas décrire. */
const OTHER_LINE: ChangeLine = { label: 'Autres informations', before: 'version de l’appli', after: 'version du fichier' }

const text = (one: GedcomStructure, tag: string) => childOf(one, tag)?.payload ?? ''
/** Ce qui permet de reconnaître un acte, une image, un dépôt ou une note dans un autre fichier. */
function traitsOf(one: GedcomStructure): Pick<MatchableRecord, 'content' | 'label'> {
  if (one.tag === 'HEAD') return {}
  const strip = (part: GedcomStructure): GedcomStructure => {
    const bare = { ...part, children: part.children.filter(({ tag }) => tag !== 'CHAN' && tag !== 'CREA').map(strip) }
    if (bare.pointer !== undefined) bare.pointer = ''
    return bare
  }
  const label = one.tag === 'OBJE' ? one.children.flatMap(({ tag, payload = '' }) => (tag === 'FILE' ? [payload] : [])).join('\n')
    : one.tag === 'SOUR' ? searchKey(text(one, 'TITL') || text(one, 'ABBR')) : searchKey(text(one, 'NAME') || (one.payload ?? ''))
  return { content: printOf(strip(one)), label }
}

function toMatchable(records: readonly { key: string; structure: GedcomStructure }[], { links }: Pick<ProjectedTree, 'links'>): MatchableRecord[] {
  const membersOf = Map.groupBy(links, ({ family }) => family)
  return records.filter(({ structure: { tag } }) => tag !== 'INDI').map(({ key, structure }) => {
    const base = { key, kind: structure.tag, ...(structure.xref !== undefined && { xref: structure.xref }) }
    if (structure.tag !== 'FAM') return { ...base, ...traitsOf(structure) }
    const withRole = (role: string) => (membersOf.get(key) ?? []).filter((one) => one.role === role).map(({ individual }) => individual)
    return { ...base, partners: withRole('partner'), children: withRole('child') }
  })
}

/** Retrouve les fiches de l'arbre dans le nouveau fichier. Une fiche corrigée ici se cherche telle que le fichier l'avait écrite. */
function matchAll({ records, file, rootId, marked, sought, pictured }: MergeSource, answers: ImportAnswers) {
  const old = projectTree({ records: records.map(({ base, mine }) => (base ?? mine)!) })
  const idOf = new Map(old.records.map(({ key }, rank) => [key, records[rank]!]))
  const anchored = new Set<string>()
  for (const [key, { id, base, mine }] of idOf) {
    if (mine?.tag === 'INDI' && (id === rootId || marked.has(id) || sought.has(id) || pictured.has(id) || !base || !isSame(base, mine))) anchored.add(key)
  }
  const { matches, doubts, lost } = matchIndividuals(old, file, anchored)
  const questions: MergeQuestion[] = []
  let isPending = false
  for (const { key, candidates } of doubts) {
    const { id } = idOf.get(key)!
    const answer = answers[id]
    if (answer && candidates.includes(answer)) matches.set(key, answer)
    // Une réponse qui ne correspond plus au fichier vaut une absence de réponse.
    else if (answer !== null) isPending = true
    questions.push({ personId: id, candidates })
  }
  // Une personne ajoutée ici n'a pas à être dans le fichier.
  for (const key of lost) if (anchored.has(key) && idOf.get(key)!.base) questions.push({ personId: idOf.get(key)!.id, candidates: [] })

  const oldOf = new Map([...matches].map(([from, to]) => [to, from]))
  const others = matchRecords(toMatchable(old.records, old), toMatchable(file.records, file), oldOf)
  const found = new Map([...oldOf, ...others].map(([key, from]) => [key, idOf.get(from)!]))
  return { found, questions, isPending }
}

/** Met les trois versions côte à côte, avec les identifiants du nouveau fichier. */
function pairRecords({ records, file }: MergeSource, found: ReadonlyMap<string, PlacedRecord>): Entry[] {
  const keyOf = new Map([...found].map(([key, { id }]) => [id, key]))
  const structureOf = new Map(file.records.map(({ key, structure }) => [key, structure]))
  const taken = new Set(file.records.flatMap(({ xref }) => xref ?? []))
  const own = new Set(records.flatMap(({ base, mine }) => (mine ?? base)!.xref ?? []))
  const names = new Map<string, string>()
  const xrefs = records.map(({ id, base, mine }) => {
    const { xref, tag } = (mine ?? base)!
    const key = keyOf.get(id)
    let next = (key === undefined ? undefined : structureOf.get(key)!.xref) ?? xref
    if (key === undefined && xref !== undefined && taken.has(xref)) {
      for (let rank = 1; ; rank++) {
        next = `@N${tag[0]}${id}${rank === 1 ? '' : `X${rank}`}@`
        if (!taken.has(next) && !own.has(next)) break
      }
    }
    // Un lien vise toujours la première fiche qui porte l'identifiant.
    if (xref !== undefined && next !== undefined && !names.has(xref)) names.set(xref, next)
    return next
  })
  const move = (one: Node, xref: string | undefined): Node => {
    const moved = one && relink(one, names)
    return moved && xref !== undefined && moved.xref !== xref ? { ...moved, xref } : moved
  }
  const entryOf = new Map(records.map(({ id, base, mine }, rank): [number, Entry] => {
    const was = move(base, xrefs[rank])
    const is = mine === base ? was : move(mine, xrefs[rank])
    return [id, { id, kind: (mine ?? base)!.tag, name: String(id), base: was, mine: is, file: null, next: null }]
  }))
  const list = file.records.map(({ key, structure }): Entry => {
    const old = found.get(key)
    const entry = old && entryOf.get(old.id)
    return entry ? Object.assign(entry, { file: structure }) : { id: null, kind: structure.tag, name: key, base: null, mine: null, file: structure, next: null }
  })
  const listed = new Set(list)
  return [...list, ...[...entryOf.values()].filter((entry) => !listed.has(entry))]
}

const DEFAULTS: Record<Exclude<MergeKind, 'removed'>, Side> = { conflict: 'mine', changed: 'file', added: 'file' }
/** Seuls ces enregistrements se montrent : les autres suivent ceux qui les citent. */
const ABOUT: Record<string, MergeItem['about']> = { INDI: 'person', FAM: 'union', SOUR: 'act' }

export function mergeTree(source: MergeSource, answers: ImportAnswers = {}, choices: ImportChoices = {}): MergedTree {
  const { found, questions, isPending } = matchAll(source, answers)
  const edited = findEdited(source)
  const entries = pairRecords(source, found)
  const [people, families] = [entries.filter(({ kind }) => kind === 'INDI'), entries.filter(({ kind }) => kind === 'FAM')]
  const others = entries.filter(({ kind }) => kind !== 'INDI' && kind !== 'FAM')
  const byXref = new Map<string, Entry>()
  for (const entry of entries) {
    const xref = (entry.file ?? entry.mine ?? entry.base)!.xref
    if (xref !== undefined && !byXref.has(xref)) byXref.set(xref, entry)
  }

  // Ce que l'écran montre.
  const items: MergeItem[] = []
  const nameFor = (pointer: string): string | undefined => {
    const entry = byXref.get(pointer)
    const one = entry && (entry.mine ?? entry.file ?? entry.base)
    if (!one) return undefined
    return one.tag === 'INDI' ? nameOf(one) : one.tag === 'SOUR' ? text(one, 'TITL') || text(one, 'ABBR') || 'Acte sans titre' : text(one, 'NAME') || undefined
  }
  const lifeOf = (person: GedcomStructure) => {
    const { events } = readRecord(person)
    const dateOf = (tag: string) => events.find((event) => event.tag === tag && event.dateRaw)?.dateRaw
    return lifespan(dateOf('BIRT'), dateOf('DEAT'))
  }
  const choose = (kind: MergeKind, name: string, fallback: Side): Side => choices[name] ?? choices[kind] ?? fallback
  const show = (kind: MergeKind, key: string, entry: Entry, lines: ChangeLine[], more: Partial<MergeItem> = {}): Side => {
    const one = (entry.mine ?? entry.file ?? entry.base)!
    const about = ABOUT[entry.kind]!
    const partners = membersOf(entry, 'partner').map(({ person }) => nameOf((person.mine ?? person.file ?? person.base)!))
    const title = about === 'union' ? (partners.length > 0 ? partners.join(' et ') : 'Parents inconnus') : nameFor(one.xref ?? '') ?? (about === 'person' ? nameOf(one) : 'Acte sans titre')
    const life = about === 'person' ? lifeOf(one) : ''
    const fallback = more.default ?? DEFAULTS[kind as 'added']
    items.push({ kind, key, about, title, lines, ...(life && { life }), ...(entry.id !== null && entry.mine && { recordId: entry.id }), ...more, default: fallback, choice: choose(kind, key, fallback) })
    return items.at(-1)!.choice
  }

  // Liens de famille, dans les trois versions.
  const links = new Map<string, Link>()
  const linksOf = new Map<Entry, Link[]>()
  for (const version of ['mine', 'file', 'base'] as const) {
    const { byId } = indexRecords(entries.flatMap((entry) => entry[version] ?? []))
    for (const { family, individual, role, side } of familyLinks(byId)) {
      const [one, person] = [byXref.get(family), byXref.get(individual)]
      if (!one || !person) continue
      const key = `${family} ${role} ${individual}`
      let known = links.get(key)
      if (!known) {
        known = { family: one, person, role, ...(side && { side }), base: false, mine: false, file: false }
        links.set(key, known)
        for (const end of [one, person]) linksOf.set(end, [...(linksOf.get(end) ?? []), known])
      }
      known[version] = true
    }
  }
  function membersOf(family: Entry, role: Link['role']) {
    return (linksOf.get(family) ?? []).filter((one) => one.role === role)
  }
  const isAdded = (one: Link, by: Side) => !one.base && one[by] && !one[by === 'mine' ? 'file' : 'mine']

  /** Fusion d'une fiche présente des deux côtés, avec ce qu'il faut demander. */
  const merge = (entry: Entry, mine: GedcomStructure, file: GedcomStructure, describe: (next: GedcomStructure) => ChangeLine[]) => {
    const run = (choices: RecordChoices): MergedRecord => mergeRecord(entry.base, mine, file, choices)
    const best = run({ takesChanges: true, pick: () => 'mine' })
    const lines = isSame(best.structure, mine) ? [] : describe(best.structure)
    if (lines.length === 0 && best.conflicts.length === 0 && !isSame(bare(mine), bare(best.structure))) lines.push(OTHER_LINE)
    if (!(entry.kind in ABOUT)) return best.structure
    const sides = best.conflicts.map(({ mine: own, file: other }, rank) => {
      const differences = describeLine(own, other, nameFor)
      return show('conflict', `!${entry.name}.${rank}`, entry, differences.length > 0 ? differences : [OTHER_LINE])
    })
    // Ce qui ne se voit pas, comme la date de modification du logiciel, ne se demande pas.
    const takesChanges = lines.length === 0 || show('changed', `~${entry.name}`, entry, lines) === 'file'
    if (takesChanges && sides.every((side) => side === 'mine')) return best.structure
    return run({ takesChanges, pick: (rank) => sides[rank]! }).structure
  }

  // 1. Personnes : qui reste, qui arrive, qui part.
  const relationOf = (entry: Entry): string => {
    const nameAll = (list: readonly Link[]) => list.map(({ person }) => nameOf((person.file ?? person.mine ?? person.base)!)).join(' et ')
    const own = (linksOf.get(entry) ?? []).filter(({ file }) => file)
    const [asChild, asPartner] = [own.find(({ role }) => role === 'child'), own.find(({ role }) => role === 'partner')]
    const parents = asChild ? membersOf(asChild.family, 'partner').filter(({ file }) => file) : []
    if (parents.length > 0) return `Enfant de ${nameAll(parents)}`
    if (!asPartner) return ''
    const partners = membersOf(asPartner.family, 'partner').filter(({ file, person }) => file && person !== entry)
    return partners.length > 0 ? `En couple avec ${nameAll(partners)}` : `Parent de ${nameAll(membersOf(asPartner.family, 'child').filter(({ file }) => file).slice(0, 2))}`
  }
  const restored = new Set<Entry>()
  for (const entry of people) {
    const { id, base, mine, file } = entry
    if (mine && file) {
      entry.next = merge(entry, mine, file, (next) => describeChange(mine, next, nameFor))
    } else if (mine) {
      if (!base) {
        entry.next = mine
        continue
      }
      const isEdited = edited.has(id!)
      const hasPhotos = source.pictured.has(id!)
      const reasons = { ...(isEdited && { isEdited }), ...(hasPhotos && { hasPhotos }), ...(id === source.rootId && { isRoot: true }), ...(source.marked.has(id!) && { isMarked: true }), ...(source.sought.has(id!) && { isSought: true }) }
      if (show('removed', `-${entry.name}`, entry, [], { default: isEdited || hasPhotos ? 'mine' : 'file', ...reasons }) === 'mine') entry.next = mine
    } else if (file) {
      if (!base) {
        const relation = relationOf(entry)
        if (show('added', `+${entry.name}`, entry, [], relation ? { relation } : {}) === 'file') entry.next = file
      } else if (!isSame(withoutLinks(base), withoutLinks(file)) && show('conflict', `!${entry.name}`, entry, describeChange(base, file, nameFor), { isDeletedHere: true }) === 'file') {
        entry.next = file
        restored.add(entry)
      }
    }
  }

  // 2. Unions. Leurs liens avec une personne qui part ou qui arrive la suivent.
  const isKeptAlone = ({ person }: Link) => person.next !== null && person.mine !== null && person.file === null
  /** `isTaken` : l'utilisateur prend ce que le fichier change dans cette union. */
  const isPresent = (one: Link, isTaken: boolean): boolean => {
    if (!one.family.next || !one.person.next) return false
    const [knownHere, knownThere] = [one.family.mine && one.person.mine, one.family.file && one.person.file]
    if (!knownThere || (knownHere && !isTaken)) return one.mine
    if (!knownHere) return one.file
    return one.base ? one.mine && one.file : one.mine || one.file
  }
  const refused = new Set<Entry>()
  /** Une union sans ce que l'écran dit déjà ailleurs : les personnes ajoutées ou disparues. */
  const plain = (one: GedcomStructure, isShown: (person: Entry) => boolean): GedcomStructure =>
    ({ ...one, children: one.children.filter(({ tag, pointer }) => !FAMILY_LINKS.has(tag) || pointer === undefined || !byXref.has(pointer) || isShown(byXref.get(pointer)!)) })
  const isSettled = ({ mine, next }: Entry) => mine !== null && next !== null
  for (const entry of families) {
    const { base, mine, file } = entry
    const members = linksOf.get(entry) ?? []
    if (mine && file) {
      entry.next = mine
      const view = (next: GedcomStructure) => {
        const shown = applyLinks(next, entry, (one) => isPresent(one, true))
        return describeChange(plain(mine, isSettled), plain(shown, isSettled), nameFor)
      }
      const isLinked = members.some((one) => isPresent(one, true) !== one.mine && isSettled(one.person))
      // Un lien noté seulement sur la fiche d'une personne change aussi l'union.
      const target = isLinked && isSame(mine, file) ? { ...file, children: [...file.children] } : file
      entry.next = merge(entry, mine, target, view)
      if (items.at(-1)?.key === `~${entry.name}` && items.at(-1)!.choice === 'mine') refused.add(entry)
    } else if (mine) {
      const isFree = !base || members.some(isKeptAlone)
      entry.next = mine
      if (isFree) continue
      if (!isSame(base, mine)) {
        if (show('conflict', `!${entry.name}`, entry, describeChange(base, mine, nameFor), { isGone: true }) === 'file') entry.next = null
      } else if (members.filter(({ person, mine: isMine }) => isMine && isSettled(person)).length < 2 || show('changed', `~${entry.name}`, entry, describeChange(plain(mine, isSettled), null, nameFor), { isGone: true }) === 'file') {
        entry.next = null
      }
    } else if (file) {
      const own = members.filter((one) => one.file)
      const alive = own.filter(({ person }) => person.next)
      if (base) {
        const isBack = own.some(({ person }) => restored.has(person))
        if (isBack || (!isSame(base, file) && show('conflict', `!${entry.name}`, entry, describeChange(plain(base, () => true), file, nameFor), { isDeletedHere: true }) === 'file')) entry.next = file
      } else if (alive.length === own.length || alive.length >= 2) {
        const isNew = own.filter(({ person }) => isSettled(person)).length >= 2
        if (!isNew || show('changed', `~${entry.name}`, entry, describeChange(null, plain(file, isSettled), nameFor)) === 'file') entry.next = file
      }
    }
  }

  // 3. Liens : deux pères ou deux couples de parents ajoutés chacun de leur côté.
  const dropped = new Set<Link>()
  const isIn = (one: Link) => !dropped.has(one) && isPresent(one, !refused.has(one.family))
  const settle = (entry: Entry, key: string, list: readonly Link[], label: string, namesOf: (one: Link) => string) => {
    const [own, other] = (['mine', 'file'] as const).map((by) => list.filter((one) => isAdded(one, by))) as [Link[], Link[]]
    if (own.length === 0 || other.length === 0) return
    const side = show('conflict', key, entry, [{ label, before: own.map(namesOf).join(' ; '), after: other.map(namesOf).join(' ; ') }])
    for (const one of side === 'mine' ? other : own) dropped.add(one)
  }
  const personName = ({ person }: Link) => nameOf((person.mine ?? person.file ?? person.base)!)
  for (const entry of families) {
    const partners = membersOf(entry, 'partner').filter(isIn)
    const sides = partners.flatMap(({ side }) => side ?? [])
    if (partners.length > 2 || new Set(sides).size < sides.length) settle(entry, `!${entry.name}.couple`, partners, 'Conjoint', personName)
  }
  for (const entry of people) {
    const parents = (linksOf.get(entry) ?? []).filter((one) => one.role === 'child' && isIn(one))
    if (parents.length > 1) settle(entry, `!${entry.name}.parents`, parents, 'Parents', ({ family }) => membersOf(family, 'partner').filter(isIn).map(personName).join(' et ') || 'inconnus')
  }
  // Une union ajoutée ici disparaît avec les personnes qu'elle reliait, si elle ne dit rien d'autre.
  for (const entry of families) {
    if (!entry.next || entry.file) continue
    const members = linksOf.get(entry) ?? []
    const isBare = entry.next.children.every(({ tag }) => FAMILY_LINKS.has(tag))
    if (isBare && members.filter(isIn).length < 2 && members.some((one) => one.mine && !one.person.next)) entry.next = null
  }

  /** Ne garde que les liens présents. Ceux vers une fiche inconnue restent, comme dans le fichier. */
  function applyLinks(one: GedcomStructure, entry: Entry, isHere: (link: Link) => boolean): GedcomStructure {
    const own = new Map((linksOf.get(entry) ?? []).map((each) => [`${each.role} ${(entry.kind === 'FAM' ? each.person : each.family).name}`, each]))
    const stated = new Set<Link>()
    const children = one.children.filter(({ tag, pointer }) => {
      const target = FAMILY_LINKS.has(tag) && pointer !== undefined ? byXref.get(pointer) : undefined
      if (!target) return true
      const known = own.get(`${tag === 'CHIL' || tag === 'FAMC' ? 'child' : 'partner'} ${target.name}`)
      if (!known) return target.next !== null
      if (isHere(known)) stated.add(known)
      return isHere(known)
    })
    // Le fichier peut ne noter un lien que d'un côté : l'autre fiche le porte alors.
    if (entry.kind === 'FAM') {
      for (const each of own.values()) {
        if (stated.has(each) || !isHere(each)) continue
        const xref = (each.person.file ?? each.person.mine)!.xref!
        const isStated = each.person.next?.children.some(({ tag, pointer }) => tag === (each.role === 'child' ? 'FAMC' : 'FAMS') && pointer === one.xref)
        if (!isStated) children.push(link(each.role === 'child' ? 'CHIL' : (each.side ?? 'HUSB'), xref))
      }
    }
    return children.length === one.children.length && children.every((child, rank) => child === one.children[rank]) ? one : { ...one, children }
  }
  for (const entry of [...people, ...families]) if (entry.next) entry.next = withPortrait(applyLinks(entry.next, entry, isIn))

  // 4. Actes, images, dépôts et notes. Ce qui n'est plus cité par personne suit ce qui le citait.
  const citedByFile = new Set(entries.flatMap(({ file }) => (file ? [...pointersOf(file)] : [])))
  const waiting = new Set<Entry>()
  for (const entry of others) {
    const { id, kind, base, mine, file } = entry
    if (kind === 'HEAD') entry.next = file
    else if (mine && file) entry.next = merge(entry, mine, file, (next) => (kind === 'SOUR' ? describeActChange(mine, next, nameFor) : []))
    else if (mine) {
      if (source.photos.has(id!) || (base && isSame(base, mine))) waiting.add(entry)
      else entry.next = mine
    } else if (file) {
      if (base || citedByFile.has(file.xref ?? '')) waiting.add(entry)
      else entry.next = file
    }
  }
  const reached = entries.filter(({ next }) => next)
  for (let entry = reached.pop(); entry; entry = reached.pop()) {
    for (const pointer of pointersOf(entry.next!)) {
      const target = byXref.get(pointer)
      if (!target || !waiting.delete(target)) continue
      target.next = target.mine ?? target.file
      reached.push(target)
    }
  }

  // 5. Une personne qui part reste citée en toutes lettres là où elle était témoin.
  const gone = new Map([...people, ...families].flatMap((entry): [string, Entry][] => {
    const xref = (entry.file ?? entry.mine ?? entry.base)!.xref
    return entry.next || xref === undefined || byXref.get(xref) !== entry ? [] : [[xref, entry]]
  }))
  const forget = (one: GedcomStructure): GedcomStructure => {
    const children = one.children.map((child) => {
      const next = forget(child)
      const target = next.pointer === undefined ? undefined : gone.get(next.pointer)
      if (!target) return next
      const name = !target.mine || (target.id !== null && source.isLiving(target.id)) ? 'Personne absente de l’arbre' : nameOf(target.mine)
      return citeByName(next, name)
    })
    return children.every((child, rank) => child === one.children[rank]) ? one : { ...one, children }
  }
  if (gone.size > 0) for (const entry of entries) if (entry.next) entry.next = forget(entry.next)

  const records = entries.flatMap(({ id, next, file }): MergedTreeRecord[] => {
    if (!next) return []
    if (!file) return [{ id, structure: next, base: null }]
    return [{ id, structure: next, ...(!isSame(next, file) && { base: file }) }]
  })
  const isPerson = ({ kind }: Entry) => kind === 'INDI'
  const tally = (test: (entry: Entry) => unknown) => entries.filter((entry) => isPerson(entry) && test(entry)).length
  return {
    records,
    leftOut: entries.flatMap(({ id, next, file }) => (file && !next ? [{ id, structure: file }] : [])),
    items,
    questions,
    isPending,
    counts: { kept: tally(({ mine, file }) => mine && file), added: tally(({ mine, next }) => !mine && next), removed: tally(({ mine, next }) => mine && !next) },
    edited,
  }
}

/** Le portrait garde son image, mais ne cite plus une photo qui n'est plus sur la fiche. */
function withPortrait(person: GedcomStructure): GedcomStructure {
  const at = person.children.findIndex(({ tag }) => tag === PORTRAIT_TAG)
  const source = at < 0 ? undefined : childOf(person.children[at]!, 'OBJE')
  if (!source || person.children.some(({ tag, pointer }) => tag === 'OBJE' && pointer === source.pointer)) return person
  const line = person.children[at]!
  return { ...person, children: person.children.with(at, { ...line, children: line.children.filter((child) => child !== source) }) }
}

function findEdited({ records, photos }: MergeSource): Set<number> {
  const xrefs = new Set(records.flatMap(({ id, mine }) => (photos.has(id) ? (mine?.xref ?? []) : [])))
  const plain = (one: Node): Node => one && { ...one, children: one.children.filter(({ tag, pointer }) => tag !== PORTRAIT_TAG && !(tag === 'OBJE' && pointer !== undefined && xrefs.has(pointer))) }
  return new Set(records.flatMap(({ id, base, mine }) => {
    if (base === mine || photos.has(id)) return []
    const { tag } = (mine ?? base)!
    return (base ? !isSame(plain(base), plain(mine)) : tag === 'INDI' || tag === 'FAM') ? [id] : []
  }))
}
