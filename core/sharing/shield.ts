import { isInBranch, type Branch } from '../tree/branch.ts'
import { relativesOf, type TreeIndex } from '../tree/compact.ts'
import { childOf, VOID_POINTER, type GedcomStructure } from '../gedcom/model.ts'
import { readName } from '../gedcom/project.ts'
import type { StoredRecord } from '../tree/person-details.ts'
import { searchKey } from '../text/text.ts'

/**
 * Retire des fiches ce qui parle d'une personne masquée : notes, sources, images, témoins. Une personne est masquée parce
 * qu'elle est vivante, ou parce qu'elle est en dehors de la branche partagée.
 * Deux règles : un document cité par la fiche ou l'union d'une personne masquée ne sort plus nulle part, et un texte
 * qui la nomme est retiré. Dans le doute, l'information est retirée. Un texte qui parle d'elle sans la nommer ne peut
 * pas être reconnu.
 */
export interface Shield {
  /** Personnes masquées, vivantes ou hors de la branche. */
  hidden: ReadonlySet<number>
  /** Seule branche partagée. Hors d'elle, une personne masquée n'a même pas de fiche anonyme : elle n'existe pas. */
  branch?: Branch
  /** Unions dont un conjoint est masqué, ou hors de la branche : rien n'en est montré. */
  hiddenFamilies: ReadonlySet<number>
  /** Images qu'une fiche visible montre encore. Aucune autre n'est servie. */
  media: ReadonlySet<number>
  /** Sources, images et notes partagées qu'une fiche visible cite encore. */
  documents: ReadonlySet<number>
  /** Vrai si le texte nomme une personne masquée. */
  isRevealing(text: string): boolean
  /** La même structure si rien n'est à retirer. `hostId` est la personne ou la famille dont c'est la fiche. */
  clean(structure: GedcomStructure, hostId?: number): GedcomStructure
}

export interface ShieldSource {
  tree: TreeIndex
  /** Personnes vivantes à masquer. */
  living: ReadonlySet<number>
  /** Seule branche à montrer. Absente : tout l'arbre. */
  branch?: Branch | undefined
  /** Personnes et familles. Relues à chaque appel, pour ne pas garder un grand arbre en mémoire. */
  hosts(): Iterable<StoredRecord>
  /** Sources, images et notes partagées, dans l'ordre du fichier. */
  shared(): Iterable<StoredRecord>
}

/** Textes qui ne citent personne, ou le nom de la personne elle-même. */
const PLAIN_TAGS = new Set(['NAME', 'GIVN', 'SURN', 'NICK', 'SPFX', 'NPFX', 'NSFX', 'DATE', 'PLAC', 'SEX', 'FORM', 'MIME', 'LANG'])
const MIN_LENGTH = 2

/** Mots d'un texte, y compris dans un nom de fichier comme « TemoinJean1950.jpg ». */
const wordsOf = (text: string) =>
  searchKey(text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2').replace(/(\d)(\p{L})/gu, '$1 $2')).split(' ').filter(Boolean)
const startsAt = (words: readonly string[], position: number, part: readonly string[]) => part.every((word, offset) => words[position + offset] === word)
const contains = (words: readonly string[], part: readonly string[]) => words.some((_, position) => startsAt(words, position, part))

/** Noms des personnes masquées, rangés par le premier mot du nom de famille. */
class Names {
  readonly #bySurname = new Map<string, { surname: string[]; given: Set<string> }[]>()

  add(surname: readonly string[], given: readonly string[]) {
    const [first] = surname
    if (first === undefined) return
    const list = this.#bySurname.get(first) ?? []
    list.push({ surname: [...surname], given: new Set(given.filter((word) => word.length >= MIN_LENGTH)) })
    this.#bySurname.set(first, list)
  }

  /** Vrai si le texte contient le nom et l'un des prénoms d'une même personne. */
  isIn(words: readonly string[]): boolean {
    return words.some((word, position) =>
      this.#bySurname.get(word)?.some(({ surname, given }) => startsAt(words, position, surname) && words.some((one) => given.has(one))))
  }
}

function* pointersIn(structure: GedcomStructure): Generator<string> {
  if (structure.pointer !== undefined) yield structure.pointer
  for (const child of structure.children) yield* pointersIn(child)
}

export function buildShield({ tree, living, branch, hosts, shared }: ShieldSource): Shield {
  const hidden = new Set(living)
  if (branch) for (const { id } of tree.people) if (!branch.people.has(id)) hidden.add(id)
  const documents = new Map<string, StoredRecord>()
  for (const record of shared()) {
    const { xref } = record.structure
    if (xref !== undefined && !documents.has(xref)) documents.set(xref, record)
  }
  const names = new Names()
  /** Prénoms d'usage des personnes masquées. */
  const callNames = new Map<number, string[][]>()
  const hiddenXrefs = new Set<string>()
  /** Documents qui ne sortent plus. */
  const withheld = new Set<string>()
  const withholdFrom = (structure: GedcomStructure) => {
    for (const pointer of pointersIn(structure)) if (documents.has(pointer)) withheld.add(pointer)
  }
  const hiddenFamilies = new Set([...hidden].flatMap((id) => (tree.unions.get(id) ?? []).map((family) => family.id)))
  const isOutside = (id: number) => branch !== undefined && !isInBranch(branch, id)
  const isHiddenHost = (id: number) => hidden.has(id) || hiddenFamilies.has(id)

  for (const { id, structure } of hosts()) {
    if (structure.tag === 'FAM' && isOutside(id)) hiddenFamilies.add(id)
    if (!isHiddenHost(id)) continue
    withholdFrom(structure)
    // Une famille masquée garde sa place dans l'arbre, sauf hors de la branche.
    if (structure.xref && (hidden.has(id) || isOutside(id))) hiddenXrefs.add(structure.xref)
    if (!hidden.has(id)) continue
    const own: string[][] = []
    for (const name of structure.children.filter(({ tag }) => tag === 'NAME')) {
      const { given, surname } = readName(name)
      const nicknames = name.children.flatMap(({ tag, payload }) => (tag === 'NICK' && payload ? [wordsOf(payload)] : []))
      names.add(wordsOf(surname), [...wordsOf(given), ...nicknames.flat()])
      own.push(wordsOf(given.split(' ')[0] ?? ''), ...nicknames)
    }
    callNames.set(id, own.filter((words) => words.join('').length >= MIN_LENGTH))
  }

  /** Prénoms qui suffisent à désigner quelqu'un sur la fiche d'un proche : « avec ses petits-enfants, Léa et Tom ». */
  const near = new Map<number, string[][]>()
  const nearestTo = (id: number) => {
    const { parents, unions, siblings, halfSiblings } = relativesOf(tree, id)
    return [...parents.flatMap(({ people }) => people), ...unions.flatMap(({ partners, children }) => [...partners, ...children]), ...siblings, ...halfSiblings].map((one) => one.id)
  }
  for (const [id, own] of callNames) {
    const around = new Set(nearestTo(id).flatMap((one) => [one, ...nearestTo(one)]))
    const families = [...around].flatMap((one) => (tree.unions.get(one) ?? []).map((family) => family.id))
    for (const host of [...around, ...new Set(families)]) near.set(host, [...(near.get(host) ?? []), ...own])
  }

  const reveals = (text: string, close: readonly (readonly string[])[] = []) => {
    const words = wordsOf(text)
    return names.isIn(words) || close.some((name) => contains(words, name))
  }
  const isSafe = ({ tag, payload, pointer, children }: GedcomStructure, close: readonly string[][] | undefined): boolean => {
    if (pointer !== undefined) {
      // Une photo part avec sa légende : si le texte nomme quelqu'un, il est sans doute dessus.
      const isNamed = tag === 'OBJE' && children.some((child) => child.tag === 'TITL' && child.payload && reveals(child.payload, close))
      return !hiddenXrefs.has(pointer) && !withheld.has(pointer) && !isNamed
    }
    if (payload && !PLAIN_TAGS.has(tag) && reveals(payload, close)) return false
    // Un événement nommé d'après quelqu'un, « Naissance de Léa », ne garde pas sa date.
    return children.every((child) => child.tag !== 'TYPE' || !child.payload || !reveals(child.payload, close))
  }
  const clean = (structure: GedcomStructure, close: readonly string[][] | undefined, onDrop?: (dropped: GedcomStructure) => void): GedcomStructure => {
    let isChanged = false
    const children = structure.children.flatMap((child) => {
      if (!isSafe(child, close)) {
        onDrop?.(child)
        isChanged = true
        return []
      }
      const cleaned = clean(child, close, onDrop)
      if (cleaned !== child) isChanged = true
      // Un témoin hors de l'arbre n'est connu que par son texte : sans lui, il ne reste rien à dire.
      if (cleaned !== child && child.tag === 'ASSO' && (child.pointer ?? VOID_POINTER) === VOID_POINTER && !childOf(cleaned, 'PHRASE')) return []
      return [cleaned]
    })
    return isChanged ? { ...structure, children } : structure
  }

  /** Documents atteints depuis une liste, de proche en proche. */
  const reach = (from: Iterable<string>, isOpen: (xref: string) => boolean = () => true) => {
    const found = new Set([...from].filter((xref) => documents.has(xref) && isOpen(xref)))
    for (const xref of found) for (const next of pointersIn(documents.get(xref)!.structure)) if (documents.has(next) && isOpen(next)) found.add(next)
    return found
  }
  const mentions = ({ tag, payload, children }: GedcomStructure, close?: readonly string[][]): boolean =>
    (payload !== undefined && !PLAIN_TAGS.has(tag) && reveals(payload, close)) || children.some((child) => mentions(child, close))
  for (const [xref, { structure }] of documents) if (mentions(structure)) withheld.add(xref)

  const kept = new Set<string>()
  for (const { id, structure } of hosts()) {
    if (isHiddenHost(id)) continue
    const close = near.get(id)
    if (close) for (const xref of reach(pointersIn(structure))) if (mentions(documents.get(xref)!.structure, close)) withheld.add(xref)
    const cleaned = clean(structure, close, withholdFrom)
    for (const pointer of pointersIn(cleaned)) if (documents.has(pointer)) kept.add(pointer)
  }
  for (const xref of reach(withheld)) withheld.add(xref)

  const shown = reach(kept, (xref) => !withheld.has(xref))
  return {
    hidden,
    ...(branch && { branch }),
    hiddenFamilies,
    media: new Set([...shown].map((xref) => documents.get(xref)!).filter(({ structure }) => structure.tag === 'OBJE').map(({ id }) => id)),
    documents: new Set([...shown].map((xref) => documents.get(xref)!.id)),
    isRevealing: (text) => reveals(text),
    clean: (structure, hostId) => clean(structure, hostId === undefined ? undefined : near.get(hostId)),
  }
}
