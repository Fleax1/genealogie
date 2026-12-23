import { ancestorsOf, generationOf, keepsNumber, parentageOf } from '../tree/ancestors.ts'
import { jobsOf } from '../tree/compact.ts'
import { ancestorLabel } from '../tree/kinship.ts'
import { displayName, ofPerson } from '../text/names.ts'
import { formatNumber, plural } from '../text/numbers.ts'
import { compactFact, type PrintInput } from './print-sheet.ts'
import { breakable, PrintError, type PrintContent, type PrintedAncestor, type PrintedDocument, type PrintedGeneration, type PrintImage, type PrintSubject } from './print.ts'

/** Une liste plus longue ferait plus de 200 pages en A4, et demanderait trop de mémoire au serveur. */
export const MAX_ANCESTORS = 2500

const SIDES = { paternal: 'côté paternel', maternal: 'côté maternel' }

/** Titre d'une génération : « Parents », « Grands-parents », « Arrière-grands-parents »… */
export const generationTitle = (generation: number): string =>
  generation === 1 ? 'Personne de départ' : ancestorLabel(generation - 1).replace(/^Parent$/, 'Parents').replace(/([Gg])rand-parent$/, '$1rands-parents')

/** Liste d'ascendance, numérotée depuis la personne choisie. Les générations sont comptées comme à l'écran : elle est la première. */
export function prepareAncestors({ tree, contents }: PrintInput, subject: Extract<PrintSubject, { kind: 'ancestors' }>, max = MAX_ANCESTORS): PrintedDocument {
  const person = tree.personOf.get(subject.personId)
  if (!person) throw new PrintError('Cette personne n’est plus dans l’arbre.')
  const has = (content: PrintContent) => contents.includes(content)
  const { numbers } = ancestorsOf(tree, subject.personId)
  const places = [...numbers].flatMap(([id, list]) => list.filter((sosa) => keepsNumber(sosa, subject)).map((sosa) => ({ id, sosa })))
  if (places.length === 0) throw new PrintError('Aucun ancêtre connu ne correspond à ces générations.')
  if (places.length > max) throw new PrintError(`Cette liste compterait ${plural(places.length, 'ligne')}. Choisis moins de générations ou un seul côté : ${formatNumber(max)} au plus.`)
  places.sort((a, b) => (a.sosa < b.sosa ? -1 : 1))

  const idAt = new Map([...numbers].flatMap(([id, list]) => list.map((sosa) => [sosa, id] as const)))
  const images: PrintImage[] = []
  const first = new Map<number, bigint>()
  const describe = (id: number, sosa: bigint): PrintedAncestor => {
    const one = tree.personOf.get(id)!
    const name = breakable(displayName(one))
    const sameAs = first.get(id)
    if (sameAs !== undefined) return { number: formatNumber(sosa), name, sameAs: formatNumber(sameAs), facts: [] }
    first.set(id, sosa)
    // Le mariage suit le premier des deux époux dans la liste.
    const child = sosa > 1n ? idAt.get(sosa / 2n) : undefined
    const parentage = child === undefined ? undefined : parentageOf(tree, child)
    const isFirst = sosa % 2n === 0n || parentage?.father === undefined
    const jobs = has('jobs') ? [...new Set(jobsOf(one).map(({ text }) => text.trim()))].join(', ') : ''
    const facts = [
      compactFact(tree, 'Naissance', one.birth, has),
      isFirst ? compactFact(tree, 'Mariage', parentage?.family.marriage, has) : undefined,
      compactFact(tree, 'Décès', one.death, has),
      jobs ? { label: 'Métier', text: breakable(jobs) } : undefined,
    ].filter((fact) => fact !== undefined)
    if (!has('photos') || !one.portrait) return { number: formatNumber(sosa), name, facts }
    const key = `portrait-${id}`
    images.push({ key, kind: 'portrait', personId: id })
    return { number: formatNumber(sosa), name, portrait: key, facts }
  }

  const generations: PrintedGeneration[] = []
  const byGeneration = Map.groupBy(places, ({ sosa }) => generationOf(sosa))
  for (const [generation, list] of byGeneration) {
    // Un seul côté compte la moitié des places possibles.
    const possible = 2n ** BigInt(generation - 1) / (subject.side && generation > 1 ? 2n : 1n)
    generations.push({
      title: `Génération ${generation} : ${generationTitle(generation).toLowerCase()}`,
      count: generation === 1 ? '' : `${plural(list.length, 'ancêtre connu', 'ancêtres connus')} sur ${formatNumber(possible)}`,
      people: list.map(({ id, sosa }) => describe(id, sosa)),
    })
  }
  const people = plural(new Set(places.map(({ id }) => id)).size, 'personne')
  return {
    kind: 'ancestors', title: breakable(`Ascendance ${ofPerson(displayName(person))}`),
    subtitle: [people, plural(byGeneration.size, 'génération'), subject.side && SIDES[subject.side]].filter(Boolean).join(', '),
    generations, images, sources: [],
  }
}
