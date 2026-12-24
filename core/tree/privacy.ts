import { filiationsOf } from './ancestors.ts'
import { keepBranch } from './branch.ts'
import { indexTree, type CompactEvent, type CompactFamily, type CompactPerson, type CompactSign, type CompactTree, type TreeIndex } from './compact.ts'
import { parseDate } from '../dates/dates.ts'
import { LIFE_YEARS, YEAR } from '../research/missing.ts'
import { HIDDEN_NAME } from '../text/names.ts'
import type { Shield } from '../sharing/shield.ts'

/**
 * Personnes présumées vivantes, pour la confidentialité : sans décès connu ni cité dans un acte, et nées il y a moins de 100 ans
 * ou impossibles à dater. Seule définition de l'appli. Aucune moyenne n'est utilisée, contrairement à core/research/missing.ts :
 * une personne sans date n'est tenue pour ancienne que si un fait le prouve, son mariage ou la naissance d'un
 * descendant par le sang il y a plus de 100 ans. `today` est un jour julien.
 */
export function livingPeople(tree: TreeIndex, today: number): Set<number> {
  const limit = today - LIFE_YEARS * YEAR
  const latest = (event: CompactEvent | undefined) => (event?.date ? parseDate(event.date)?.max : undefined) ?? Infinity
  const recent = new Set<number>()
  const old: number[] = []
  for (const person of tree.people) {
    const born = person.birth?.date ? parseDate(person.birth.date) : null
    // La naissance donnée par la fiche l'emporte sur ce que disent les proches.
    if ((born?.max ?? -Infinity) > limit || (born?.min ?? -Infinity) > limit) recent.add(person.id)
    else if (born?.max != null || latest(person.death) <= limit || (tree.unions.get(person.id) ?? []).some(({ marriage }) => latest(marriage) <= limit)) old.push(person.id)
  }
  const known = new Set(old)
  for (const id of old) {
    for (const { family, kind } of filiationsOf(tree, id)) {
      if (kind === 'adoptive') continue
      for (const parent of family.partners) {
        if (known.has(parent) || recent.has(parent)) continue
        known.add(parent)
        old.push(parent)
      }
    }
  }
  return new Set(tree.people.flatMap(({ id, death, deathSigns }) => (death || deathSigns || known.has(id) ? [] : [id])))
}

/**
 * L'arbre tel que le reçoit un utilisateur qui ne voit pas les personnes vivantes. Chacune devient une fiche anonyme
 * qui garde les filiations. `isRevealing` signale un texte qui nomme l'une d'elles.
 */
export function hideLiving(tree: CompactTree, living: ReadonlySet<number>, isRevealing: (text: string) => boolean = () => false): CompactTree {
  const index = indexTree(tree)
  const hiddenFamilies = new Set([...living].flatMap((id) => (index.unions.get(id) ?? []).map((family) => family.id)))
  // Seuls les lieux encore cités sont envoyés : les autres diraient où vivent les personnes masquées.
  const ranks = new Map<number, number>()
  const places: string[] = []
  const readEvent = (event: CompactEvent): CompactEvent => {
    const { place, phrase, ...rest } = event
    if (place !== undefined && !ranks.has(place)) ranks.set(place, places.push(tree.places![place]!) - 1)
    return { ...rest, ...(phrase && !isRevealing(phrase) && { phrase }), ...(place !== undefined && { place: ranks.get(place)! }) }
  }
  const isHiddenHost = (id: number) => living.has(id) || hiddenFamilies.has(id)
  const people = tree.people.map((person): CompactPerson => {
    const { id, sex, birth, death, job, jobs, signs, deathSigns, ...rest } = person
    // Le sexe ne sert qu'à distinguer le père de la mère.
    if (living.has(id)) return { id, given: HIDDEN_NAME, surname: '', ...(sex && index.unions.has(id) && { sex }), isHidden: true }
    const shownJobs = jobs?.filter(({ text }) => !isRevealing(text))
    // Être témoin d'une personne masquée daterait son acte.
    const isShown = ({ of }: CompactSign) => of === undefined || !isHiddenHost(of)
    const [shownSigns, shownDeathSigns] = [signs?.filter(isShown), deathSigns?.filter(isShown)]
    const firstJob = shownJobs ? shownJobs[0]?.text : job && !isRevealing(job) ? job : undefined
    return {
      id, ...rest, ...(sex && { sex }), ...(birth && { birth: readEvent(birth) }), ...(death && { death: readEvent(death) }),
      ...(shownSigns?.length && { signs: shownSigns.map(({ tag, date, role, of, place }) => ({ tag, date, ...(role !== undefined && { role }), ...(of !== undefined && { of }), ...readEvent({ ...(place !== undefined && { place }) }) })) }),
      ...(shownDeathSigns?.length && { deathSigns: shownDeathSigns }),
      ...(firstJob && { job: firstJob }),
      ...(shownJobs?.length && { jobs: shownJobs.map(({ text, ...where }) => ({ text, ...readEvent(where) })) }),
    }
  })

  /** Une adoption ne se devine pas : seule la filiation par le sang d'une personne masquée est gardée. */
  const bloodFamilies = new Map<number, ReadonlySet<number>>()
  for (const id of living) {
    const known = filiationsOf(index, id).filter(({ kind }) => kind !== 'adoptive').map(({ family }) => family)
    const byBirth = known.filter(({ pedigrees }) => pedigrees?.[id] === 'BIRTH')
    bloodFamilies.set(id, new Set((byBirth.length > 0 ? byBirth : known).map((family) => family.id)))
  }
  const families = tree.families.flatMap((family): CompactFamily[] => {
    const { id, partners, pedigrees, adopters, married, marriage, isUnmarried } = family
    const children = family.children.filter((child) => !living.has(child) || bloodFamilies.get(child)!.has(id))
    if (partners.length + children.length === 0) return []
    const kept = Object.entries(pedigrees ?? {}).filter(([child]) => !living.has(Number(child)))
    // Qui adopte ne se dit que de personnes montrées.
    const keptAdopters = Object.entries(adopters ?? {}).filter(([child, ids]) => !living.has(Number(child)) && !ids.some((one) => living.has(one)))
    const isShown = !hiddenFamilies.has(id)
    return [{
      id, partners, children,
      ...(kept.length > 0 && { pedigrees: Object.fromEntries(kept) }),
      ...(keptAdopters.length > 0 && { adopters: Object.fromEntries(keptAdopters) }),
      ...(isShown && { ...(married && { married }), ...(marriage && { marriage: readEvent(marriage) }), ...(isUnmarried && { isUnmarried }) }),
    }]
  })
  const marks = Object.fromEntries(Object.entries(tree.marks ?? {}).filter(([id]) => !living.has(Number(id))))
  const positions = Object.fromEntries([...ranks].flatMap(([before, after]) => (tree.positions?.[before] ? [[after, tree.positions[before]]] : [])))
  return { importedAt: tree.importedAt, people, families, places, marks, ...(tree.positions && { positions }) }
}

/** L'arbre tel que le reçoit un invité : les personnes masquées deviennent anonymes, et ce qui est hors de sa branche disparaît. */
export function guestTree(tree: CompactTree, { hidden, branch, isRevealing }: Pick<Shield, 'hidden' | 'branch' | 'isRevealing'>): CompactTree {
  const shown = hideLiving(tree, hidden, isRevealing)
  return branch ? keepBranch(shown, branch) : shown
}
