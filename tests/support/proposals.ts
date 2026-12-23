import { blankPerson } from '../../core/edit/relative-choices.ts'
import type { NewPerson } from '../../core/edit/relatives.ts'
import { blankRelation, type Proposal, type ProposalContent, type Ref, type Relation, type RelationKind } from '../../core/proposals/proposals.ts'
import type { EventInput } from '../../core/edit/edit.ts'

export const proposal = (content: ProposalContent, change: Partial<Omit<Proposal, 'content'>> = {}): Proposal =>
  ({ content, source: null, page: '', quality: '2', reason: 'Trouvé dans un registre fictif', ...change })
export const eventInput = (tag: string, change: Partial<EventInput> = {}): EventInput => ({ tag, type: '', value: '', date: '', place: '', cause: '', notes: [], ...change })

export const addPerson = (given: string, sex: string, relation: [RelationKind, Ref] | null, change: Partial<NewPerson> = {}, more: Partial<Relation> = {}): ProposalContent => ({
  kind: 'person', person: { ...blankPerson(), given, surname: 'Témoin', sex, ...change }, relation: relation && { ...blankRelation(...relation), ...more },
})
export const addLink = (person: Ref, kind: RelationKind, of: Ref, more: Partial<Relation> = {}): ProposalContent =>
  ({ kind: 'link', person, relation: { ...blankRelation(kind, of), ...more } })
export const addEvent = (person: Ref, event: EventInput, target: EventInput | null = null): ProposalContent =>
  ({ kind: 'event', person, isUnion: false, spouse: null, target, event })
