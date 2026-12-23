/**
 * Boucles de filiation : groupes de personnes qui sont leurs propres ancêtres.
 * Parcours itératif (Tarjan), pour ne pas dépendre de la profondeur de l'arbre.
 */
export function findParentLoops(parentsOf: ReadonlyMap<string, readonly string[]>): string[][] {
  const loops: string[][] = []
  const order = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()

  const enter = (person: string) => {
    order.set(person, order.size)
    low.set(person, order.size - 1)
    stack.push(person)
    onStack.add(person)
    return { person, next: 0 }
  }
  const lower = (person: string, value: number) =>
    low.set(person, Math.min(low.get(person) ?? value, value))

  for (const root of parentsOf.keys()) {
    if (order.has(root)) continue
    const path = [enter(root)]
    while (path.length > 0) {
      const frame = path[path.length - 1]!
      const parent = parentsOf.get(frame.person)?.[frame.next++]
      if (parent !== undefined) {
        const seen = order.get(parent)
        if (seen === undefined) path.push(enter(parent))
        else if (onStack.has(parent)) lower(frame.person, seen)
        continue
      }
      path.pop()
      const reached = low.get(frame.person)!
      const caller = path.at(-1)
      if (caller) lower(caller.person, reached)
      if (reached !== order.get(frame.person)) continue
      const group = stack.splice(stack.lastIndexOf(frame.person))
      for (const person of group) onStack.delete(person)
      const isLoop = group.length > 1 || parentsOf.get(frame.person)?.includes(frame.person)
      if (isLoop) loops.push(group)
    }
  }
  return loops
}
