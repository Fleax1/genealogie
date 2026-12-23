import { momentOf } from './birth-order.ts'
import { relativesOf, type TreeIndex } from './compact.ts'
import { eventLabel } from '../text/labels.ts'
import { ofPerson, shortGiven } from '../text/names.ts'
import type { Attachments, EventDetails, PersonDetails } from './person-details.ts'

/** Une étape de la vie : un événement de la fiche, ou la naissance d'un enfant. */
export type LifeStep = { kind: 'event'; event: EventDetails } | { kind: 'child'; personId: number; title: string; date: string; place?: string }

/** Les événements gardent leur ordre. Un enfant sans date n'y a pas de place : il reste dans la famille. */
export function lifeLine(tree: TreeIndex, personId: number, events: readonly EventDetails[]): LifeStep[] {
  const children = new Map(relativesOf(tree, personId).unions.flatMap((union) => union.children).map((one) => [one.id, one]))
  const births = [...children.values()].flatMap(({ id, given, birth }) => {
    const at = momentOf(birth)
    if (at === undefined || birth?.date === undefined) return []
    const place = birth.place === undefined ? undefined : tree.places[birth.place]
    const title = `${eventLabel(birth.tag ?? 'BIRT')} ${ofPerson(shortGiven(given).split(' ')[0] || 'Sans nom')}`
    return [{ at, step: { kind: 'child' as const, personId: id, title, date: birth.date, ...(place && { place }) } }]
  }).toSorted((a, b) => a.at - b.at)

  const steps: LifeStep[] = []
  let next = 0
  for (const event of events) {
    const isStart = ['BIRT', 'CHR', 'BAPM'].includes(event.tag)
    const at = momentOf(event) ?? (isStart ? -Infinity : Infinity)
    while (next < births.length && births[next]!.at < at) steps.push(births[next++]!.step)
    steps.push({ kind: 'event', event })
  }
  return [...steps, ...births.slice(next).map(({ step }) => step)]
}

export interface CitedAct {
  /** Absent si la source n'est pas dans le fichier. */
  actId?: number
  title: string
  pages: string[]
  /** Ce qu'il prouve : « Naissance », « Nom »… */
  uses: string[]
}

/** Actes et sources cités par une fiche, chacun une seule fois. */
export function citedActs({ names, events, unions, about }: PersonDetails): CitedAct[] {
  const acts = new Map<string, CitedAct>()
  const add = (use: string, { citations, notes }: Attachments) => {
    for (const { actId, title, page } of [...citations, ...notes.flatMap((note) => note.citations)]) {
      const key = actId === undefined ? `t${title}` : String(actId)
      const act = acts.get(key) ?? { ...(actId !== undefined && { actId }), title, pages: [], uses: [] }
      acts.set(key, act)
      if (page && !act.pages.includes(page)) act.pages.push(page)
      if (!act.uses.includes(use)) act.uses.push(use)
    }
  }
  for (const name of names) add('Nom', name)
  for (const event of events) add(event.label, event)
  for (const union of unions) add('Union', union)
  add('Fiche entière', about)
  return [...acts.values()]
}
