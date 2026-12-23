import { filiationsOf, type Ancestors } from '../tree/ancestors.ts'
import { jdnToGregorian } from '../dates/calendars.ts'
import type { CompactEvent, CompactFamily, CompactPerson, TreeIndex } from '../tree/compact.ts'
import { formatDate } from '../dates/date-format.ts'
import { parseDate, shiftYears } from '../dates/dates.ts'
import { eventLabel } from '../text/labels.ts'
import { factsOf, MAX_PARENT_AGE, PREGNANCY_DAYS, type LifeFact, type Span } from '../tree/life-facts.ts'
import { BIRTH_TAGS, DEATH_TAGS } from '../tree/life-events.ts'
import { YEAR } from './missing.ts'
import { displayName, ofPerson } from '../text/names.ts'
import { plural } from '../text/numbers.ts'
import { searchClashes, type Clash, type Clue } from '../tree/periods.ts'

/**
 * Contrôles de cohérence : dates impossibles ou contradictoires, et cas rares à relire. Seule règle de l'appli.
 * Un doute profite à la fiche : une date approchée n'est signalée que si toute sa marge se contredit. « Après 1820 » n'est
 * qu'une borne basse, jamais comparée. Une date absente est une lacune : voir core/research/missing.ts.
 */

/** Du plus sûr au plus discutable. Les premières sont impossibles, les autres seulement rares. */
export const CHECK_RULES = [
  'loop', 'future', 'death-before-birth', 'before-birth', 'after-death', 'dead-too-soon', 'rite-order', 'no-room',
  'two-dates', 'young-spouse', 'young-parent', 'old-parent', 'close-births', 'long-life', 'couple-gap',
] as const
export type CheckRule = (typeof CHECK_RULES)[number]
const RARE_FROM = CHECK_RULES.indexOf('two-dates')
export const isImpossible = (rule: CheckRule) => CHECK_RULES.indexOf(rule) < RARE_FROM

export const RULE_LABELS: Record<CheckRule, string> = {
  loop: 'Ancêtre de soi-même',
  future: 'Date dans le futur',
  'death-before-birth': 'Décès avant la naissance',
  'before-birth': 'Fait daté avant la naissance',
  'after-death': 'Fait daté après le décès',
  'dead-too-soon': 'Cité décédé avant son décès',
  'rite-order': 'Baptême ou inhumation trop tôt',
  'no-room': 'Dates des proches incompatibles',
  'two-dates': 'Deux dates pour un même événement',
  'young-spouse': 'Mariage très jeune',
  'young-parent': 'Parent très jeune',
  'old-parent': 'Parent très âgé',
  'close-births': 'Naissances trop rapprochées',
  'long-life': 'Vie très longue',
  'couple-gap': 'Grand écart d’âge dans un couple',
}
/** Ce qui l'explique le plus souvent. */
export const RULE_HINTS: Record<CheckRule, string> = {
  loop: 'Un lien de parenté est faux : un parent et un enfant inversés, ou deux homonymes confondus.',
  future: 'L’année est sans doute mal saisie.',
  'death-before-birth': 'Une des deux dates est fausse, ou elles sont inversées.',
  'before-birth': 'La naissance est mal datée, ou ce fait concerne un homonyme.',
  'after-death': 'Le décès est mal daté, ou ce fait concerne un homonyme.',
  'dead-too-soon': 'La date du décès est trop tardive, ou l’acte parle d’un homonyme.',
  'rite-order': 'Une des deux dates est fausse, ou l’acte est celui d’un frère ou d’une sœur du même prénom.',
  'no-room': 'Cet événement n’a pas de date, et celles des proches n’en laissent aucune possible. L’une d’elles est fausse, ou un lien de parenté l’est.',
  'two-dates': 'Deux sources ne disent pas la même chose, ou l’un des actes est celui d’un homonyme.',
  'young-spouse': 'La naissance peut être celle d’une personne plus jeune du même nom.',
  'young-parent': 'Une génération a pu être sautée, ou deux homonymes confondus.',
  'old-parent': 'Une génération a pu être sautée, ou l’enfant est d’un autre couple.',
  'close-births': 'L’un des enfants est peut-être d’une autre mère, ou une date est fausse.',
  'long-life': 'Le décès ou la naissance est peut-être celui d’un homonyme.',
  'couple-gap': 'L’un des conjoints est peut-être un homonyme, d’une autre génération.',
}

/** Seuils réglables, avec ce que l'écran accepte. */
export const LIMITS = {
  spouse: { label: 'Âge minimal au mariage', unit: 'ans', min: 10, max: 25, initial: 14 },
  parent: { label: 'Âge minimal d’un parent', unit: 'ans', min: 10, max: 25, initial: 14 },
  mother: { label: 'Âge maximal d’une mère', unit: 'ans', min: 35, max: 65, initial: MAX_PARENT_AGE.F },
  father: { label: 'Âge maximal d’un père', unit: 'ans', min: 45, max: 95, initial: MAX_PARENT_AGE.M },
  births: { label: 'Écart minimal entre deux naissances', unit: 'mois', min: 5, max: 12, initial: 8 },
  life: { label: 'Âge maximal au décès', unit: 'ans', min: 85, max: 125, initial: 105 },
  couple: { label: 'Écart d’âge maximal dans un couple', unit: 'ans', min: 10, max: 70, initial: 40 },
} as const
export type LimitName = keyof typeof LIMITS
export const LIMIT_NAMES = Object.keys(LIMITS) as LimitName[]
export type Limits = Readonly<Record<LimitName, number>>
export const DEFAULT_LIMITS = Object.fromEntries(LIMIT_NAMES.map((name) => [name, LIMITS[name].initial])) as Limits
/** Seuil qui règle chaque contrôle. */
export const LIMITS_OF: Partial<Record<CheckRule, readonly LimitName[]>> = {
  'young-spouse': ['spouse'], 'young-parent': ['parent'], 'old-parent': ['mother', 'father'], 'close-births': ['births'], 'long-life': ['life'], 'couple-gap': ['couple'],
}

export interface CheckFact {
  /** « Naissance de sa fille », suivi de `personIds`. */
  label: string
  personIds: readonly number[]
  /** Prête à afficher. */
  date: string
  /** « 12 ans après son décès » */
  note?: string
  /** Où corriger cette date : l'événement, et une personne dont la fiche le montre. Absent d'un fait déduit. */
  at?: { recordId: number; personId: number; tag: string; raw: string }
}

export interface Issue {
  /** Désigne ce point tant que ses dates ne changent pas. */
  key: string
  rule: CheckRule
  /** La personne en cause, ou les deux conjoints. */
  personIds: readonly number[]
  /** Autres personnes citées. */
  otherIds: readonly number[]
  facts: readonly CheckFact[]
  /** En une phrase, quand les faits ne suffisent pas. */
  text?: string
  /** Empreinte des dates comparées. */
  print: string
}

/** Point jugé normal par l'utilisateur. Il revient si une des dates comparées change. */
export type CheckException = Pick<Issue, 'rule' | 'personIds' | 'print'>
/** Ce que garde le serveur pour un arbre. */
export interface Checks {
  limits: Limits
  exceptions: readonly CheckException[]
}

/** Empreinte courte et stable d'un texte. */
function printOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  return [a, b].map((half) => (half >>> 0).toString(16).padStart(8, '0')).join('')
}
const subjectOf = ({ rule, personIds }: Pick<Issue, 'rule' | 'personIds'>) => `${rule}.${personIds.join('-')}`
const keyOf = (one: CheckException) => `${subjectOf(one)}.${one.print}`

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
/** Lit un point envoyé par l'écran. undefined s'il n'est pas valide. */
export function readException({ rule, personIds, print }: Record<string, unknown>): CheckException | undefined {
  if (!CHECK_RULES.includes(rule as CheckRule) || !Array.isArray(personIds) || personIds.length < 1 || personIds.length > 2 || !personIds.every(isId)) return undefined
  return typeof print === 'string' && /^[0-9a-f]{16}$/.test(print) ? { rule: rule as CheckRule, personIds, print } : undefined
}
/** Lit des seuils. undefined si l'un manque ou sort de ses bornes. */
export function readLimits(value: unknown): Limits | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const sent = value as Record<string, unknown>
  const isValid = LIMIT_NAMES.every((name) => Number.isInteger(sent[name]) && Number(sent[name]) >= LIMITS[name].min && Number(sent[name]) <= LIMITS[name].max)
  return isValid ? (Object.fromEntries(LIMIT_NAMES.map((name) => [name, sent[name]])) as Limits) : undefined
}

/** Dates du fichier qui ne s'accordent pas, pour une naissance, un décès ou un mariage : `core/research/missing.ts` n'en garde qu'une. */
export interface DateClash {
  rule: 'rite-order' | 'two-dates'
  dates: { tag: string; date: string }[]
}
export function clashIn(events: readonly { tag: string; date?: string }[], tags: readonly string[]): DateClash | undefined {
  const known = events.flatMap(({ tag, date }) => {
    const parsed = date && tags.includes(tag) ? parseDate(date) : null
    return parsed && parsed.kind !== 'after' ? [{ tag, date: date!, min: parsed.min ?? -Infinity, max: parsed.max ?? Infinity }] : []
  })
  let found: DateClash | undefined
  for (const [index, one] of known.entries()) {
    for (const other of known.slice(index + 1)) {
      if (one.max >= other.min && other.max >= one.min) continue
      const dates = [one, other].map(({ tag, date }) => ({ tag, date }))
      if (one.tag === other.tag) {
        found ??= { rule: 'two-dates', dates }
        continue
      }
      const [first, rite] = tags.indexOf(one.tag) < tags.indexOf(other.tag) ? [one, other] : [other, one]
      // Un baptême suit la naissance, parfois de loin. Entre deux rites, aucun ordre n'est sûr.
      if (first.tag === tags[0] && rite.max < first.min) return { rule: 'rite-order', dates }
    }
  }
  return found
}
export const birthClash = (events: Parameters<typeof clashIn>[0]) => clashIn(events, BIRTH_TAGS)
export const deathClash = (events: Parameters<typeof clashIn>[0]) => clashIn(events, DEATH_TAGS)
export const marriageClash = (events: Parameters<typeof clashIn>[0]) => clashIn(events, ['MARR'])

/** « Sa naissance », « Son baptême », « Son inhumation » */
const ownLabel = (tag: string) => `${tag === 'BIRT' || tag === 'CREM' ? 'Sa' : 'Son'} ${eventLabel(tag).toLowerCase()}`
const isExact = (...spans: Span[]) => spans.every(({ min, max }) => min !== null && min === max)
/** Mois révolus entre deux jours. */
function monthsBetween(from: number, to: number): number {
  const [a, b] = [jdnToGregorian(from), jdnToGregorian(to)]
  return (b.year - a.year) * 12 + b.month - a.month - (b.day < a.day ? 1 : 0)
}
const yearsBetween = (from: number, to: number) => Math.floor(monthsBetween(from, to) / 12)
function duration(from: number, to: number): string {
  const months = monthsBetween(from, to)
  return months >= 24 ? plural(Math.floor(months / 12), 'an') : months >= 2 ? `${months} mois` : plural(to - from, 'jour')
}
/** Des jumeaux naissent parfois de part et d'autre de minuit, et sont déclarés à quelques jours d'écart. */
const TWIN_DAYS = 4

type Known = Span & { min: number; max: number }
/** Sans borne de ce côté, une comparaison ne dit rien. */
const low = (span: Span | undefined): span is Span & { min: number } => span?.min != null
const high = (span: Span | undefined): span is Span & { max: number } => span?.max != null

/** Tous les points à relire d'un arbre. `today` est un jour julien. */
export function findIssues(...args: Parameters<typeof stepIssues>): Issue[] {
  const steps = stepIssues(...args)
  for (;;) {
    const { done, value } = steps.next()
    if (done) return value
  }
}
/** Le même calcul, par petits pas : sur un grand arbre, l'écran reste libre entre deux. */
export function* stepIssues(tree: TreeIndex, today: number, limits: Limits = DEFAULT_LIMITS): Generator<undefined, Issue[]> {
  const { personOf } = tree
  const facts = factsOf(tree, { ignoresAfter: true })
  const { read, bornOf, diedOf, birthName, sexOf, childWord, partnerOf, childrenOf, hostsOf, lifeOf } = facts
  const clashes = searchClashes(tree, today, facts)
  const issues = new Map<string, Issue>()
  /** Personnes dont une date est déjà sûrement fausse : ce qui en découle n'est pas répété. */
  const faulty = new Set<number>()

  function add(rule: CheckRule, personIds: readonly number[], facts: readonly CheckFact[], text?: string) {
    const cited = facts.flatMap((fact) => [...fact.personIds, ...(fact.at ? [fact.at.recordId] : [])])
    const print = printOf(JSON.stringify([facts.map(({ date, at }) => (at ? [at.tag, at.raw] : date)), cited]))
    const otherIds = [...new Set(facts.flatMap((fact) => fact.personIds))].filter((id) => !personIds.includes(id))
    const one = { rule, personIds, print }
    const key = keyOf(one)
    issues.set(key, { ...one, key, otherIds, facts, ...(text && { text }) })
    if (rule === 'death-before-birth' || rule === 'before-birth' || rule === 'after-death') for (const id of personIds) faulty.add(id)
  }
  const lifeFact = (id: number, event: CompactEvent, tag: string, label: string, personIds: readonly number[]): CheckFact =>
    ({ label, personIds, date: formatDate(event.date!), at: { recordId: id, personId: id, tag: event.tag ?? tag, raw: event.date! } })
  const birthFact = (id: number, label = ownLabel(personOf.get(id)!.birth!.tag ?? 'BIRT'), personIds: readonly number[] = []) => lifeFact(id, personOf.get(id)!.birth!, 'BIRT', label, personIds)
  const deathFact = (id: number) => lifeFact(id, personOf.get(id)!.death!, 'DEAT', ownLabel(personOf.get(id)!.death!.tag ?? 'DEAT'), [])
  const childFact = (child: number) => birthFact(child, `${birthName(child)} de ${childWord(child)}`, [child])
  const weddingFact = (id: number, family: CompactFamily): CheckFact => {
    const partners = partnerOf(family, id)
    return { label: partners.length > 0 ? 'Son mariage avec' : 'Son mariage', personIds: partners, date: formatDate(family.marriage!.date!), at: { recordId: family.id, personId: id, tag: 'MARR', raw: family.marriage!.date! } }
  }
  const signFact = (id: number, { label, personIds, span, tag, raw, recordId = id }: LifeFact): CheckFact => {
    const isOwn = recordId === id || (tree.unions.get(id) ?? []).some((family) => family.id === recordId)
    return { label, personIds, date: span.date, at: { recordId, personId: isOwn ? id : (personIds[0] ?? id), tag, raw } }
  }
  const noted = (fact: CheckFact, note: string): CheckFact => ({ ...fact, note })
  /** « 62 ans au moins » : `side` dit de quel côté l'incertitude porte. */
  const age = (from: number, to: number, isSure: boolean, side: 'moins' | 'plus') => `à ${plural(Math.max(0, yearsBetween(from, to)), 'an')}${isSure ? '' : ` au ${side}`}`

  function checkLife(person: CompactPerson) {
    const { id, birth, death } = person
    const [born, died] = [bornOf(id), diedOf(id)]
    const life = lifeOf(id)
    const children = childrenOf(id)

    const late = [
      ...(birth && low(read(birth)) && read(birth)!.min! > today ? [birthFact(id)] : []),
      ...(death && low(read(death)) && read(death)!.min! > today ? [deathFact(id)] : []),
      ...(tree.unions.get(id) ?? []).filter((family) => family.partners[0] === id && low(read(family.marriage)) && read(family.marriage)!.min! > today).map((family) => weddingFact(id, family)),
    ]
    if (late.length > 0) add('future', [id], late)

    if (high(died) && low(born) && died.max < born.min) {
      add('death-before-birth', [id], [birthFact(id), noted(deathFact(id), `${isExact(born, died) ? '' : 'au moins '}${duration(died.max, born.min)} plus tôt`)])
      return
    }
    if (low(born)) {
      const before = (span: Span | undefined): span is Span & { max: number } => high(span) && span.max < born.min
      const note = (span: Span & { max: number }) => `${isExact(born, span) ? '' : 'au moins '}${duration(span.max, born.min)} avant sa naissance`
      const facts = [
        ...life.flatMap((fact) => (before(fact.span) ? [noted(signFact(id, fact), note(fact.span))] : [])),
        ...children.flatMap((child) => { const span = bornOf(child); return before(span) ? [noted(childFact(child), note(span))] : [] }),
      ]
      if (facts.length > 0) add('before-birth', [id], [birthFact(id), ...facts])
    }
    if (high(died)) {
      const after = (span: Span | undefined, days = 0): span is Span & { min: number } => low(span) && span.min > died.max + days
      const note = (span: Span & { min: number }) => `${isExact(died, span) ? '' : 'au moins '}${duration(died.max, span.min)} après son décès`
      const facts = [
        ...life.flatMap((fact) => (after(fact.span) ? [noted(signFact(id, fact), note(fact.span))] : [])),
        // Un enfant peut naître après la mort de son père.
        ...children.flatMap((child) => { const span = bornOf(child); return after(span, sexOf(id) === 'F' ? 0 : PREGNANCY_DAYS) ? [noted(childFact(child), note(span))] : [] }),
      ]
      if (facts.length > 0) add('after-death', [id], [deathFact(id), ...facts])
    }
    if (low(died)) {
      const facts = (person.deathSigns ?? []).flatMap((sign) => {
        const [span, personIds] = [read(sign), hostsOf(sign)]
        if (!high(span) || span.max >= died.min) return []
        const label = `Déjà décédé : ${eventLabel(sign.tag).toLowerCase()}${personIds.length > 0 ? ' de' : ''}`
        return [noted(signFact(id, { label, personIds, span, tag: sign.tag, raw: sign.date, ...(sign.of !== undefined && { recordId: sign.of }) }), `${isExact(died, span) ? '' : 'au moins '}${duration(span.max, died.min)} avant son décès`)]
      })
      if (facts.length > 0) add('dead-too-soon', [id], [deathFact(id), ...facts])
    }
    if (high(born) && low(died) && died.min >= shiftYears(born.max, limits.life + 1)) {
      add('long-life', [id], [birthFact(id), noted(deathFact(id), age(born.max, died.min, isExact(born, died), 'moins'))])
    }
    if (!born || faulty.has(id)) return

    if (low(born)) {
      const weddings = (tree.unions.get(id) ?? []).flatMap((family) => {
        const wed = read(family.marriage)
        return high(wed) && wed.max >= born.min && wed.max < shiftYears(born.min, limits.spouse) ? [noted(weddingFact(id, family), age(born.min, wed.max, isExact(born, wed), 'plus'))] : []
      })
      if (weddings.length > 0) add('young-spouse', [id], [birthFact(id), ...weddings])
      const young = children.flatMap((child) => {
        const span = bornOf(child)
        return high(span) && span.max < shiftYears(born.min, limits.parent) ? [noted(childFact(child), age(born.min, span.max, isExact(born, span), 'plus'))] : []
      })
      if (young.length > 0) add('young-parent', [id], [birthFact(id), ...young])
    }
    if (high(born)) {
      const most = sexOf(id) === 'F' ? limits.mother : limits.father
      const old = children.flatMap((child) => {
        const span = bornOf(child)
        return low(span) && span.min >= shiftYears(born.max, most + 1) ? [noted(childFact(child), age(born.max, span.min, isExact(born, span), 'moins'))] : []
      })
      if (old.length > 0) add('old-parent', [id], [birthFact(id), ...old])
    }
  }

  /** Enfants d'une même mère : des jumeaux naissent le même jour ou presque, sinon il faut le temps d'une grossesse. */
  function checkBirths(id: number) {
    if (sexOf(id) !== 'F') return
    const births = childrenOf(id)
      .flatMap((child) => { const span = bornOf(child); return low(span) && high(span) ? [{ child, span: span as Known }] : [] })
      .sort((a, b) => a.span.min - b.span.min || a.span.max - b.span.max)
    const pairs = births.slice(1).flatMap((next, index) => {
      const { child, span } = births[index]!
      const isClose = next.span.min - span.max > TWIN_DAYS && next.span.max - span.min < (limits.births * YEAR) / 12
      return isClose ? [[childFact(child), noted(childFact(next.child), `${isExact(span, next.span) ? '' : 'au plus '}${duration(span.min, next.span.max)} plus tard`)]] : []
    })
    // Trois naissances serrées citent deux fois celle du milieu : une ligne suffit.
    const facts = new Map<number, CheckFact>()
    for (const fact of pairs.flat()) if (fact.note || !facts.has(fact.personIds[0]!)) facts.set(fact.personIds[0]!, fact)
    if (facts.size > 0) add('close-births', [id], [...facts.values()])
  }

  function checkCouple(family: CompactFamily) {
    const [one, other, ...more] = family.partners
    if (one === undefined || other === undefined || one === other || more.length > 0) return
    const [a, b] = [bornOf(one), bornOf(other)]
    if (!a || !b || faulty.has(one) || faulty.has(other)) return
    const [elder, younger] = (a.min ?? a.max!) <= (b.min ?? b.max!) ? [one, other] : [other, one]
    const [first, last] = elder === one ? [a, b] : [b, a]
    if (!high(first) || !low(last) || last.min < shiftYears(first.max, limits.couple + 1)) return
    const gap = `${plural(yearsBetween(first.max, last.min), 'an')}${isExact(first, last) ? '' : ' au moins'} d’écart`
    add('couple-gap', [elder, younger], [birthFact(elder, `${birthName(elder)} de`, [elder]), noted(birthFact(younger, `${birthName(younger)} de`, [younger]), gap)])
  }

  const addDates = (ids: readonly number[], recordId: number, { rule, dates }: DateClash) =>
    add(rule, ids, dates.map(({ tag, date }) => ({ label: eventLabel(tag), personIds: [], date: formatDate(date), at: { recordId, personId: ids[0]!, tag, raw: date } })))

  const factOf = ({ label, personIds, date = '', rule }: Clue): CheckFact => ({ label, personIds, date, ...(rule && { note: rule }) })
  function addClash(ids: readonly number[], what: string, { from, to }: Clash) {
    if ([...ids, ...from.personIds, ...to.personIds].some((id) => faulty.has(id))) return
    add('no-room', ids, [factOf(from), factOf(to)], `${what} devrait avoir lieu à la fois après le premier fait et avant le second.`)
  }

  for (const person of tree.people) {
    checkLife(person)
    yield
  }
  for (const loop of yield* findLoops(tree)) {
    const names = loop.map((id) => displayName(personOf.get(id)))
    add('loop', [loop[0]!], loop.map((_, rank) => ({ label: 'Enfant de', personIds: [loop[(rank + 1) % loop.length]!], date: '' })), loop.length === 1 ? `${names[0]} est noté comme son propre parent.` : `${names[0]} est enfant ${[...names.slice(1), names[0]!].map(ofPerson).join(', enfant ')}.`)
  }
  for (const { id, clashes: own } of tree.people) {
    for (const clash of [own?.birth, own?.death]) if (clash) addDates([id], id, clash)
    checkBirths(id)
    // Les mêmes proches empêchent souvent de placer la naissance et le décès : un seul point suffit.
    const birth = clashes.birth(id)
    const death = birth ? undefined : clashes.death(id)
    if (birth) addClash([id], 'Sa naissance', birth)
    if (death) addClash([id], 'Son décès', death)
    yield
  }
  for (const family of new Set([...tree.unions.values()].flat())) {
    const ids = family.partners.slice(0, 2)
    if (family.clash) addDates(ids, family.id, family.clash)
    checkCouple(family)
    const clash = family.isUnmarried ? undefined : clashes.marriage(ids[0]!, family)
    if (clash) addClash(ids, 'Leur mariage', clash)
    yield
  }
  return [...issues.values()]
}

/** Boucles de parenté, chacune une fois : [enfant, parent, grand-parent…], le dernier étant enfant du premier. */
function* findLoops(tree: TreeIndex): Generator<undefined, number[][]> {
  const parentsOf = (id: number) => [...new Set(filiationsOf(tree, id).filter(({ kind }) => kind !== 'adoptive').flatMap(({ family }) => family.partners))]
  const isDone = new Set<number>()
  const loops: number[][] = []
  for (const { id: start } of tree.people) {
    if (isDone.has(start)) continue
    yield
    const path = [{ id: start, parents: parentsOf(start), next: 0 }]
    const ranks = new Map([[start, 0]])
    while (path.length > 0) {
      const step = path.at(-1)!
      const parent = step.parents[step.next++]
      if (parent === undefined) {
        isDone.add(step.id)
        ranks.delete(step.id)
        path.pop()
      } else if (ranks.has(parent)) loops.push(path.slice(ranks.get(parent)).map(({ id }) => id))
      else if (!isDone.has(parent)) {
        ranks.set(parent, path.length)
        path.push({ id: parent, parents: parentsOf(parent), next: 0 })
      }
    }
  }
  return loops
}

/** Impossible d'abord, puis les ancêtres directs du plus proche au plus lointain, puis l'ordre des contrôles. */
export function sortIssues(issues: readonly Issue[], ancestors?: Pick<Ancestors, 'numbers'>): Issue[] {
  const sosaOf = ({ personIds, otherIds }: Issue) => {
    const known = [...personIds, ...otherIds].flatMap((id) => ancestors?.numbers.get(id)?.[0] ?? [])
    return known.length > 0 ? known.reduce((least, one) => (one < least ? one : least)) : undefined
  }
  return issues
    .map((issue) => ({ issue, sosa: sosaOf(issue), isRare: !isImpossible(issue.rule) }))
    .sort((a, b) => {
      if (a.isRare !== b.isRare) return a.isRare ? 1 : -1
      if (a.sosa !== b.sosa) return a.sosa === undefined ? 1 : b.sosa === undefined ? -1 : a.sosa < b.sosa ? -1 : 1
      return CHECK_RULES.indexOf(a.issue.rule) - CHECK_RULES.indexOf(b.issue.rule)
    })
    .map(({ issue }) => issue)
}

/** Sépare ce qui reste à relire de ce que l'utilisateur a jugé normal. */
export function splitIssues(issues: readonly Issue[], exceptions: readonly CheckException[]): { open: Issue[]; normal: Issue[] } {
  const known = new Set(exceptions.map(keyOf))
  return { open: issues.filter(({ key }) => !known.has(key)), normal: issues.filter(({ key }) => known.has(key)) }
}
export const concerns = ({ personIds, otherIds }: Issue, isKept: (id: number) => boolean) => personIds.some(isKept) || otherIds.some(isKept)
