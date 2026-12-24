import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { actFieldsOf } from '../../core/edit/act-entry.ts'
import { blankAct, isSingleEvent, type ActFields } from '../../core/edit/acts.ts'
import { CASE_TEXT_MAX, SIDES } from '../../core/research/cases.ts'
import type { ClaudeSource } from '../../core/proposals/claude.ts'
import { readDateInput } from '../../core/dates/date-input.ts'
import { EditError, FAMILY_EVENT_CHOICES, NAME_TYPES, needsType, PERSON_EVENT_CHOICES, readEditable, structure, type EventInput } from '../../core/edit/edit.ts'
import { eventLabel, nameTypeLabel } from '../../core/text/labels.ts'
import {
  MAX_PROOFS, peopleOf, readProposal, REASON_MAX, RELATION_KINDS, SESSION_TITLE_MAX, SUMMARY_MAX, type ProposalContent, type Ref, type Relation,
} from '../../core/proposals/proposals.ts'
import { PEDIGREE_CHOICES } from '../../core/edit/relatives.ts'
import { whenFree, type AppDatabase } from '../db/database.ts'
import type { TreeScope } from '../trees/access.ts'
import { ACT_SIZE_LIMIT, PhotoError } from '../photo-files.ts'
import { plainMessage, readSessionStatuses } from '../trees/proposals.ts'
import { readClaudeLinkName } from '../trees/queries.ts'
import { findRecord, openRecordStore } from '../trees/record-store.ts'
import type { Shields } from '../trees/shields.ts'
import { openSession, saveProposal, summarizeSession, withdrawProposals } from '../trees/writer/proposals.ts'
import { answer, refusal, ToolError } from './answers.ts'
import { describeCases, visibleCases } from './cases.ts'
import { openEvents } from './events.ts'
import { UPLOAD_MINUTES, type ClaudeFiles } from './files.ts'

/**
 * Outils par lesquels Claude propose. Aucun ne change l'arbre : une proposition attend à part que l'utilisateur la valide,
 * dans l'application, avec sa propre session. Un test le vérifie.
 */

const MAX_SESSIONS = 20
/** Niveaux de la norme GEDCOM. */
const CONFIDENCE = { proven: '3', deduced: '2', doubtful: '1', hypothesis: '0' } as const
const NOBODY = 'Cette personne n’est pas dans l’arbre.'

const treeId = z.number().int().describe('Identifiant de l’arbre, donné par list_trees')
const sessionId = z.number().int().describe('Séance ouverte avec start_session')
const line = z.string().max(500)
const date = line.describe('Date en français : « 12 mars 1802 », « vers 1800 », « avant 1820 », « entre 1800 et 1805 ». Le texte exact de la source, sans rien préciser de plus')
const place = line.describe('Lieu, du plus précis au plus large : commune, département, pays')
const ref = z.object({
  personId: z.number().int().optional().describe('Personne de l’arbre'),
  proposalId: z.number().int().optional().describe('Ou personne qu’une de tes propositions ajoute'),
}).describe('Une personne : personId ou proposalId, pas les deux')
const relation = z.object({
  kind: z.enum(RELATION_KINDS).describe('Ce que la personne est pour « of » : son parent, son enfant, son frère ou sa sœur, son conjoint'),
  of: ref,
  otherParent: ref.optional().describe('Pour un enfant : son autre parent, si « of » a plusieurs unions'),
  filiation: z.enum(PEDIGREE_CHOICES).optional().describe('Nature de la filiation. birth par défaut, uncertain si elle n’est pas prouvée'),
  marriageDate: date.optional(), marriagePlace: place.optional(),
})
const proof = {
  treeId, sessionId,
  reason: z.string().min(1).max(REASON_MAX).describe('Justification : ce qui permet de l’affirmer, et ce qui reste incertain'),
  source: z.object({
    actId: z.number().int().optional().describe('Source déjà dans l’arbre : actId d’une source lue avec get_person'),
    proposalId: z.number().int().optional().describe('Ou source proposée avec propose_source'),
    page: line.optional().describe('Page ou vue, si la source est un registre entier'),
    confidence: z.enum(['proven', 'deduced', 'doubtful', 'hypothesis']).describe('proven : la source l’affirme elle-même. deduced : tu le déduis. doubtful : douteux. hypothesis : à vérifier'),
  }).optional().describe('Source qui le prouve. Sans elle, la proposition est marquée comme hypothèse'),
  replaces: z.number().int().optional().describe('Une de tes propositions encore en attente dans cette séance, à remplacer par celle-ci'),
}
const imageUrl = z.string().max(2000).describe(`Adresse directe d’une image JPEG, PNG ou WebP, ou d’un PDF, ${ACT_SIZE_LIMIT}`)
const eventNames = (tags: readonly string[]) => tags.map((tag) => `${tag} = ${eventLabel(tag)}`).join(', ')

interface Context {
  db: AppDatabase
  shields: Shields
  files: ClaudeFiles
  linkId: string
  origin: string
  /** Lève une ToolError si l'arbre n'est pas ouvert à cette connexion. */
  open: (treeId: number) => { scope: TreeScope; source: ClaudeSource }
}
interface Proof {
  treeId: number
  sessionId: number
  reason: string
  source?: { actId?: number | undefined; proposalId?: number | undefined; page?: string | undefined; confidence: keyof typeof CONFIDENCE } | undefined
  replaces?: number | undefined
}
type PersonInput = z.infer<typeof ref>

function readPerson({ personId, proposalId }: PersonInput): Ref {
  if (personId !== undefined && proposalId === undefined) return { id: personId }
  if (proposalId !== undefined && personId === undefined) return { proposal: proposalId }
  throw new ToolError('Désigne chaque personne par personId ou par proposalId, pas les deux.')
}
const readRelation = ({ kind, of, otherParent, filiation = 'birth', marriageDate = '', marriagePlace = '' }: z.infer<typeof relation>): Relation => ({
  kind, of: readPerson(of), with: kind === 'child' && otherParent ? readPerson(otherParent) : null, pedigree: filiation, marriage: { date: checkDate(marriageDate), place: marriagePlace },
})
/** Une date que l'application ne comprend pas serait gardée en toutes lettres : Claude peut l'écrire mieux. */
function checkDate(text: string): string {
  if (text.trim() !== '' && readDateInput(text) === undefined) throw new ToolError(`« ${text} » n’est pas une date comprise. Écris par exemple « 12 mars 1802 », « mars 1802 », « vers 1800 » ou « entre 1800 et 1805 ».`)
  return text
}

export function registerProposalTools(server: McpServer, { db, shields, files, linkId, origin, open }: Context): void {
  const annotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

  const write = (run: () => unknown) => work(() => whenFree(run))
  const work = async (run: () => Promise<unknown>) => {
    try {
      const result = await run()
      return answer(() => result)
    } catch (error) {
      // Le message d'un refus peut nommer quelqu'un que cette connexion ne voit pas.
      return refusal(error instanceof PhotoError ? new ToolError(error.message) : error instanceof EditError ? new ToolError(plainMessage(error)) : error)
    }
  }

  /** L'arbre, et ce que cette connexion a le droit d'y désigner. */
  const enter = (id: number) => {
    const { scope, source } = open(id)
    const shield = shields.of(db, scope)
    const isVisible = (personId: number) => source.tree.personOf.has(personId) && !source.tree.personOf.get(personId)!.isHidden
    const isKnownAct = (actId: number) => {
      const act = findRecord(db, scope, actId)
      const xref = act?.kind === 'SOUR' ? act.xref : null
      return xref !== null && (!shield || shield.clean({ ...structure('INDI'), children: [{ ...structure('SOUR'), pointer: xref }] }).children.length > 0)
    }
    const unionsOf = (personId: number, spouse: number | undefined) =>
      (source.tree.unions.get(personId) ?? []).filter(({ partners }) => spouse === undefined || partners.includes(spouse))
    return { scope, source, shield, isVisible, isKnownAct, unionsOf, events: openEvents(db, scope, shield) }
  }
  type Entered = ReturnType<typeof enter>

  const save = ({ scope, isVisible, isKnownAct }: Entered, content: ProposalContent, { sessionId: session, reason, source, replaces }: Proof, images: string[] = []) => {
    if (!peopleOf(content).every((one) => !('id' in one) || isVisible(one.id))) throw new ToolError(NOBODY)
    if (source && (source.actId === undefined) === (source.proposalId === undefined)) throw new ToolError('Désigne la source par actId ou par proposalId, pas les deux.')
    if (source?.actId !== undefined && !isKnownAct(source.actId)) throw new ToolError('Cette source n’est pas dans l’arbre.')
    const proposal = readProposal({
      content, reason, page: source?.page ?? '', quality: CONFIDENCE[source?.confidence ?? 'hypothesis'],
      source: source ? (source.actId !== undefined ? { id: source.actId } : { proposal: source.proposalId }) : null,
    })
    if (!proposal) throw new ToolError('Cette proposition n’est pas valide. Vérifie ses valeurs.')
    // Ajoutée après la lecture : seul le serveur nomme un fichier.
    if (proposal.content.kind === 'act' && images.length > 0) proposal.content.images = images
    const { id, title, needs, isKnown } = saveProposal(db, scope, session, proposal, replaces)
    return { proposalId: id, title, state: 'pending', ...(isKnown && { alreadyPending: true }), ...(needs.length > 0 && { needs }), ...(!source && content.kind !== 'act' && content.kind !== 'clue' && content.kind !== 'remove-note' && { isHypothesis: true }) }
  }

  server.registerTool('start_session', {
    title: 'Ouvrir une séance', annotations,
    description: 'Ouvre une séance de recherche dans un arbre : tes propositions y sont rangées ensemble. Une séance par recherche.',
    inputSchema: z.object({ treeId, title: z.string().trim().min(1).max(SESSION_TITLE_MAX).describe('Ce que tu cherches, en quelques mots') }),
  }, ({ treeId: id, title }) => write(() => ({ sessionId: openSession(db, open(id).scope, readClaudeLinkName(db, linkId), title) })))

  server.registerTool('summarize_session', {
    title: 'Résumer une séance', annotations: { ...annotations, idempotentHint: true },
    description: 'Écrit le résumé d’une séance, que l’utilisateur lit avant tes propositions. Un nouveau résumé remplace le précédent.',
    inputSchema: z.object({ treeId, sessionId, summary: z.string().trim().min(1).max(SUMMARY_MAX).describe('Ce que tu as cherché, où, ce que tu as trouvé, ce qui manque encore') }),
  }, ({ treeId: id, sessionId: session, summary }) => write(() => {
    if (!summarizeSession(db, open(id).scope, session, summary)) throw new ToolError('Cette séance n’existe pas.')
    return { sessionId: session }
  }))

  server.registerTool('list_proposals', {
    title: 'Relire les propositions', annotations: { ...annotations, readOnlyHint: true, idempotentHint: true },
    description: 'Donne les séances récentes et l’état de leurs propositions : en attente, validée, refusée avec le motif de l’utilisateur, retirée, ou périmée parce que l’arbre a changé.',
    inputSchema: z.object({ treeId, sessionId: sessionId.optional(), limit: z.number().int().min(1).max(MAX_SESSIONS).optional().describe('Séances à rendre, 5 par défaut') }),
  }, ({ treeId: id, sessionId: session, limit = 5 }) => answer(() => {
    const { scope, source } = open(id)
    const shield = shields.of(db, scope)
    const shown = new Set(visibleCases(db, scope, source, shield).shown.map((one) => one.id))
    return { sessions: readSessionStatuses(db, scope, shield, { sessionId: session, limit, isCaseShown: (one) => shown.has(one) }) }
  }))

  server.registerTool('withdraw_proposal', {
    title: 'Retirer une proposition', annotations: { ...annotations, idempotentHint: true },
    description: 'Retire une de tes propositions encore en attente. L’arbre ne change pas.',
    inputSchema: z.object({ treeId, proposalId: z.number().int() }),
  }, ({ treeId: id, proposalId }) => write(() => {
    if (!withdrawProposals(db, open(id).scope, [proposalId])) throw new ToolError('Cette proposition n’est plus en attente.')
    return { proposalId, state: 'withdrawn' }
  }))

  server.registerTool('propose_person', {
    title: 'Proposer une personne', annotations,
    description: 'Propose d’ajouter une personne absente de l’arbre, avec son lien de famille. Cherche-la d’abord avec search_people : elle y est peut-être déjà.',
    inputSchema: z.object({
      ...proof, given: line.describe('Prénoms, vide s’ils sont inconnus'), surname: line.describe('Nom de famille de naissance, vide s’il est inconnu'), sex: z.enum(['M', 'F', 'U']).describe('U si la source ne le dit pas'),
      birthDate: date.optional(), birthPlace: place.optional(),
      isDead: z.boolean().describe('Vrai si la personne est décédée, même sans date connue'), deathDate: date.optional(), deathPlace: place.optional(),
      relation: relation.optional().describe('Lien avec quelqu’un de l’arbre. À donner sauf si la personne n’a aucun lien connu'),
    }),
  }, ({ given, surname, sex, birthDate = '', birthPlace = '', isDead, deathDate = '', deathPlace = '', relation: link, ...own }) => write(() => {
    if (given.trim() === '' && surname.trim() === '') throw new ToolError('Donne au moins un prénom ou un nom de famille.')
    const person = { given, surname, sex, birth: { date: checkDate(birthDate), place: birthPlace }, isDead: isDead || deathDate !== '' || deathPlace !== '', death: { date: checkDate(deathDate), place: deathPlace } }
    return save(enter(own.treeId), { kind: 'person', person, relation: link ? readRelation(link) : null }, own)
  }))

  server.registerTool('propose_link', {
    title: 'Proposer un lien de famille', annotations,
    description: 'Propose de relier deux personnes déjà dans l’arbre, ou de corriger la nature d’une filiation : si le lien existe, donne-lui sa nouvelle filiation.',
    inputSchema: z.object({ ...proof, person: ref, relation }),
  }, ({ person, relation: link, ...own }) => write(() => save(enter(own.treeId), { kind: 'link', person: readPerson(person), relation: readRelation(link) }, own)))

  server.registerTool('propose_event', {
    title: 'Proposer un événement', annotations,
    description: 'Propose un événement, un métier ou une information, ou la correction d’un événement connu. Pour corriger, donne son eventId, lu avec get_person, et seulement ce qui change.',
    inputSchema: z.object({
      ...proof, person: ref,
      eventId: z.string().max(40).optional().describe('Événement à corriger'),
      event: z.enum([...PERSON_EVENT_CHOICES, ...FAMILY_EVENT_CHOICES]).optional().describe(`Sorte d’un nouvel événement. Pour une personne : ${eventNames(PERSON_EVENT_CHOICES)}. Pour un couple : ${eventNames(FAMILY_EVENT_CHOICES)}`),
      ofCouple: z.boolean().optional().describe('Vrai si le nouvel événement concerne le couple et non la personne seule. Inutile pour un mariage ou un divorce'),
      spouse: ref.optional().describe('Conjoint, pour un nouvel événement de couple, si la personne a plusieurs unions'),
      typeName: line.optional().describe('Nom de l’événement, pour EVEN et FACT. Pour une adoption : « simple » ou « plénière », si la source le dit'),
      adopters: z.array(ref).min(1).max(2).optional().describe('Pour une adoption : qui adopte, une personne ou deux. Le lien de famille est proposé avec l’événement s’il manque. Quand le conjoint d’un parent adopte seul, ne cite que lui. Les parents de naissance ne changent pas'),
      value: line.optional().describe('Métier, titre, nationalité, description…'), date: date.optional(), place: place.optional(), cause: line.optional().describe('Cause, pour un décès'),
      note: z.string().max(5000).optional().describe('Note à ajouter à cet événement'),
      isOtherVersion: z.boolean().optional().describe('Vrai pour ajouter une seconde version d’un fait déjà connu, quand deux sources se contredisent, au lieu de le corriger'),
    }),
  }, ({ person, eventId, event: tag, ofCouple, spouse, typeName, adopters, value, date: when, place: where, cause, note, isOtherVersion, ...own }) => write(() => {
    const entered = enter(own.treeId)
    const { events, isVisible, shield, unionsOf } = entered
    const who = readPerson(person)
    if ('id' in who && !isVisible(who.id)) throw new ToolError(NOBODY)
    const adopting = (sort: string) => {
      if (!adopters) return {}
      if (sort !== 'ADOP') throw new ToolError('adopters ne sert que pour une adoption.')
      return { adopters: adopters.map(readPerson) }
    }
    if (when !== undefined) checkDate(when)
    const fill = (from: EventInput): EventInput => ({
      ...from, type: typeName ?? from.type, value: value ?? from.value, date: when ?? from.date, place: where ?? from.place, cause: cause ?? from.cause,
      notes: [...from.notes, ...(note?.trim() ? [{ at: null, text: note }] : [])],
    })
    if (eventId !== undefined) {
      const known = 'id' in who ? events.find(eventId) : undefined
      const union = 'id' in who && known && known.recordId !== who.id ? unionsOf(who.id, undefined).find(({ id }) => id === known.recordId) : undefined
      if (!known || !('id' in who) || (known.recordId !== who.id && !union)) throw new ToolError('Cet événement n’est pas sur cette fiche, ou il a changé. Relis-la avec get_person.')
      const partner = union?.partners.find((id) => id !== who.id)
      return save(entered, { kind: 'event', person: who, isUnion: union !== undefined, spouse: partner === undefined ? null : { id: partner }, target: known.input, event: fill(known.input), ...adopting(known.input.tag) }, own)
    }
    if (tag === undefined) throw new ToolError('Donne la sorte de l’événement avec event, ou son eventId pour le corriger.')
    if (needsType(tag) && !typeName?.trim()) throw new ToolError('Donne le nom de cet événement avec typeName.')
    const isFor = (tags: readonly string[]) => tags.includes(tag)
    const isUnion = !isFor(PERSON_EVENT_CHOICES) || (isFor(FAMILY_EVENT_CHOICES) && (ofCouple === true || spouse !== undefined))
    const mate = isUnion && spouse ? readPerson(spouse) : null
    if ('id' in who && (!mate || 'id' in mate)) {
      const hosts = isUnion ? unionsOf(who.id, mate?.id).map(({ id }) => id) : [who.id]
      // Rien n'est montré de l'union d'une personne masquée : rien ne s'y propose non plus.
      if (hosts.some((id) => shield?.hiddenFamilies.has(id))) throw new ToolError('Cette union concerne une personne masquée.')
      const known = isSingleEvent(tag) && !isOtherVersion ? hosts.flatMap((id) => events.ofTag(id, tag)) : []
      if (known.length > 0) throw new ToolError(`Cet événement est déjà connu : corrige-le avec eventId ${known.join(' ou ')}, ou donne isOtherVersion si deux sources se contredisent.`)
    }
    return save(entered, { kind: 'event', person: who, isUnion, spouse: mate, target: null, event: fill({ tag, type: '', value: '', date: '', place: '', cause: '', notes: [] }), ...adopting(tag) }, own)
  }))

  server.registerTool('propose_name', {
    title: 'Proposer un nom', annotations,
    description: 'Propose de corriger le nom principal, le surnom ou le sexe d’une personne : ne donne que ce qui change. Ou propose un autre nom, avec otherNameKind : il s’ajoute aux noms connus, et le nom principal ne change pas. Un nom d’adoption ou marital est un autre nom, jamais une correction du nom de naissance.',
    inputSchema: z.object({ ...proof, personId: z.number().int(), given: line.optional(), surname: line.optional(), nickname: line.optional(), sex: z.enum(['M', 'F', 'U']).optional(),
      otherNameKind: z.enum(NAME_TYPES).optional().describe(`Pour ajouter un autre nom, sa sorte. ${NAME_TYPES.map((one) => `${one} : ${nameTypeLabel(one)}`).join('. ')}`) }),
  }, ({ personId, given, surname, nickname, sex, otherNameKind, ...own }) => write(() => {
    const entered = enter(own.treeId)
    if (!entered.isVisible(personId)) throw new ToolError(NOBODY)
    const { names: [name], sex: known } = readEditable(findRecord(db, entered.scope, personId)!.structure)
    if (otherNameKind !== undefined) {
      if (nickname !== undefined || sex !== undefined) throw new ToolError('Un autre nom se propose seul : fais une autre proposition pour le surnom ou le sexe.')
      if (!given?.trim() && !surname?.trim()) throw new ToolError('Donne les prénoms ou le nom de famille de cet autre nom.')
      return save(entered, { kind: 'name', person: { id: personId }, given: given ?? name?.given ?? '', surname: surname ?? name?.surname ?? '', type: otherNameKind }, own)
    }
    return save(entered, {
      kind: 'identity', person: { id: personId }, given: given ?? name?.given ?? '', surname: surname ?? name?.surname ?? '', nickname: nickname ?? name?.nickname ?? '', sex: sex ?? known,
    }, own)
  }))

  server.registerTool('propose_note', {
    title: 'Proposer une note', annotations,
    description: 'Propose d’ajouter une note à la fiche d’une personne : un contexte, un récit, une piste.',
    inputSchema: z.object({ ...proof, person: ref, text: z.string().trim().min(1).max(REASON_MAX * 5) }),
  }, ({ person, text, ...own }) => write(() => save(enter(own.treeId), { kind: 'note', person: readPerson(person), text }, own)))

  server.registerTool('propose_note_removal', {
    title: 'Proposer de retirer une note', annotations,
    description: 'Propose de retirer une note déjà dans l’arbre, sur la fiche d’une personne, sur un événement ou sur une union. Une note à la fois, par son noteId, lu avec get_person. Lis-la en entier avant, avec fullTexts. Une note partagée n’est retirée que de cette fiche. Pour une note que tu as proposée et qui attend encore, sers-toi de withdraw_proposal.',
    inputSchema: z.object({
      treeId, sessionId, replaces: proof.replaces, reason: z.string().min(1).max(REASON_MAX).describe('Pourquoi la retirer : demande de l’utilisateur, doublon, erreur, ou contenu repris ailleurs, et où'),
      personId: z.number().int().describe('Personne dont la fiche montre cette note'), noteId: z.string().max(40).describe('Note à retirer'),
    }),
  }, ({ personId, noteId, ...own }) => write(() => {
    const entered = enter(own.treeId)
    if (!entered.isVisible(personId)) throw new ToolError(NOBODY)
    const note = entered.events.findNote(noteId)
    const union = note && note.recordId !== personId ? entered.unionsOf(personId, undefined).find(({ id }) => id === note.recordId) : undefined
    if (!note || (note.recordId !== personId && !union)) throw new ToolError('Cette note n’est pas sur cette fiche, ou elle a changé. Relis-la avec get_person.')
    const partner = union?.partners.find((id) => id !== personId)
    const { event, text, copy } = note
    return save(entered, { kind: 'remove-note', person: { id: personId }, isUnion: union !== undefined, spouse: partner === undefined ? null : { id: partner }, event, text, copy }, own)
  }))

  server.registerTool('propose_source', {
    title: 'Proposer une source ou une transcription', annotations: { ...annotations, openWorldHint: true },
    description: 'Propose d’ajouter une source, avec son image et sa transcription, ou de compléter une source connue : donne alors son actId et seulement ce qui change. La réponse dit combien d’images sont jointes, et pourquoi une image manque.',
    inputSchema: z.object({
      treeId, sessionId, reason: proof.reason, replaces: proof.replaces,
      actId: z.number().int().optional().describe('Source de l’arbre à compléter'),
      title: line.optional().describe('Titre, à donner pour une nouvelle source : « Naissance de Jean Témoin, 12 mars 1802 »'),
      repository: line.optional().describe('Dépôt d’archives ou site'), callNumber: line.optional().describe('Cote'), register: line.optional().describe('Registre'), view: line.optional().describe('Vue ou page'),
      link: z.string().max(500).optional().describe('Adresse web de l’image ou de la notice'),
      imageUrls: z.array(imageUrl).max(MAX_PROOFS).optional().describe('Images ou PDF de l’acte, dans l’ordre des pages'),
      transcription: z.string().max(50_000).optional().describe('Texte de l’acte, tel qu’il est écrit. Marque [?] ce que tu ne lis pas'),
    }),
  }, ({ actId, title, repository, callNumber, register, view, link, transcription, imageUrls = [], ...own }) => work(async () => {
    // L'arbre est vérifié avant tout téléchargement.
    const { scope } = open(own.treeId)
    const found = await Promise.all(imageUrls.map((one) => files.fetch(one)))
    const problems = found.flatMap((one, rank) => ('problem' in one ? [{ url: imageUrls[rank], problem: one.problem }] : []))
    const contents = found.flatMap((one) => ('content' in one ? [one.content] : []))
    const saved = await files.keep(scope, contents, (names) => propose(names))
    return { ...saved, files: contents.length, ...(problems.length > 0 && { missingFiles: problems }) }

    function propose(names: string[]) {
      const entered = enter(own.treeId)
      if (actId !== undefined && !entered.isKnownAct(actId)) throw new ToolError('Cette source n’est pas dans l’arbre.')
      const known = actId === undefined ? blankAct() : actFieldsOf(openRecordStore(db, entered.scope), actId)
      const fields: ActFields = {
        title: title ?? known.title, repository: repository ?? known.repository, callNumber: callNumber ?? known.callNumber, register: register ?? known.register,
        view: view ?? known.view, link: link ?? known.link, transcription: transcription ?? known.transcription,
      }
      if (fields.title.trim() === '') throw new ToolError('Donne un titre à cette source.')
      return save(entered, { kind: 'act', act: actId ?? null, fields }, own, names)
    }
  }))

  server.registerTool('list_cases', {
    title: 'Dossiers d’énigme', annotations: { ...annotations, readOnlyHint: true, idempotentHint: true },
    description: 'Lit les dossiers d’énigme de l’utilisateur : une question, des hypothèses, les indices pour et contre chacune, les registres déjà lus. Par défaut, seulement ceux en cours : un dossier en pause ou résolu n’est pas à reprendre sans demande.',
    inputSchema: z.object({ treeId, includeClosed: z.boolean().optional().describe('Vrai pour lire aussi les dossiers en pause et résolus') }),
  }, ({ treeId: id, includeClosed = false }) => answer(() => {
    const { scope, source, shield, isKnownAct } = enter(id)
    return describeCases(db, scope, source, shield, isKnownAct, includeClosed)
  }))

  const caseId = z.number().int().describe('Dossier, donné par list_cases')
  const enterCase = (id: number, wanted: number) => {
    const entered = enter(id)
    if (!visibleCases(db, entered.scope, entered.source, entered.shield).shown.some((one) => one.id === wanted)) throw new ToolError('Ce dossier n’existe pas. list_cases donne ceux qui sont ouverts.')
    return entered
  }
  const lead = { treeId, sessionId, caseId, reason: proof.reason, replaces: proof.replaces }
  const leadText = z.string().trim().max(CASE_TEXT_MAX)

  server.registerTool('propose_hypothesis', {
    title: 'Proposer une hypothèse', annotations,
    description: 'Propose une réponse possible à la question d’un dossier d’énigme. Appuie-la ensuite sur des indices avec propose_clue, y compris ceux qui la contredisent.',
    inputSchema: z.object({ ...lead, text: leadText.min(1).describe('L’hypothèse, en une phrase'), person: ref.optional().describe('Personne qu’elle désigne, si elle est dans l’arbre ou déjà proposée') }),
  }, ({ caseId: wanted, text, person, ...own }) => write(() => save(enterCase(own.treeId, wanted), { kind: 'hypothesis', caseId: wanted, text, person: person ? readPerson(person) : null }, own)))

  server.registerTool('propose_clue', {
    title: 'Proposer un indice', annotations,
    description: 'Propose un indice pour un dossier d’énigme : un fait lu quelque part, qui appuie ou contredit des hypothèses. Un indice qui contredit vaut autant qu’un indice qui appuie. Un seul fait par indice.',
    inputSchema: z.object({
      ...lead, text: leadText.min(1).describe('Ce que dit l’indice, sans l’interpréter'),
      weights: z.array(z.object({
        hypothesisId: z.number().int().optional().describe('Hypothèse du dossier, donnée par list_cases'), proposalId: z.number().int().optional().describe('Ou hypothèse proposée avec propose_hypothesis'),
        side: z.enum(SIDES).describe('for : il l’appuie. against : il la contredit'),
      })).max(30).optional().describe('Ce qu’il dit de chaque hypothèse concernée'),
      reference: line.optional().describe('Où il a été lu : acte, registre, vue'), link: z.string().max(500).optional().describe('Adresse web, en https'),
      act: z.object({ actId: z.number().int().optional(), proposalId: z.number().int().optional() }).optional().describe('Source qui le montre : actId d’une source de l’arbre, ou proposalId d’une source proposée avec propose_source'),
    }),
  }, ({ caseId: wanted, text, weights = [], reference = '', link = '', act, ...own }) => write(() => save(enterCase(own.treeId, wanted), {
    kind: 'clue', caseId: wanted, text, reference, link,
    weights: weights.map(({ hypothesisId, proposalId, side }) => {
      if ((hypothesisId === undefined) === (proposalId === undefined)) throw new ToolError('Désigne chaque hypothèse par hypothesisId ou par proposalId, pas les deux.')
      return { hypothesis: hypothesisId !== undefined ? { id: hypothesisId } : { proposal: proposalId! }, side }
    }),
  }, { ...own, ...(act && { source: { ...act, confidence: 'deduced' as const } }) })))

  const waiting = z.number().int().describe('Proposition faite avec propose_source, encore en attente')
  server.registerTool('attach_image', {
    title: 'Joindre l’image d’un acte', annotations: { ...annotations, openWorldHint: true },
    description: 'Joint l’image ou le PDF d’un acte à une source que tu as proposée, depuis son adresse web. L’application télécharge le fichier et le montre à l’utilisateur. L’arbre ne change pas.',
    inputSchema: z.object({ treeId, proposalId: waiting, imageUrl }),
  }, ({ treeId: id, proposalId, imageUrl: address }) => work(async () => {
    const { scope } = open(id)
    const found = await files.fetch(address)
    if ('problem' in found) throw new ToolError(found.problem)
    return { proposalId, files: await files.attach(scope, proposalId, found.content) }
  }))

  server.registerTool('create_upload_link', {
    title: 'Préparer l’envoi d’un fichier', annotations,
    description: 'Donne une adresse où envoyer un fichier que tu as dans ton espace de travail, par exemple une photo d’acte donnée par l’utilisateur, pour le joindre à une source que tu as proposée. Un fichier par adresse.',
    inputSchema: z.object({ treeId, proposalId: waiting }),
  }, ({ treeId: id, proposalId }) => write(() => {
    const url = `${origin}/api/claude-files/${files.open(linkId, open(id).scope, proposalId)}`
    return {
      proposalId, url, command: `curl --fail-with-body -T CHEMIN_DU_FICHIER '${url}'`, validForMinutes: UPLOAD_MINUTES, accepts: `JPEG, PNG, WebP ou PDF, ${ACT_SIZE_LIMIT}`,
      ifBlocked: `Si ton espace de travail n’a pas accès à ${new URL(origin).hostname}, l’utilisateur peut l’autoriser dans Claude : Paramètres, Capacités, « Domaines autorisés supplémentaires », puis une nouvelle conversation. Sinon, il ajoute l’image sur la page « Propositions ».`,
    }
  }))
}
