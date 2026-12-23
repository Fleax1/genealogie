import { branchOf, readShareBranch, type ShareBranch } from '../tree/branch.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { EditError, isFields, rebuild, structure } from '../edit/edit.ts'
import { childOf, VOID_POINTER, type GedcomStructure } from '../gedcom/model.ts'
import { FILE_TYPES, PHOTO_FOLDER, PORTRAIT_TAG, readPortrait, typeOfFile } from '../edit/photos.ts'
import { citeByName, Draft, EMPTY_FAMILY_TAGS, isRole, link, nameOf, type RecordDraft, type RecordStore } from '../edit/relatives.ts'

/**
 * Copier des personnes d'un arbre dans un autre, avec tout ce qu'elles citent. L'arbre de départ est seulement lu.
 *
 * Une personne déjà présente dans l'arbre d'arrivée n'est pas copiée et garde ses informations : elle reçoit seulement les
 * liens de famille qui la rattachent à celles qui arrivent.
 */

export type CopyChoice = ShareBranch | { kind: 'person'; personId: number }
export type CopyKind = CopyChoice['kind']

/** undefined si la demande n'a pas la bonne forme. */
export function readCopyChoice(value: unknown): CopyChoice | undefined {
  if (!isFields(value)) return undefined
  const { kind, personId } = value
  return kind === 'person' && Number.isSafeInteger(personId) ? { kind, personId: personId as number } : readShareBranch(value)
}

/** Personnes que désigne ce choix. undefined si celle d'où il part n'est plus dans l'arbre. */
export function branchToCopy(tree: TreeIndex, choice: CopyChoice): number[] | undefined {
  if (choice.kind === 'person') return tree.personOf.has(choice.personId) ? [choice.personId] : undefined
  const branch = branchOf(tree, choice)
  return branch && [...branch.people]
}

export interface CopyTarget extends RecordStore {
  /** Toutes les fiches d'une sorte. */
  ofKind: (tag: string) => { id: number; structure: GedcomStructure }[]
}
/** Fichier que la copie doit emporter : celui d'une image, par son rang dans la fiche, ou celui d'un portrait. */
export type CopiedFile = { recordId: number; position: number } | { portrait: string }

export interface CopyRequest {
  source: RecordStore
  target: CopyTarget
  /** Personnes à copier, dans l'arbre de départ. */
  people: readonly number[]
  /** Personnes de l'arbre de départ déjà dans l'autre, choisies ou non. */
  present: ReadonlyMap<number, number>
  /** Sources, images, notes et dépôts qu'une copie précédente a déjà apportés. */
  known: ReadonlyMap<number, number>
  /** Nom du fichier une fois copié. undefined s'il ne peut pas l'être. */
  nameFile: (file: CopiedFile) => string | undefined
}
export interface CopyCounts {
  people: number
  families: number
  sources: number
  media: number
  /** Dépôts, notes partagées, et ce que l'appli ne connaît pas. */
  others: number
  /** Déjà dans l'arbre d'arrivée : la copie les cite, sans les ajouter. */
  reused: number
}
export interface PreparedCopy {
  records: RecordDraft[]
  /** De chaque fiche de départ vers sa copie. */
  created: (readonly [number, number])[]
  counts: CopyCounts
  /** Personnes déjà là, avec d'autres parents que dans l'arbre de départ : elles gardent les leurs. */
  apart: number[]
}

/** Une personne de l'arbre de départ, et sa fiche dans l'autre. */
export interface SamePair { personId: number; otherId: number }
export interface CopyInput {
  otherTreeId: number
  choice: CopyChoice
  /** Personnes que l'utilisateur reconnaît dans l'autre arbre. Celles déjà reliées n'ont pas à y être. */
  same: SamePair[]
  /** Versions des deux arbres qu'il a sous les yeux. */
  version: string
  otherVersion: string
}
/** Ce que ferait une copie, avant de la faire. */
export interface CopyPreview {
  counts: CopyCounts
  /** Parmi les personnes choisies, celles qui sont déjà dans l'autre arbre. */
  present: number
  /** Noms des personnes déjà là qui ont d'autres parents. */
  apart: string[]
  /** Images et documents à copier, en octets. */
  size: number
  /** Images dont le fichier manque déjà, ou est hébergé ailleurs. */
  missing: number
  /** Images dans un format que l'appli ne range pas avec ses photos. */
  unsupported: number
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
/** undefined si la demande n'a pas la bonne forme. */
export function readCopyInput({ otherTreeId, choice: wanted, same, version, otherVersion }: Record<string, unknown>): CopyInput | undefined {
  const choice = readCopyChoice(wanted)
  if (!choice || !isId(otherTreeId) || !Array.isArray(same) || typeof version !== 'string' || typeof otherVersion !== 'string') return undefined
  const pairs = same.flatMap((one: unknown): SamePair[] => (isFields(one) && isId(one.personId) && isId(one.otherId) ? [{ personId: one.personId, otherId: one.otherId }] : []))
  return pairs.length === same.length ? { otherTreeId, choice, same: pairs, version, otherVersion } : undefined
}

const PEOPLE = ['INDI', 'FAM']
const FAMILY_LINKS = ['HUSB', 'WIFE', 'CHIL', 'FAMC', 'FAMS']
const isPersonLink = ({ tag, pointer }: GedcomStructure) => (tag === 'FAMC' || tag === 'FAMS') && pointer !== undefined && pointer !== VOID_POINTER
/** Ce qui ne dit rien du contenu : une même source en diffère d'un fichier à l'autre. */
const IDENTITY_TAGS = ['CHAN', 'CREA', 'UID']
const printOf = ({ tag, payload, pointer, children }: GedcomStructure, isRecord = false): string =>
  JSON.stringify([tag, payload?.trim() ?? '', pointer ?? '', children.flatMap((child) => (isRecord && IDENTITY_TAGS.includes(child.tag) ? [] : [printOf(child)]))])

type Role = 'partner' | 'child'
/** Une famille de l'arbre de départ, et la place des siens dans l'autre. */
interface Kin {
  id: number
  partners: number[]
  children: number[]
  /** Famille de l'arbre d'arrivée. */
  into: number
  isNew: boolean
}

/** Lève une EditError si la copie n'est pas possible, ou s'il n'y a rien à copier. */
export function prepareCopy({ source, target, people, present, known, nameFile }: CopyRequest): PreparedCopy {
  // Les liens de famille y sont complétés des deux côtés, en mémoire seulement.
  const [from, to] = [new Draft(source), new Draft(target)]
  const placed = new Map(present)
  const created = new Map<number, number>()
  const isNew = (id: number) => created.has(id)
  const add = (id: number, tag: string) => {
    const copy = to.create(tag, (xref) => ({ ...structure(tag), xref }))
    created.set(id, copy)
    placed.set(id, copy)
    return copy
  }
  for (const id of [...new Set(people)].sort((a, b) => a - b)) if (!present.has(id) && from.get(id, 'INDI')) add(id, 'INDI')
  if (created.size === 0) throw new EditError('Tout le monde est déjà dans cet arbre : il n’y a rien à copier.')

  // 1. Familles : celles qui relient deux personnes de l'arbre d'arrivée, ou dont on emporte tous les membres connus.
  const apart = new Set<number>()
  const hasParents = (id: number) => !isNewCopy(id) && target.familiesOf(id).some(({ role }) => role === 'child')
  const originals = new Map([...created].map(([id, copy]) => [copy, id]))
  const isNewCopy = (id: number) => originals.has(id)
  const kin: Kin[] = []
  const touched = [...new Set([...created.keys()].flatMap((id) => source.familiesOf(id).map((family) => family.id)))].sort((a, b) => a - b)
  for (const id of touched) {
    const [partners, children] = [from.members(id, 'partner'), from.members(id, 'child')]
    const members = new Set([...partners, ...children])
    const kept = [...members].filter((one) => placed.has(one)).length
    if (kept < 2 && kept !== members.size) continue
    const here = (list: number[]) => list.filter((one) => placed.has(one))
    const found = findFamily(here(partners), here(children))
    kin.push({ id, partners: here(partners), children: here(children), into: found ?? 0, isNew: found === undefined })
  }
  /** Lu sans rien compléter : une famille sans rapport avec la copie reste comme elle est. */
  function partnersOf(id: number): number[] {
    return [...new Set(target.members(id).flatMap((one) => (one.role === 'partner' ? [one.id] : [])))]
  }
  /** Famille de l'arbre d'arrivée qui est la même : ce couple, ou celle d'un enfant déjà là si ses parents s'accordent. */
  function findFamily(partners: readonly number[], children: readonly number[]): number | undefined {
    const [a, b, ...more] = partners.map((one) => placed.get(one)!)
    if (a !== undefined && b !== undefined && more.length === 0 && !isNewCopy(a) && !isNewCopy(b)) {
      const union = target.familiesOf(a).find(({ id, role }) => role === 'partner' && partnersOf(id).length === 2 && partnersOf(id).includes(b))
      if (union) return union.id
    }
    const wanted = partners.map((one) => placed.get(one)!)
    return children.filter((one) => !isNew(one)).flatMap((one) => target.familiesOf(placed.get(one)!))
      .find(({ id, role }) => role === 'child' && agrees(partnersOf(id), wanted))?.id
  }
  function sexOf(id: number) {
    const original = originals.get(id)
    return childOf(original === undefined ? to.get(id, 'INDI') : from.get(original, 'INDI'), 'SEX')?.payload
  }
  function agrees(known: readonly number[], wanted: readonly number[]): boolean {
    const missing = wanted.filter((one) => !known.includes(one))
    if (missing.length === 0 || known.every((one) => wanted.includes(one))) return true
    if (known.length + missing.length > 2) return false
    // Un parent connu de chaque côté : le père ici, la mère là. Deux pères ne vont pas ensemble.
    const [mine, theirs] = [sexOf(known[0]!), sexOf(missing[0]!)]
    return (mine === 'M' && theirs === 'F') || (mine === 'F' && theirs === 'M')
  }
  const familyOf = new Map<number, Kin>()
  for (const one of kin) {
    // Un enfant déjà là garde ses parents. Il n'est rattaché que s'il n'en avait pas, ou si c'est la même famille.
    one.children = one.children.filter((child) => {
      const id = placed.get(child)!
      if (!hasParents(id) || (!one.isNew && to.members(one.into, 'child').includes(id))) return true
      apart.add(id)
      return false
    })
    // Sans lui, elle peut ne plus relier personne.
    const size = one.partners.length + one.children.length
    if (one.isNew && size < Math.min(2, new Set([...from.members(one.id, 'partner'), ...from.members(one.id, 'child')]).size) && from.isBare(one.id)) continue
    if (one.isNew) one.into = add(one.id, 'FAM')
    familyOf.set(one.id, one)
  }

  // 2. Contenu des fiches : chaque lien vise la copie, ou la fiche déjà là.
  const reused = new Set<number>()
  const active = new Set<number>()
  const twins = new Map<string, Map<string, number>>()
  const twinOf = (copy: GedcomStructure) => {
    // Une image se reconnaît à son fichier, pas à sa fiche.
    if (copy.tag === 'OBJE') return undefined
    let own = twins.get(copy.tag)
    if (!own) twins.set(copy.tag, (own = new Map(target.ofKind(copy.tag).map(({ id, structure: one }) => [printOf(one, true), id]))))
    return own.get(printOf(copy, true))
  }
  const xrefOf = (id: number) => to.xref(id, to.record(id)!.tag as 'SOUR')
  /** Copie une source, une image, une note ou un dépôt, avec ce qu'il cite. */
  const carry = (id: number, original: GedcomStructure): number => {
    const done = placed.get(id)
    if (done !== undefined) return done
    const earlier = known.get(id)
    if (earlier !== undefined && target.read(earlier)?.tag === original.tag) {
      reused.add(earlier)
      placed.set(id, earlier)
      return earlier
    }
    // Deux fiches qui se citent l'une l'autre : la place est prise avant le contenu.
    if (active.has(id)) return add(id, original.tag)
    active.add(id)
    const copy = visit(original.tag === 'OBJE' ? withFiles(id, original) : original)
    active.delete(id)
    const twin = placed.has(id) ? undefined : twinOf(copy)
    if (twin !== undefined) {
      reused.add(twin)
      placed.set(id, twin)
      return twin
    }
    const own = placed.get(id) ?? add(id, original.tag)
    to.set(own, { ...copy, xref: to.record(own)!.xref! })
    return own
  }
  const withFiles = (recordId: number, record: GedcomStructure): GedcomStructure => {
    let position = 0
    return {
      ...record, children: record.children.map((file) => {
        if (file.tag !== 'FILE' || !file.payload) return file
        const name = nameFile({ recordId, position: position++ })
        if (name === undefined) return file
        const form = childOf(file, 'FORM')
        const own = { ...(form ?? structure('FORM')), payload: FILE_TYPES[typeOfFile(name)] }
        const next = { ...file, payload: `${PHOTO_FOLDER}/${name}`, children: form ? file.children.map((child) => (child === form ? own : child)) : [own, ...file.children] }
        delete next.original
        return next
      }),
    }
  }
  const relink = (one: GedcomStructure): GedcomStructure[] => {
    const { pointer, tag } = one
    if (pointer === undefined || pointer === VOID_POINTER) return [one]
    const id = source.idOf(pointer)
    const record = id === undefined ? undefined : from.record(id)
    // Un identifiant inconnu ici pourrait désigner quelqu'un d'autre là-bas.
    if (id === undefined || !record) return [{ ...one, pointer: VOID_POINTER }]
    if (!PEOPLE.includes(record.tag)) return [{ ...one, pointer: xrefOf(carry(id, record)) }]
    const own = record.tag === 'FAM' ? familyOf.get(id)?.into : placed.get(id)
    if (own !== undefined) return [{ ...one, pointer: xrefOf(own) }]
    if (FAMILY_LINKS.includes(tag)) return []
    return [record.tag === 'INDI' ? citeByName(one, nameOf(record)) : { ...one, pointer: VOID_POINTER }]
  }
  const visit = (one: GedcomStructure): GedcomStructure => {
    const children = one.children.flatMap((child) => relink(visit(child)))
    return children.length === one.children.length && children.every((child, rank) => child === one.children[rank]) ? one : { ...one, children }
  }
  const withPortrait = (person: GedcomStructure): GedcomStructure => {
    const portrait = readPortrait(person)
    if (!portrait) return person
    const name = nameFile({ portrait: portrait.name })
    return { ...person, children: person.children.flatMap((child) => (child.tag !== PORTRAIT_TAG ? [child] : name === undefined ? [] : [{ ...child, payload: `${PHOTO_FOLDER}/${name}` }])) }
  }
  const newPeople = [...created].filter(([id]) => from.record(id)!.tag === 'INDI')
  for (const [id, copy] of newPeople) {
    const person = withPortrait(from.get(id, 'INDI'))
    // Une famille déjà là s'écrit des deux côtés, plus bas.
    const own = person.children.filter((child) => !isPersonLink(child) || familyOf.get(source.idOf(child.pointer!) ?? 0)?.isNew)
    to.set(copy, { ...visit(own.length === person.children.length ? person : { ...person, children: own }), xref: to.xref(copy, 'INDI') })
  }

  // 3. Familles.
  /** Le lien vers sa famille, avec ce qu'il dit : nature de la filiation, note. */
  const personLink = ({ id, into }: Kin, person: number, role: Role): GedcomStructure => {
    const tag = role === 'child' ? 'FAMC' : 'FAMS'
    const original = from.get(person, 'INDI').children.find((child) => child.tag === tag && child.pointer !== undefined && source.idOf(child.pointer) === id)
    return link(tag, xrefOf(into), original ? visit(original).children : [])
  }
  for (const one of familyOf.values()) {
    const { id, into, partners, children } = one
    const own = from.get(id, 'FAM')
    const isMember = (child: GedcomStructure) => isRole(child, 'partner') || isRole(child, 'child')
    if (one.isNew) {
      const kept = new Set([...partners, ...children])
      const lines = own.children.filter((child) => !isMember(child) || kept.has(source.idOf(child.pointer!) ?? 0))
      to.set(into, { ...visit({ ...own, children: lines }), xref: to.xref(into, 'FAM') })
      for (const [list, role] of [[partners, 'partner'], [children, 'child']] as const) {
        for (const person of list) if (!isNew(person)) to.set(placed.get(person)!, rebuild(to.get(placed.get(person)!, 'INDI'), new Map(), [personLink(one, person, role)]))
      }
      continue
    }
    const isBare = to.isBare(into)
    for (const [list, role] of [[partners, 'partner'], [children, 'child']] as const) {
      for (const person of list) {
        const copy = placed.get(person)!
        if (to.members(into, role).includes(copy)) continue
        if (role === 'partner') to.addPartner(into, copy)
        else to.addChild(into, copy, 'birth')
        const next = personLink(one, person, role)
        const record = to.get(copy, 'INDI')
        to.set(copy, { ...record, children: record.children.map((child) => (child.tag === next.tag && child.pointer === next.pointer ? next : child)) })
      }
    }
    if (isBare) to.set(into, rebuild(to.get(into, 'FAM'), new Map(), own.children.flatMap((child) => (EMPTY_FAMILY_TAGS.has(child.tag) ? [] : relink(visit(child))))))
  }
  // Seule une personne déjà là peut refermer une boucle.
  for (const { into, partners, children } of familyOf.values()) {
    if ([...partners, ...children].some((one) => !isNew(one))) to.refuseLoop(to.members(into, 'partner'), to.members(into, 'child'))
  }

  const tags = [...created.values()].map((id) => to.record(id)!.tag)
  const count = (tag: string) => tags.filter((one) => one === tag).length
  const counts = { people: count('INDI'), families: count('FAM'), sources: count('SOUR'), media: count('OBJE') }
  return {
    records: to.changes(), created: [...created], apart: [...apart],
    counts: { ...counts, others: tags.length - counts.people - counts.families - counts.sources - counts.media, reused: reused.size },
  }
}
