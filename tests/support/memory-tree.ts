import { expect } from 'vitest'
import { applyActEdit, type ActEdit, type ActStore } from '../../core/edit/act-entry.ts'
import type { CopyTarget } from '../../core/merge/copy-people.ts'
import { familyLinks, indexRecords } from '../../core/gedcom/family-links.ts'
import { childOf, type GedcomStructure } from '../../core/gedcom/model.ts'
import { applyRelativeEdit, type RecordDraft, type RelativeEdit } from '../../core/edit/relatives.ts'
import { parse, toLines } from './gedcom.ts'

/** Un arbre en mémoire. Les fiches portent leur rang : I1 est la fiche 1, et ainsi de suite dans l'ordre du fichier. */
export class MemoryTree {
  records: Map<number, GedcomStructure>
  #next = 100
  living = new Set<number>()
  photos = new Map<string, number>()
  /** Fiches écrites par un changement : les autres restent comme dans le fichier, qui peut ne noter un lien que d'un côté. */
  #written = new Set<string | undefined>()
  constructor(...lines: string[]) {
    this.records = new Map(parse('7.0', ...lines).records.filter(({ tag }) => tag !== 'HEAD' && tag !== 'TRLR').map((one, at) => [at + 1, one]))
  }
  idOf = (xref: string) => [...this.records].find(([, one]) => one.xref === xref)?.[0]
  links() {
    return familyLinks(indexRecords([...this.records.values()]).byId).map(({ family: familyXref, individual, role }) => ({ family: this.idOf(familyXref)!, individual: this.idOf(individual)!, role }))
  }
  store(): ActStore & CopyTarget {
    const text = (one: GedcomStructure) => JSON.stringify(one)
    return {
      read: (id) => this.records.get(id),
      idOf: this.idOf,
      reserve: (kind) => ({ id: ++this.#next, xref: `@N${kind[0]}${this.#next}@` }),
      freeXref: (kind, id) => `@X${kind[0]}${id}@`,
      members: (id) => this.links().filter((one) => one.family === id).map(({ individual, role }) => ({ id: individual, role })),
      familiesOf: (id) => this.links().filter((one) => one.individual === id).map(({ family: own, role }) => ({ id: own, role })),
      citing: (xref) => [...this.records].filter(([, one]) => text(one).includes(`"pointer":"${xref}"`)).map(([id]) => id),
      photoOf: (xref) => this.photos.get(xref),
      isLiving: (id) => this.living.has(id),
      ofKind: (tag) => [...this.records].flatMap(([id, one]) => (one.tag === tag ? [{ id, structure: one }] : [])),
      repositories: () => [...this.records.values()].flatMap((one) => (one.tag === 'REPO' ? [{ xref: one.xref!, name: childOf(one, 'NAME')?.payload ?? '' }] : [])),
    }
  }
  apply(edit: RelativeEdit) {
    const change = applyRelativeEdit(this.store(), edit)
    this.write(change.records)
    return change
  }
  /** `images` : noms des fichiers envoyés avec l'acte. */
  act(edit: ActEdit, images: readonly string[] = []) {
    const change = applyActEdit(this.store(), edit, images)
    this.write(change.records)
    for (const { recordId, after } of change.records) if (after?.tag === 'OBJE') this.photos.set(after.xref!, recordId)
    return change
  }
  write(list: readonly RecordDraft[]) {
    for (const { recordId, before, after } of list) {
      expect(this.records.get(recordId) ?? null).toBe(before)
      this.#written.add(after?.xref)
      if (after) this.records.set(recordId, after)
      else this.records.delete(recordId)
    }
  }
  lines = (id: number) => toLines([this.records.get(id)!])
  /** Chaque lien d'une famille modifiée est noté des deux côtés, et aucun ne vise une fiche absente. */
  expectSound() {
    const known = new Set([...this.records.values()].map(({ xref }) => xref))
    const pointers = (one: GedcomStructure): string[] => one.children.flatMap((child) => [...(child.pointer ? [child.pointer] : []), ...pointers(child)])
    for (const one of this.records.values()) for (const pointer of pointers(one)) expect(pointer === '@VOID@' || known.has(pointer)).toBe(true)
    const links = familyLinks(indexRecords([...this.records.values()]).byId)
    expect(links.filter(({ family: own, inFamily, inIndividual }) => this.#written.has(own) && !(inFamily && inIndividual))).toEqual([])
  }
}
