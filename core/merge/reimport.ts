import type { ProjectedIndividual, ProjectedLink } from '../gedcom/project.ts'
import { searchKey } from '../text/text.ts'

/**
 * Rattachement des individus lors d'un réimport. L'identifiant GEDCOM fait foi,
 * sauf s'il désigne clairement une autre personne. Quatre indices sont comparés :
 * nom, dates, famille et sexe.
 */

/** Écart toléré entre deux dates qui disent la même chose, en jours. */
const DATE_TOLERANCE_DAYS = 366

export interface MatchableTree {
  individuals: readonly Pick<ProjectedIndividual, 'key' | 'xref' | 'sex' | 'names' | 'events'>[]
  links: readonly Pick<ProjectedLink, 'family' | 'individual' | 'role'>[]
}

export interface IndividualMatching {
  /** Ancienne clé, nouvelle clé. */
  matches: Map<string, string>
  /** Personnes qui portent un réglage et dont le rattachement est à confirmer. */
  doubts: { key: string; candidates: string[] }[]
  /** Personnes sans équivalent sûr dans le nouveau fichier. */
  lost: string[]
}

type Verdict = 'agree' | 'close' | 'conflict' | 'unknown'
type Range = readonly [min: number | undefined, max: number | undefined]

interface Identity {
  key: string
  /** Identifiant et rang, pour comparer deux fichiers. */
  slot: string
  xref?: string
  sex?: string
  names: { full: string; given: ReadonlySet<string>; surname: string }[]
  birth?: Range
  death?: Range
  relatives: Record<'parents' | 'partners' | 'children', Identity[]>
}

function identitiesOf({ individuals, links }: MatchableTree): Identity[] {
  const slots = new Map<string, number>()
  const rangeOf = (events: ProjectedIndividual['events'], tags: readonly string[]): Range | undefined => {
    for (const tag of tags) {
      const event = events.find((one) => one.tag === tag && (one.dateMin !== undefined || one.dateMax !== undefined))
      if (event) return [event.dateMin, event.dateMax]
    }
    return undefined
  }
  const identities = individuals.map(({ key, xref, sex, names, events }): Identity => {
    const rank = slots.get(xref ?? '') ?? 0
    slots.set(xref ?? '', rank + 1)
    const birth = rangeOf(events, ['BIRT', 'CHR', 'BAPM'])
    const death = rangeOf(events, ['DEAT', 'BURI'])
    return {
      key,
      slot: `${xref ?? ''}#${rank}`,
      ...(xref && { xref }),
      ...(sex && sex !== 'U' && { sex }),
      names: names
        .filter((name) => name.key !== '')
        .map((name) => ({
          full: name.key,
          given: new Set(searchKey(name.given).split(' ').filter(Boolean)),
          surname: searchKey(name.surname),
        })),
      ...(birth && { birth }),
      ...(death && { death }),
      relatives: { parents: [], partners: [], children: [] },
    }
  })

  const byKey = new Map(identities.map((identity) => [identity.key, identity]))
  const families = new Map<string, { partners: Identity[]; children: Identity[] }>()
  for (const { family, individual, role } of links) {
    const identity = byKey.get(individual)
    if (!identity) continue
    const members = families.get(family) ?? { partners: [], children: [] }
    members[role === 'partner' ? 'partners' : 'children'].push(identity)
    families.set(family, members)
  }
  for (const { partners, children } of families.values()) {
    for (const partner of partners) {
      partner.relatives.children.push(...children)
      partner.relatives.partners.push(...partners.filter((other) => other !== partner))
    }
    for (const child of children) child.relatives.parents.push(...partners)
  }
  return identities
}

const isSubset = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].every((item) => b.has(item))

/** « close » : le nom ou un prénom seulement est commun, comme entre frères. */
function compareNames(a: Identity, b: Identity): Verdict {
  if (a.names.length === 0 || b.names.length === 0) return 'unknown'
  let best: Verdict = 'conflict'
  for (const one of a.names) {
    for (const other of b.names) {
      if (one.full === other.full) return 'agree'
      const sameSurname = one.surname === other.surname
      const bothGiven = one.given.size > 0 && other.given.size > 0
      const sameGiven = bothGiven && (isSubset(one.given, other.given) || isSubset(other.given, one.given))
      if (sameSurname && sameGiven) return 'agree'
      if ((sameSurname && one.surname !== '') || (bothGiven && [...one.given].some((name) => other.given.has(name)))) best = 'close'
    }
  }
  return best
}

function compareRanges(a: Range | undefined, b: Range | undefined): Verdict {
  if (!a || !b) return 'unknown'
  const [aMin = -Infinity, aMax = Infinity] = a
  const [bMin = -Infinity, bMax = Infinity] = b
  if (aMin - bMax > DATE_TOLERANCE_DAYS || bMin - aMax > DATE_TOLERANCE_DAYS) return 'conflict'
  // « après 1780 » est compatible avec presque tout : ce n'est pas une preuve.
  return [aMin, aMax, bMin, bMax].every(Number.isFinite) ? 'agree' : 'unknown'
}

function compareDates(a: Identity, b: Identity): Verdict {
  const verdicts = [compareRanges(a.birth, b.birth), compareRanges(a.death, b.death)]
  if (verdicts.includes('agree')) return 'agree'
  return verdicts.includes('conflict') ? 'conflict' : 'unknown'
}

function compareFamilies(a: Identity, b: Identity): Verdict {
  let isComparable = false
  for (const role of ['parents', 'partners', 'children'] as const) {
    const [ours, theirs] = [a.relatives[role], b.relatives[role]]
    if (ours.length === 0 || theirs.length === 0) continue
    isComparable = true
    const isShared = ours.some((one) =>
      theirs.some((other) => {
        const names = compareNames(one, other)
        // Un proche renommé garde son identifiant.
        return names === 'agree' || (names === 'close' && one.xref !== undefined && one.xref === other.xref)
      }),
    )
    if (isShared) return 'agree'
  }
  return isComparable ? 'conflict' : 'unknown'
}

interface Comparison {
  name: Verdict
  /** Indices qui diffèrent, sur quatre. */
  changes: number
  /** Dates ou famille communes. */
  support: number
}

const sexDiffers = (a: Identity, b: Identity) => a.sex !== undefined && b.sex !== undefined && a.sex !== b.sex

function compare(a: Identity, b: Identity): Comparison {
  const name = compareNames(a, b)
  const others = [compareDates(a, b), compareFamilies(a, b)]
  const changes =
    (name === 'close' || name === 'conflict' ? 1 : 0) +
    others.filter((verdict) => verdict === 'conflict').length +
    (sexDiffers(a, b) ? 1 : 0)
  return { name, changes, support: others.filter((verdict) => verdict === 'agree').length }
}

const sameRange = (a: Range | undefined, b: Range | undefined) => a?.[0] === b?.[0] && a?.[1] === b?.[1]

/** Parmi des homonymes, ceux que rien ne contredit et qu'une date ou un proche confirme. */
function confirmedAmong(identity: Identity, homonyms: readonly Identity[]): Identity[] {
  const confirmed: Identity[] = []
  const identical: Identity[] = []
  for (const one of homonyms) {
    // Les comparaisons les moins coûteuses d'abord : un nom courant a des centaines d'homonymes.
    if (sexDiffers(identity, one)) continue
    const dates = compareDates(identity, one)
    if (dates === 'conflict') continue
    const family = compareFamilies(identity, one)
    if (family === 'conflict' || (family === 'unknown' && dates === 'unknown')) continue
    confirmed.push(one)
    const hasSameDates = sameRange(identity.birth, one.birth) && sameRange(identity.death, one.death)
    if (hasSameDates && dates === 'agree' && family === 'agree') identical.push(one)
  }
  return identical.length === 1 ? identical : confirmed
}

/** Avis sur deux fiches qui portent le même identifiant. */
function judge({ name, changes, support }: Comparison): 'same' | 'other' | 'doubt' {
  // Une seule correction ne détache pas, sauf si rien d'autre ne permet de reconnaître la personne.
  if (changes === 0 || (changes === 1 && (name !== 'conflict' || support > 0))) return 'same'
  return name === 'conflict' && support === 0 && changes > 1 ? 'other' : 'doubt'
}

/**
 * Retrouve les anciens individus dans le nouveau fichier. `anchored` désigne ceux
 * qui portent un réglage, la racine par exemple : eux seuls donnent lieu à une question.
 */
export function matchIndividuals(
  before: MatchableTree,
  after: MatchableTree,
  anchored: ReadonlySet<string>,
): IndividualMatching {
  const old = identitiesOf(before)
  const next = identitiesOf(after)
  const bySlot = new Map(next.map((identity) => [identity.slot, identity]))
  const byName = new Map<string, Identity[]>()
  for (const identity of next) {
    for (const full of new Set(identity.names.map((name) => name.full))) {
      const known = byName.get(full)
      if (known) known.push(identity)
      else byName.set(full, [identity])
    }
  }

  const result: IndividualMatching = { matches: new Map(), doubts: [], lost: [] }
  const taken = new Set<Identity>()
  const attach = (identity: Identity, found: Identity) => {
    result.matches.set(identity.key, found.key)
    taken.add(found)
  }
  const homonyms = (identity: Identity) =>
    [...new Set(identity.names.flatMap((name) => byName.get(name.full) ?? []))].filter((one) => !taken.has(one))

  // 1. Même identifiant et rien qui diffère.
  const changed: Identity[] = []
  for (const identity of old) {
    const found = bySlot.get(identity.slot)
    if (found && compare(identity, found).changes === 0) attach(identity, found)
    else changed.push(identity)
  }

  // 2. Personne identique sous un autre identifiant, ou même identifiant avec une correction.
  // Toutes les propositions sont calculées avant d'être appliquées : l'ordre du fichier ne compte pas.
  const proposals = changed.map((identity) => {
    const holder = bySlot.get(identity.slot)
    const free = holder && !taken.has(holder) ? holder : undefined
    const verdict = free && judge(compare(identity, free))
    const perfect = confirmedAmong(identity, homonyms(identity).filter((one) => one !== free))
    const isClear = verdict === 'same' ? perfect.length === 0 : perfect.length === 1
    return { identity, free, verdict, choice: isClear ? (verdict === 'same' ? free : perfect[0]) : undefined }
  })
  const claims = new Map<Identity, number>()
  for (const { choice } of proposals) if (choice) claims.set(choice, (claims.get(choice) ?? 0) + 1)
  const unsettled = proposals.filter(({ identity, choice }) => {
    if (!choice || claims.get(choice) !== 1) return true
    attach(identity, choice)
    return false
  })

  // 3. Le reste est douteux ou perdu.
  for (const { identity, free, verdict } of unsettled) {
    if (!anchored.has(identity.key)) {
      result.lost.push(identity.key)
      continue
    }
    const candidates = next.filter((one) => {
      if (taken.has(one)) return false
      if (one === free) return verdict !== 'other'
      const { name, changes, support } = compare(identity, one)
      return name === 'agree' ? changes === 0 || support > 0 : name === 'close' && support === 2
    })
    if (candidates.length > 0) result.doubts.push({ key: identity.key, candidates: candidates.map(({ key }) => key) })
    else result.lost.push(identity.key)
  }
  return result
}

export interface MatchableRecord {
  key: string
  kind: string
  xref?: string
  /** Pour une famille : clés de ses membres. */
  partners?: readonly string[]
  children?: readonly string[]
  /** Contenu, sans l'identifiant ni les liens vers d'autres fiches. */
  content?: string
  /** Titre d'un acte, nom d'un dépôt, chemin d'une image, texte d'une note. */
  label?: string
}

/** Au moins la moitié des mots en commun, ou rien à comparer. */
function isLikeLabel(a = '', b = ''): boolean {
  if (a === b || a === '' || b === '') return true
  const [one, other] = [a, b].map((text) => new Set(searchKey(text).split(' ')))
  return [...one!].filter((word) => other!.has(word)).length * 2 >= Math.max(one!.size, other!.size)
}

/**
 * Retrouve les sources, images, dépôts et notes. L'identifiant seul ne suffit pas : un logiciel peut le donner à une autre
 * fiche à l'export suivant, et une citation viserait alors le mauvais acte.
 */
function matchContents(before: readonly MatchableRecord[], after: readonly MatchableRecord[]): Map<string, string> {
  const found = new Map<string, string>()
  const free = new Set(before)
  const pass = (keyOf: (record: MatchableRecord) => string | undefined, isUnique = false) => {
    const group = (list: Iterable<MatchableRecord>) => Map.groupBy([...list].filter((one) => keyOf(one) !== undefined), (one) => `${one.kind} ${keyOf(one)}`)
    const [old, next] = [group(free), group(after.filter(({ key }) => !found.has(key)))]
    for (const [name, records] of next) {
      const known = old.get(name) ?? []
      if (isUnique && (known.length !== 1 || records.length !== 1)) continue
      for (const [rank, record] of records.entries()) {
        const one = known[rank]
        if (!one) break
        found.set(record.key, one.key)
        free.delete(one)
      }
    }
  }
  const byXref = ({ xref }: MatchableRecord) => xref ?? ''
  pass((one) => (one.content === undefined ? undefined : `${byXref(one)} ${one.content}`))
  pass(({ content }) => content)
  pass((one) => (one.label ? `${byXref(one)} ${one.label}` : undefined))
  pass(({ label }) => label || undefined, true)
  // Même identifiant, titre corrigé.
  const old = Map.groupBy(free, (one) => `${one.kind} ${byXref(one)}`)
  for (const record of after) {
    if (found.has(record.key)) continue
    const one = old.get(`${record.kind} ${byXref(record)}`)?.shift()
    if (one && isLikeLabel(one.label, record.label)) found.set(record.key, one.key)
  }
  return found
}

/**
 * Retrouve les familles, sources, médias et notes. Aucun réglage n'y est attaché :
 * un doute donne simplement une nouvelle fiche. Renvoie l'ancienne clé pour chaque nouvelle.
 */
export function matchRecords(
  before: readonly MatchableRecord[],
  after: readonly MatchableRecord[],
  /** Ancien individu pour chaque nouveau. */
  individuals: ReadonlyMap<string, string>,
): Map<string, string> {
  const slotsOf = (records: readonly MatchableRecord[]) => {
    const ranks = new Map<string, number>()
    return records.map((record) => {
      const name = `${record.kind} ${record.xref ?? ''}`
      const rank = ranks.get(name) ?? 0
      ranks.set(name, rank + 1)
      return [`${name}#${rank}`, record] as const
    })
  }
  const couple = (keys: readonly string[] = []) => (keys.length > 1 ? keys.toSorted().join(' ') : undefined)
  const translate = (keys: readonly string[] = []) => keys.map((key) => individuals.get(key) ?? `nouveau ${key}`)

  const isFamily = ({ kind }: MatchableRecord) => kind === 'FAM'
  const bySlot = new Map(slotsOf(before.filter(isFamily)))
  const byCouple = new Map<string, MatchableRecord>()
  /** Un parent seul se reconnaît avec l'un de ses enfants. */
  const byParent = new Map<string, MatchableRecord>()
  const parentKeys = (partners: readonly string[] = [], children: readonly string[] = []) =>
    (partners.length < 2 ? children.map((child) => `${partners[0] ?? ''} > ${child}`) : [])
  for (const record of before) {
    const key = couple(record.partners)
    if (key && !byCouple.has(key)) byCouple.set(key, record)
    for (const one of parentKeys(record.partners, record.children)) if (!byParent.has(one)) byParent.set(one, record)
  }

  const found = matchContents(before.filter((one) => !isFamily(one)), after.filter((one) => !isFamily(one)))
  const taken = new Set<string>()
  const attach = (record: MatchableRecord, old: MatchableRecord) => {
    found.set(record.key, old.key)
    taken.add(old.key)
  }
  const pending: { record: MatchableRecord; partners: string[] }[] = []
  for (const [slot, record] of slotsOf(after.filter(isFamily))) {
    const old = bySlot.get(slot)
    const partners = translate(record.partners)
    const members = [...partners, ...translate(record.children)]
    const known = new Set([...(old?.partners ?? []), ...(old?.children ?? [])])
    const isSame = old && (members.some((key) => known.has(key)) || (members.length === 0 && known.size === 0))
    if (isSame) attach(record, old)
    else pending.push({ record, partners })
  }
  for (const { record, partners } of pending) {
    const old = [byCouple.get(couple(partners) ?? ''), ...parentKeys(partners, translate(record.children)).map((key) => byParent.get(key))]
      .find((one) => one !== undefined && !taken.has(one.key))
    if (old) attach(record, old)
  }
  return found
}
