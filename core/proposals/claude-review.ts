import { isImpossible, concerns, RULE_HINTS, RULE_LABELS, sortIssues, splitIssues, type CheckException, type CheckFact, type Issue } from '../research/checks.ts'
import { pageOf, refsIn, rowOf, type ClaudeSource, type PageQuery } from './claude.ts'
import { formatDate } from '../dates/date-format.ts'
import { concernsPair, sortDuplicates, splitDuplicates, type Duplicate, type Pair } from '../merge/duplicates.ts'
import { eventLabel } from '../text/labels.ts'
import { recurringPeople, type CitedPerson, type Recurring } from '../research/recurring.ts'

/**
 * Ce que l'application a repéré d'elle-même dans un arbre, tel que Claude le lit : incohérences, doublons probables, et
 * témoins qui reviennent. Les règles sont celles des pages : core/research/checks.ts, core/merge/duplicates.ts et core/research/recurring.ts.
 */

export type IssueLevel = 'impossible' | 'rare'
interface ReviewQuery extends PageQuery {
  /** Seulement ce qui concerne cette personne. */
  personId?: number | undefined
  directAncestors?: boolean | undefined
}
export interface IssueQuery extends ReviewQuery {
  level?: IssueLevel | undefined
}

function isKeptBy({ direct }: ClaudeSource, { personId, directAncestors }: ReviewQuery): (id: number) => boolean {
  return (id) => (personId === undefined || id === personId) && (!directAncestors || direct.has(id))
}

// Incohérences

/** Les dates d'une personne masquée sont retirées de l'arbre lu : une contradiction à son sujet ne voudrait rien dire. */
const isReadable = ({ tree }: ClaudeSource, { rule, personIds }: Issue) => rule === 'loop' || personIds.every((id) => !tree.personOf.get(id)?.isHidden)

const describeFact = (source: ClaudeSource, { label, personIds, date, note }: CheckFact) => ({
  fact: label, ...(personIds.length > 0 && { people: refsIn(source, personIds) }), ...(date && { date }), ...(note && { note }),
})

function describeIssue(source: ClaudeSource, { rule, personIds, facts, text }: Issue, exceptions: readonly CheckException[]) {
  const wasNormal = exceptions.some((one) => one.rule === rule && one.personIds.join() === personIds.join())
  return {
    problem: RULE_LABELS[rule], level: (isImpossible(rule) ? 'impossible' : 'rare') as IssueLevel, people: refsIn(source, personIds),
    facts: facts.map((fact) => describeFact(source, fact)), ...(text && { text }), likelyCause: RULE_HINTS[rule],
    ...(wasNormal && { note: 'L’utilisateur a déjà jugé normal un point semblable pour cette personne, avec d’autres dates : demande-lui avant d’y revenir.' }),
  }
}

/** La liste « Incohérences » de l'application. */
export function issueList(source: ClaudeSource, issues: readonly Issue[], exceptions: readonly CheckException[], query: IssueQuery = {}) {
  const isKept = isKeptBy(source, query)
  const { open, normal } = splitIssues(issues.filter((one) => isReadable(source, one) && concerns(one, isKept)), exceptions)
  const impossible = open.filter(({ rule }) => isImpossible(rule)).length
  const asked = open.filter(({ rule }) => query.level === undefined || isImpossible(rule) === (query.level === 'impossible'))
  const { people, ...page } = pageOf(sortIssues(asked, source.ancestors), query, (one) => describeIssue(source, one, exceptions))
  return { impossible, rare: open.length - impossible, ...(normal.length > 0 && { judgedNormal: normal.length }), ...page, issues: people }
}

// Doublons

const describePair = ({ isLikely, reasons, gaps }: Duplicate) => ({ level: isLikely ? 'probable' : 'possible', inCommon: reasons, ...(gaps.length > 0 && { differences: gaps }) })

/** La liste « Doublons » de l'application. */
export function duplicateList(source: ClaudeSource, duplicates: readonly Duplicate[], distinct: readonly Pair[], query: ReviewQuery = {}) {
  const isKept = isKeptBy(source, query)
  const { open, distinct: apart } = splitDuplicates(duplicates.filter((one) => concernsPair(one, isKept)), distinct)
  const { people, ...page } = pageOf(sortDuplicates(open, source.ancestors), query, (one) => ({ ...describePair(one), people: one.personIds.map((id) => rowOf(source, id)) }))
  return { ...(apart.length > 0 && { judgedDifferent: apart.length }), ...page, pairs: people }
}

// Sur une fiche

export interface Review {
  issues: readonly Issue[]
  exceptions: readonly CheckException[]
  duplicates: readonly Duplicate[]
  distinct: readonly Pair[]
}
/** Ce qui est à vérifier sur une personne. Vide s'il n'y a rien. */
export function personReview(source: ClaudeSource, personId: number, { issues, exceptions, duplicates, distinct }: Review) {
  const isKept = (id: number) => id === personId
  const own = sortIssues(splitIssues(issues.filter((one) => isReadable(source, one) && concerns(one, isKept)), exceptions).open)
  const pairs = sortDuplicates(splitDuplicates(duplicates.filter((one) => concernsPair(one, isKept)), distinct).open)
  return {
    ...(own.length > 0 && { issues: own.map((one) => describeIssue(source, one, exceptions)) }),
    ...(pairs.length > 0 && { possibleDuplicates: pairs.map((one) => ({ ...describePair(one), with: refsIn(source, one.personIds.filter((id) => id !== personId)) })) }),
  }
}

// Témoins et parrains

/** Actes donnés pour chaque témoin. */
const SHOWN_ACTS = 10

export interface WitnessQuery extends PageQuery {
  /** Personnes autour de qui chercher. Tout l'arbre par défaut. */
  personIds?: readonly number[] | undefined
}

/** Les témoins et parrains qui reviennent, autour de quelqu'un comme dans une énigme, ou dans tout l'arbre. */
export function witnessList(source: ClaudeSource, citations: readonly CitedPerson[], { personIds, ...query }: WitnessQuery = {}) {
  const { tree } = source
  const partnersOf = new Map([...tree.unions.values()].flat().map(({ id, partners }) => [id, partners]))
  const describeAct = ({ hostId, tag, date, place, role }: CitedPerson) => ({
    role, ...(tag && { event: eventLabel(tag) }), of: refsIn(source, tree.personOf.has(hostId) ? [hostId] : (partnersOf.get(hostId) ?? [])), ...(date && { date: formatDate(date) }), ...(place && { place }),
  })
  const describe = ({ personId, name, near, elsewhere, isNamesake, isKin }: Recurring) => ({
    ...(personId === undefined ? { name: name! } : rowOf(source, personId)), ...(isNamesake && { sameSurname: true }), ...(isKin && { alreadyKnownRelative: true }),
    acts: near.slice(0, SHOWN_ACTS).map(describeAct), ...(near.length > SHOWN_ACTS && { moreActs: near.length - SHOWN_ACTS }), ...(elsewhere > 0 && { actsElsewhereInTree: elsewhere }),
  })
  const { people, ...page } = pageOf(recurringPeople(tree, citations, personIds), query, describe)
  return { ...page, witnesses: people }
}
