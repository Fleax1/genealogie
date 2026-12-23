import { parentageOf } from './ancestors.ts'
import type { CompactEvent, CompactFamily, Marks, TreeIndex } from './compact.ts'
import { formatParsedDate } from './date-format.ts'
import { parseDate, type ParsedDate } from './dates.ts'
import { eventLabel } from './labels.ts'
import { displayName, UNNAMED } from './names.ts'

/** Ce qui manque à chaque personne. Seule définition des états : tableau, arbres et export l'utilisent. */

export const MISSING_FIELDS = ['birth', 'marriage', 'death', 'places', 'job', 'father', 'mother', 'record'] as const
export type MissingField = (typeof MISSING_FIELDS)[number]
export const isMissingField = (value: unknown): value is MissingField => MISSING_FIELDS.includes(value as MissingField)
export const FIELD_LABELS: Record<MissingField, string> = {
  birth: 'Naissance', marriage: 'Mariage', death: 'Décès', places: 'Lieux', job: 'Métier', father: 'Père', mother: 'Mère', record: 'Acte',
}

/** Du plus au moins urgent à chercher. */
export const FIELD_STATES = ['missing', 'vague', 'complete', 'ignored', 'none'] as const
export type FieldState = (typeof FIELD_STATES)[number]
export const STATE_LABELS: Record<FieldState, string> = { missing: 'Manquant', vague: 'Imprécis', complete: 'Complet', ignored: 'Ignoré', none: 'Sans objet' }
export const ADOPTIVE_ONLY = 'Filiation adoptive seulement'
/** Reste à chercher : c'est aussi ce que l'utilisateur peut ignorer, quand rien ne se trouvera. */
export const isSought = (state: FieldState): boolean => state === 'missing' || state === 'vague'

export interface FieldStatus {
  state: FieldState
  /** Ce qui est connu, prêt à afficher. */
  text?: string
  /** Événement qui tient la place de celui attendu : « Baptême ». */
  via?: string
  /** Explication de l'état. */
  note?: string
  /** Jour julien, pour trier. */
  day?: number
}
/** Événement connu, avec ou sans acte. */
interface Proof {
  field: MissingField
  label: string
  isKnown: boolean
}
export type Statuses = Readonly<Record<MissingField, FieldStatus>> & {
  readonly proofs?: readonly Proof[]
  /** Enfant vivant : aucun acte n'est à chercher pour lui. */
  readonly isYoung?: true
}

/** Événements acceptés, le premier étant celui attendu. */
export const BIRTH_TAGS = ['BIRT', 'CHR', 'BAPM']
export const DEATH_TAGS = ['DEAT', 'BURI', 'CREM']

export const YEAR = 365.2425
/** Une personne sans décès connu est présumée vivante en dessous de cet âge. */
export const LIFE_YEARS = 100
/** En dessous, ni mariage ni métier ne sont réclamés, ni acte pour un enfant vivant. */
const ADULT_AGE = 15
/** Écarts moyens, pour situer une personne sans date d'après ses proches. */
const GENERATION_YEARS = 30
const AGE_AT_MARRIAGE = 25
const AGE_AT_DEATH = 60

type DateText = Pick<CompactEvent, 'date' | 'phrase'>

/** Complète au jour près. Une année seule laisse encore l'acte à trouver. */
function dateState({ date, phrase }: DateText, parsed = date ? parseDate(date) : null): FieldState {
  if (parsed?.kind === 'exact' && parsed.min === parsed.max) return 'complete'
  return date || phrase ? 'vague' : 'missing'
}

/** Réunit les événements d'une même sorte : la meilleure date, puis le premier lieu et la première preuve. */
/** La norme : une date, un lieu ou « Y » affirment qu'un événement a eu lieu. Sinon, le fichier en parle seulement. */
export const hasHappened = ({ value, date, phrase, place }: { value?: string | null | undefined; date?: string | null | undefined; phrase?: string | null | undefined; place?: string | null | undefined }): boolean =>
  Boolean(date || phrase || place || value === 'Y')

export function eventFrom(events: readonly (CompactEvent & { tag: string })[], tags: readonly string[]): CompactEvent | undefined {
  const known = tags.flatMap((tag) => events.filter((event) => event.tag === tag))
  const [first] = known
  if (!first) return undefined
  const rank = (event: DateText) => FIELD_STATES.indexOf(dateState(event))
  const { tag, date, phrase } = known.length === 1 ? first : known.reduce((best, one) => (rank(one) > rank(best) ? one : best))
  const place = known.find((one) => one.place !== undefined)?.place
  return {
    ...(tag !== tags[0] && { tag }),
    ...(date && { date }),
    ...(phrase && { phrase }),
    ...(place !== undefined && { place }),
    ...(known.some(({ hasProof }) => hasProof) && { hasProof: true as const }),
  }
}

/** Une fiche de famille réduite à cette seule personne ne prouve pas une union. */
const unionsOf = (tree: TreeIndex, id: number): readonly CompactFamily[] =>
  (tree.unions.get(id) ?? []).filter(({ partners, children, marriage, isUnmarried }) => partners.length > 1 || children.length > 0 || marriage || isUnmarried)
/** Unions où un mariage est à chercher, ou déjà trouvé. */
export const marriagesOf = (tree: TreeIndex, id: number) =>
  tree.personOf.get(id)?.isNeverMarried ? [] : unionsOf(tree, id).filter(({ isUnmarried }) => !isUnmarried)

/** Union dont le mariage est le moins complet : celle que décrit la colonne « Mariage ». */
export function weakestUnion(tree: TreeIndex, id: number): CompactFamily | undefined {
  const [first, ...others] = marriagesOf(tree, id)
  const rank = ({ marriage }: CompactFamily) => FIELD_STATES.indexOf(dateState(marriage ?? {}))
  return first && others.reduce((worst, one) => (rank(one) < rank(worst) ? one : worst), first)
}

const middle = (date: ParsedDate | null) => (date && date.min !== null && date.max !== null ? (date.min + date.max) / 2 : undefined)

type StatusesOf = (id: number) => Statuses

/** États d'une personne, marquages compris. `today` est un jour julien. */
export const assess = (tree: TreeIndex, today: number): StatusesOf => withMarks(assessFacts(tree, today), tree.marks)

/** Un événement au moins, chacun avec ou sans ce qui est attendu. */
function partsStatus(parts: readonly Pick<Proof, 'label' | 'isKnown'>[], word: string): FieldStatus {
  if (parts.length === 0) return { state: 'none', note: 'Ni naissance, ni mariage, ni décès connu' }
  const lacking = parts.filter(({ isKnown }) => !isKnown).map(({ label }) => label)
  if (lacking.length === 0) return { state: 'complete' }
  return { state: lacking.length === parts.length ? 'missing' : 'vague', note: `Sans ${word} : ${[...new Set(lacking)].join(', ')}` }
}
function recordStatus(proofs: readonly Proof[]): FieldStatus {
  const proven = proofs.filter(({ isKnown }) => isKnown).length
  return { ...partsStatus(proofs, 'acte'), ...(proven > 0 && { text: `${proven} sur ${proofs.length}` }) }
}

/** Ajoute les informations ignorées par l'utilisateur. Une marque reste en réserve tant que l'information est complète. */
export function withMarks(factsOf: StatusesOf, marks: Marks): StatusesOf {
  return (id) => {
    const facts = factsOf(id)
    const fields = marks[id]?.filter((field) => isSought(facts[field].state)) ?? []
    if (fields.length === 0) return facts
    const statuses = { ...facts, ...Object.fromEntries(fields.map((field) => [field, { ...facts[field], state: 'ignored' }])) }
    if (!facts.proofs || !isSought(statuses.record.state)) return statuses
    // L'acte d'un événement ignoré n'est plus à chercher non plus.
    const proofs = facts.proofs.filter(({ field, isKnown }) => isKnown || !fields.includes(field))
    if (proofs.length === facts.proofs.length) return statuses
    return { ...statuses, record: proofs.length > 0 ? recordStatus(proofs) : { state: 'none', note: 'Événement ignoré' } }
  }
}

/** États d'après le fichier seul, calculés à la demande et gardés. */
export function assessFacts(tree: TreeIndex, today: number): StatusesOf {
  const dates = new Map<string, ParsedDate | null>()
  const read = (event: CompactEvent | undefined): ParsedDate | null => {
    if (!event?.date) return null
    let parsed = dates.get(event.date)
    if (parsed === undefined) dates.set(event.date, (parsed = parseDate(event.date)))
    return parsed
  }

  function eventStatus(event: CompactEvent | undefined): FieldStatus {
    if (!event) return { state: 'missing' }
    const parsed = read(event)
    const state = dateState(event, parsed)
    const via = event.tag && { via: eventLabel(event.tag) }
    if (state === 'missing') return { state, ...via, note: 'Événement connu, date inconnue' }
    const day = parsed?.min ?? parsed?.max ?? undefined
    return { state, text: parsed ? formatParsedDate(parsed) : (event.date ?? event.phrase!), ...via, ...(day !== undefined && { day }) }
  }

  const bornOf = (id: number) => read(tree.personOf.get(id)?.birth)
  const marriageClues = (id: number) =>
    unionsOf(tree, id).flatMap(({ marriage }) => {
      const day = middle(read(marriage))
      return day === undefined ? [] : [day - AGE_AT_MARRIAGE * YEAR]
    })

  /** Naissance d'un proche d'après sa seule fiche. */
  function ownClue(id: number): number | undefined {
    const born = bornOf(id)
    const died = middle(read(tree.personOf.get(id)?.death))
    return middle(born) ?? marriageClues(id)[0] ?? born?.min ?? born?.max ?? (died === undefined ? undefined : died - AGE_AT_DEATH * YEAR)
  }

  function bornAbout(id: number): { day: number; isGuess: boolean } | undefined {
    const born = bornOf(id)
    const known = middle(born)
    if (known !== undefined) return { day: known, isGuess: false }
    const clues = marriageClues(id)
    const add = (relative: number | undefined, years: number) => {
      const day = relative === undefined || relative === id ? undefined : ownClue(relative)
      if (day !== undefined) clues.push(day + years * YEAR)
    }
    const parentage = parentageOf(tree, id)
    add(parentage?.father, GENERATION_YEARS)
    add(parentage?.mother, GENERATION_YEARS)
    for (const { partners, children } of tree.unions.get(id) ?? []) {
      for (const partner of partners) add(partner, 0)
      for (const child of children) add(child, -GENERATION_YEARS)
    }
    const bound = born?.min ?? born?.max ?? undefined
    if (clues.length === 0) return bound === undefined ? undefined : { day: bound, isGuess: false }
    const mean = clues.reduce((sum, day) => sum + day, 0) / clues.length
    return { day: Math.min(Math.max(mean, born?.min ?? -Infinity), born?.max ?? Infinity), isGuess: true }
  }

  function deathStatus(id: number, death: CompactEvent | undefined): FieldStatus {
    if (death) return eventStatus(death)
    if (tree.personOf.get(id)?.deathSigns) return { state: 'missing', note: 'Cité comme décédé dans un acte' }
    const born = bornAbout(id)
    if (!born || today - born.day >= LIFE_YEARS * YEAR) return { state: 'missing' }
    return { state: 'none', note: `Personne présumée vivante${born.isGuess ? ', d’après ses proches' : ''}` }
  }

  /** Pourquoi rien d'adulte n'est attendu : mort avant 15 ans, ou moins de 15 ans aujourd'hui. */
  function youthNote(id: number): string | undefined {
    const { birth, death } = tree.personOf.get(id) ?? {}
    const isUnder = (from: number, to: number) => to - from < ADULT_AGE * YEAR
    if (death) {
      const born = middle(read(birth))
      return born !== undefined && isUnder(born, middle(read(death)) ?? today) ? 'Décès avant 15 ans' : undefined
    }
    const born = bornAbout(id)
    if (!born || !isUnder(born.day, today)) return undefined
    if (born.isGuess) return unionsOf(tree, id).length > 0 ? undefined : 'Moins de 15 ans, d’après ses proches'
    // « Avant 2021 » ne dit pas l'âge.
    return bornOf(id)?.min == null ? undefined : 'Moins de 15 ans'
  }

  function marriageStatus(id: number, youth: string | undefined): FieldStatus {
    const family = weakestUnion(tree, id)
    if (!family) {
      const isDenied = unionsOf(tree, id).length > 0 || tree.personOf.get(id)?.isNeverMarried
      return { state: 'none', note: isDenied ? 'Pas de mariage, d’après le fichier' : (youth ?? 'Aucune union connue') }
    }
    const status = eventStatus(family.marriage)
    const count = marriagesOf(tree, id).length
    if (count === 1 || status.state === 'complete') return status
    const partner = family.partners.find((one) => one !== id)
    const other = partner === undefined ? 'un conjoint inconnu' : displayName(tree.personOf.get(partner))
    return { ...status, note: [`${count} unions, dont celle avec ${other}`, status.note].filter(Boolean).join('. ') }
  }

  function compute(id: number): Statuses {
    const { birth, death, job, isHidden } = tree.personOf.get(id) ?? {}
    // Rien n'est à chercher sur une personne masquée, et rien n'en est dit.
    if (isHidden) return Object.fromEntries(MISSING_FIELDS.map((field) => [field, { state: 'none', note: 'Personne vivante, masquée' }])) as unknown as Statuses
    const youth = youthNote(id)

    const events = [
      ...(birth ? [{ field: 'birth' as const, label: 'naissance', event: birth }] : []),
      ...unionsOf(tree, id).flatMap(({ marriage }) => (marriage ? [{ field: 'marriage' as const, label: 'mariage', event: marriage }] : [])),
      ...(death ? [{ field: 'death' as const, label: 'décès', event: death }] : []),
    ]
    const places = [...new Set(events.flatMap(({ event: { place } }) => (place === undefined ? [] : [tree.places[place]!])))]
    const proofs = events.map(({ field, label, event }) => ({ field, label, isKnown: event.hasProof === true }))

    const parentage = parentageOf(tree, id)
    const isAlone = (tree.parentFamilies.get(id)?.length ?? 0) < 2
    const parent = (one: number | undefined): FieldStatus => {
      if (one === undefined) return { state: 'missing' }
      const text = displayName(tree.personOf.get(one))
      const note = parentage?.isAdoptive ? ADOPTIVE_ONLY : parentage?.isUncertain ? (isAlone ? 'Filiation incertaine' : 'Plusieurs filiations possibles') : undefined
      return { state: note || text === UNNAMED ? 'vague' : 'complete', text, ...(note && { note }) }
    }

    return {
      birth: eventStatus(birth),
      marriage: marriageStatus(id, youth),
      death: deathStatus(id, death),
      places: { ...partsStatus(events.map(({ label, event }) => ({ label, isKnown: event.place !== undefined })), 'lieu'), ...(places.length > 0 && { text: places.join(' · ') }) },
      job: job ? { state: 'complete', text: job } : youth ? { state: 'none', note: youth } : { state: 'missing' },
      father: parent(parentage?.father),
      mother: parent(parentage?.mother),
      // L'acte d'un enfant vivant n'est pas à chercher.
      record: youth && !death && !proofs.some(({ isKnown }) => isKnown) ? { state: 'none', note: youth } : recordStatus(proofs),
      proofs,
      ...(youth && !death && { isYoung: true as const }),
    }
  }

  const known = new Map<number, Statuses>()
  return (id) => {
    let statuses = known.get(id)
    if (!statuses) known.set(id, (statuses = compute(id)))
    return statuses
  }
}

/** Lacunes d'une personne parmi les colonnes suivies : ce que compte la pastille des arbres. */
export const gapsOf = (statuses: Statuses, fields: readonly MissingField[]): MissingField[] =>
  fields.filter((field) => statuses[field].state === 'missing')
