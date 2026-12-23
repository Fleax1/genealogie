import { parentageOf } from '../tree/ancestors.ts'
import { crossTable, UNKNOWN, type HandoverCount, type JobGrid, type JobGroup, type Selection } from './statistics.ts'
import { searchKey } from '../text/text.ts'

/** Statistiques sur les noms. Seuls les accents et les majuscules sont ignorés : deux orthographes restent deux noms. */

const NO_NAME = new Set(['', 'inconnu', 'inconnue', 'nn', 'n', 'x', 'sans nom', 'sans prenom', 'anonyme'])

/** Premier prénom, tel qu'écrit. « Jean-Baptiste » n'en fait qu'un. */
export function firstNameOf(given: string): string {
  const [first = ''] = given.split(/[\s,]+/).filter((word) => /\p{L}/u.test(word))
  return NO_NAME.has(searchKey(first)) ? '' : first
}

function groupNames(selection: Pick<Selection, 'facts' | 'people'>, read: (person: { given: string; surname: string }) => string): JobGroup[] {
  const groups = new Map<string, { ids: number[]; texts: Map<string, number> }>()
  for (const { id } of selection.people) {
    const text = read(selection.facts.tree.personOf.get(id)!)
    const key = searchKey(text)
    if (NO_NAME.has(key)) continue
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { ids: [], texts: new Map() }))
    group.ids.push(id)
    group.texts.set(text, (group.texts.get(text) ?? 0) + 1)
  }
  return [...groups]
    .map(([key, { ids, texts }]) => {
      const list = [...texts].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count)
      return { key, label: list[0]!.text, ids, texts: list }
    })
    .sort((a, b) => b.ids.length - a.ids.length || a.label.localeCompare(b.label, 'fr'))
}

/** Patronymes, du plus au moins porté. Le nom affiché est l'écriture la plus fréquente. */
export const groupSurnames = (selection: Pick<Selection, 'facts' | 'people'>) => groupNames(selection, ({ surname }) => surname.trim())
/** Premiers prénoms, du plus au moins donné. */
export const groupFirstNames = (selection: Pick<Selection, 'facts' | 'people'>) => groupNames(selection, ({ given }) => firstNameOf(given))

/** Prénoms croisés avec les siècles de naissance. */
export function crossFirstNames({ facts, people }: Selection, groups: readonly JobGroup[], maxRows: number): JobGrid {
  const keyOf = new Map(groups.flatMap(({ key, ids }) => ids.map((id) => [id, key] as const)))
  const items = people.flatMap(({ id }) => (keyOf.has(id) ? [{ id, row: keyOf.get(id)!, column: String(facts.of.get(id)!.century ?? UNKNOWN) }] : []))
  return crossTable(items, groups.slice(0, maxRows).map(({ key }) => key), 'century', Infinity)
}

export const NAMESAKES = ['father', 'mother', 'grandfather', 'grandmother'] as const
export type Namesake = (typeof NAMESAKES)[number]

/** Garçons qui portent le premier prénom de leur père ou d'un grand-père, filles celui de leur mère ou d'une grand-mère. */
export function namesakes({ facts, people, isKept }: Selection): Record<Namesake, HandoverCount> {
  const { tree } = facts
  const counts = Object.fromEntries(NAMESAKES.map((key) => [key, { known: [], same: [] }])) as unknown as Record<Namesake, HandoverCount>
  const nameOf = (id: number) => searchKey(firstNameOf(tree.personOf.get(id)!.given))
  const parentsOf = (id: number) => {
    const parentage = parentageOf(tree, id)
    return parentage && !parentage.isAdoptive ? parentage : undefined
  }
  for (const { id, sex } of people) {
    const [own, parents] = [nameOf(id), parentsOf(id)]
    if (sex === 'U' || !own || !parents) continue
    const role = sex === 'M' ? 'father' : 'mother'
    const elders = [parents.father, parents.mother].flatMap((parent) => (parent === undefined ? [] : [parentsOf(parent)?.[role]]))
    for (const [key, relatives] of [[role, [parents[role]]], [`grand${role}`, elders]] as const) {
      const names = relatives.flatMap((one) => (one !== undefined && one !== id && isKept(one) ? nameOf(one) || [] : []))
      if (names.length === 0) continue
      counts[key].known.push(id)
      if (names.includes(own)) counts[key].same.push(id)
    }
  }
  return counts
}
