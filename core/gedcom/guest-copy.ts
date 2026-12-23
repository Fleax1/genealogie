import type { CompactFamily, CompactTree } from '../tree/compact.ts'
import { structure } from '../edit/edit.ts'
import { HIDDEN_NAME } from '../text/names.ts'
import { PORTRAIT_TAG, readPortrait } from '../edit/photos.ts'
import type { Shield } from '../sharing/shield.ts'
import { APP_TAGS } from './app-lines.ts'
import type { ExportSource } from './export.ts'
import { VOID_POINTER, type GedcomStructure } from './model.ts'

/**
 * Copie d'un arbre pour un invité : exactement ce que l'application lui montre. L'en-tête du fichier d'origine, qui peut
 * nommer son auteur, les coordonnées et les lignes d'autres logiciels n'y sont pas. Sans le droit de voir les personnes
 * vivantes, elles deviennent des fiches anonymes qui gardent les filiations. Hors de la branche partagée, il ne reste rien.
 */

/** Ce qu'une copie peut contenir. Tout autre enregistrement reste dans l'application. */
const PEOPLE = ['INDI', 'FAM']
const DOCUMENTS = ['SOUR', 'OBJE', 'SNOTE', 'REPO']
/** Coordonnées : les fiches ne les montrent pas. */
const CONTACTS = ['PHON', 'EMAIL', 'FAX', 'WWW']

/** L'arbre masqué, et ce qui est retiré des fiches. */
export interface GuestView {
  shield: Shield
  tree: CompactTree
}

const pointTo = (tag: string, pointer: string): GedcomStructure => ({ ...structure(tag), pointer })

function* pointersOf(one: GedcomStructure): Generator<string> {
  if (one.pointer !== undefined) yield one.pointer
  for (const child of one.children) yield* pointersOf(child)
}

/** Remplace les personnes masquées par des fiches anonymes, sans celles hors de la branche, et retire partout ce qui parle d'elles. */
function hide(source: ExportSource, { shield, tree }: GuestView): ExportSource {
  const xrefOf = new Map(source.records.map(({ id, structure: { xref } }) => [id, xref]))
  // Un identifiant en double désigne la première fiche, comme partout.
  const idOf = new Map<string, number>()
  for (const { id, structure: { xref } } of source.records) if (xref !== undefined && !idOf.has(xref)) idOf.set(xref, id)
  const people = new Map(tree.people.map((person) => [person.id, person]))
  const families = new Map(tree.families.map((family) => [family.id, family]))
  /** Familles des personnes masquées, préparées d'avance : un grand arbre en a beaucoup. */
  const links = new Map<number, GedcomStructure[]>()
  for (const [role, tag] of [['children', 'FAMC'], ['partners', 'FAMS']] as const) {
    for (const family of tree.families) {
      const xref = xrefOf.get(family.id)
      if (xref !== undefined) for (const id of family[role]) if (shield.hidden.has(id)) links.set(id, [...(links.get(id) ?? []), pointTo(tag, xref)])
    }
  }

  const anonymous = (id: number, xref: string | undefined): GedcomStructure => {
    const sex = people.get(id)?.sex
    return { ...structure('INDI', undefined, [structure('NAME', HIDDEN_NAME), ...(sex ? [structure('SEX', sex)] : []), ...(links.get(id) ?? [])]), ...(xref !== undefined && { xref }) }
  }
  const isMember = (family: CompactFamily | undefined, tag: string, id: number | undefined) =>
    family !== undefined && id !== undefined && family[tag === 'CHIL' || tag === 'FAMC' ? 'children' : 'partners'].includes(id)

  const person = (id: number, original: GedcomStructure): GedcomStructure | undefined => {
    if (!people.has(id)) return undefined
    if (shield.hidden.has(id)) return anonymous(id, original.xref)
    const portrait = readPortrait(original)
    const photo = portrait?.source === undefined ? undefined : idOf.get(portrait.source)
    const showsPortrait = photo !== undefined && shield.media.has(photo)
    const cleaned = shield.clean(original, id)
    return { ...cleaned, children: cleaned.children.filter(({ tag, pointer }) => {
      if (tag === PORTRAIT_TAG) return showsPortrait
      return (tag !== 'FAMC' && tag !== 'FAMS') || (pointer !== undefined && isMember(families.get(idOf.get(pointer) ?? -1), tag, id))
    }) }
  }
  const family = (id: number, original: GedcomStructure): GedcomStructure | undefined => {
    const shown = families.get(id)
    if (!shown) return undefined
    const isHidden = shield.hiddenFamilies.has(id)
    const cleaned = isHidden ? undefined : shield.clean(original, id)
    const isLink = ({ tag }: GedcomStructure) => tag === 'HUSB' || tag === 'WIFE' || tag === 'CHIL'
    const members = original.children.filter(isLink).flatMap(({ tag, pointer }) => {
      const member = pointer === undefined ? undefined : idOf.get(pointer)
      if (!isMember(shown, tag, member)) return []
      const kept = shield.hidden.has(member!) ? undefined : cleaned?.children.find((child) => child.tag === tag && child.pointer === pointer)
      return [kept ?? pointTo(tag, pointer!)]
    })
    return { ...original, children: [...members, ...(cleaned?.children.filter((child) => !isLink(child)) ?? [])] }
  }

  const places = new Set(tree.places)
  return {
    ...source,
    records: source.records.flatMap(({ id, structure: original }) => {
      const { tag } = original
      if (DOCUMENTS.includes(tag) && tag !== 'REPO' && !shield.documents.has(id)) return []
      const shown = tag === 'INDI' ? person(id, original) : tag === 'FAM' ? family(id, original) : shield.clean(original)
      return shown ? [{ id, structure: shown }] : []
    }),
    ignored: new Map([...source.ignored].filter(([id]) => !shield.hidden.has(id))),
    places: source.places.filter(({ place }) => places.has(place)),
    // Un identifiant comme « @LEA@ » nommerait quelqu'un.
    renamesAll: true,
  }
}

/** Absente : cet invité voit les personnes vivantes. */
export function guestCopy(source: ExportSource, view?: GuestView): ExportSource {
  const { records, ...rest } = view ? hide(source, view) : source
  const byXref = new Map<string, GedcomStructure>()
  for (const { structure: record } of records) if (record.xref !== undefined && !byXref.has(record.xref)) byXref.set(record.xref, record)

  const trim = (one: GedcomStructure): GedcomStructure => {
    const children = one.children.filter(({ tag, pointer }) => {
      if (CONTACTS.includes(tag) || (tag.startsWith('_') && !APP_TAGS.has(tag))) return false
      const target = pointer === undefined || pointer === VOID_POINTER ? undefined : byXref.get(pointer)
      return !target || [...PEOPLE, ...DOCUMENTS].includes(target.tag)
    }).map(trim)
    return children.length === one.children.length && children.every((child, rank) => child === one.children[rank]) ? one : { ...one, children }
  }

  // Les fiches, les actes, puis les seuls documents qu'ils citent encore.
  const kept = new Map<GedcomStructure, GedcomStructure>()
  const waiting = records.map(({ structure: record }) => record).filter(({ tag }) => PEOPLE.includes(tag) || tag === 'SOUR')
  for (let record = waiting.pop(); record; record = waiting.pop()) {
    if (kept.has(record)) continue
    const trimmed = trim(record)
    kept.set(record, trimmed)
    for (const pointer of pointersOf(trimmed)) {
      const target = byXref.get(pointer)
      if (target && DOCUMENTS.includes(target.tag)) waiting.push(target)
    }
  }
  return { ...rest, records: records.flatMap(({ id, structure: record }) => (kept.has(record) ? [{ id, structure: kept.get(record)! }] : [])) }
}
