import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { APP_TAGS, takeAppLines, type FoundPortrait } from '../../core/gedcom/app-lines.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { projectTree, type ProjectedTree } from '../../core/gedcom/project.ts'
import { reportOn } from '../../core/gedcom/report.ts'
import { lifespan } from '../../core/lifespan.ts'
import { displayName } from '../../core/names.ts'
import { PHOTO_FOLDER } from '../../core/photos.ts'
import { matchIndividuals, matchRecords, type MatchableRecord } from '../../core/reimport.ts'
import type { ImportAnswers, ImportPreview, ImportQuestion, ImportReport, ImportStep } from '../../core/trees.ts'
import { backupDatabase, type AppDatabase } from '../db/database.ts'
import { dataPaths, MEDIA_FOLDER, SOURCE_FILE } from '../files.ts'
import { extractFiles } from '../gedcom/archive.ts'
import { readGedcomFile } from '../gedcom/read-file.ts'
import { PhotoError, storePhoto } from '../photo-files.ts'
import { countEdited } from '../trees/history.ts'
import { readKeptActRecords } from '../trees/kept-acts.ts'
import { readAlbums, readPhotoXrefs } from '../trees/photos.ts'
import { openTree, type TreeScope } from '../trees/access.ts'
import { readCounts, readCurrentImport, readMatchable, readMarkedIds, readPerson, readRootId } from '../trees/queries.ts'
import { replaceTreeContent, type StoredMedia } from '../trees/writer.ts'

export interface ImportRequest {
  dataDir: string
  treeId: number
  userId: string
  /** Dossier provisoire qui contient le fichier reçu. Il devient le dossier de l'import. */
  folder: string
  fileName: string
  fileHash: string
  fileSize: number
  /** Vrai une fois le remplacement confirmé. Un premier import n'en a pas besoin. */
  isConfirmed: boolean
  answers: ImportAnswers
}

export type ImportOutcome = { state: 'confirm'; preview: ImportPreview } | { state: 'done' }
export type OnProgress = (step: ImportStep, done?: number, total?: number) => void

interface Comparison {
  keptIds: Map<string, number>
  rootId: number | null
  /** Vrai s'il reste une question sans réponse. */
  isPending: boolean
  preview: Pick<ImportPreview, 'before' | 'counts' | 'questions'>
}

function compareWithCurrent(
  db: AppDatabase,
  scope: TreeScope,
  next: ProjectedTree,
  answers: ImportAnswers,
): Comparison {
  const current = readMatchable(db, scope)
  const rootId = readRootId(db, scope)
  const marked = new Set(readMarkedIds(db, scope).map(String))
  const pictured = new Set(readAlbums(db, scope).map(({ personId }) => String(personId)))
  const anchored = new Set([...(rootId === null ? [] : [String(rootId)]), ...marked, ...pictured])
  const { matches, doubts, lost } = matchIndividuals(current.tree, next, anchored)
  const byKey = new Map(next.individuals.map((individual) => [individual.key, individual]))
  const xrefs = new Map(current.tree.individuals.map(({ key, xref }) => [key, xref]))

  const questions: ImportQuestion[] = []
  let isPending = false
  for (const { key, candidates } of [...doubts, ...lost.filter((one) => anchored.has(one)).map((key) => ({ key, candidates: [] }))]) {
    const answer = answers[key]
    if (answer && candidates.includes(answer)) matches.set(key, answer)
    // Une réponse qui ne correspond plus au fichier vaut une absence de réponse.
    else if (answer !== null && candidates.length > 0) isPending = true
    questions.push({
      person: readPerson(db, scope, Number(key))!,
      isRoot: key === String(rootId),
      isMarked: marked.has(key),
      hasPhotos: pictured.has(key),
      candidates: candidates.map((candidate) => {
        const { names, events, xref } = byKey.get(candidate)!
        const dateOf = (tag: string) => events.find((event) => event.tag === tag && event.dateRaw)?.dateRaw
        return {
          key: candidate,
          name: displayName(names[0]),
          life: lifespan(dateOf('BIRT'), dateOf('DEAT')),
          sameXref: xref !== undefined && xref === xrefs.get(key),
        }
      }),
    })
  }

  const oldOf = new Map([...matches].map(([from, to]) => [to, from]))
  const membersOf = Map.groupBy(next.links, (link) => link.family)
  const others = next.records
    .filter(({ kind }) => kind !== 'INDI')
    .map(({ key, kind, xref }): MatchableRecord => {
      const members = membersOf.get(key) ?? []
      const withRole = (role: string) => members.filter((one) => one.role === role).map((one) => one.individual)
      return {
        key,
        kind,
        ...(xref && { xref }),
        ...(kind === 'FAM' && { partners: withRole('partner'), children: withRole('child') }),
      }
    })
  const keptIds = new Map(
    [...oldOf, ...matchRecords(current.records, others, oldOf)].map(([key, old]) => [key, Number(old)]),
  )
  const rootKey = matches.get(String(rootId))
  return {
    keptIds,
    rootId: rootKey === undefined ? null : rootId,
    isPending,
    preview: {
      before: readCounts(db, scope),
      counts: {
        kept: matches.size,
        added: next.individuals.length - matches.size,
        removed: current.tree.individuals.length - matches.size,
      },
      questions,
    },
  }
}

/** Extrait les fichiers cités. Leur nom sur le disque est un numéro : celui de l'archive n'est pas sûr. */
async function extractMedia(source: string, folder: string, tree: ProjectedTree, onProgress: OnProgress) {
  const mediaFolder = join(folder, MEDIA_FOLDER)
  // Un essai précédent, avant confirmation, a pu être interrompu.
  await rm(mediaFolder, { recursive: true, force: true })
  await mkdir(mediaFolder, { recursive: true })
  const entries = new Set(tree.media.flatMap(({ archivePath }) => (archivePath === undefined ? [] : [archivePath])))
  const storedNames = new Map(
    [...entries].map((entry, index) => {
      const extension = /\.[a-z0-9]{1,5}$/i.exec(entry)?.[0].toLowerCase() ?? ''
      return [entry, `${index + 1}${extension}`]
    }),
  )
  onProgress('media', 0, entries.size)
  const targets = new Map([...storedNames].map(([entry, name]) => [entry, join(mediaFolder, name)]))
  const sizes = await extractFiles(source, targets, (done) => onProgress('media', done, entries.size))
  return new Map([...sizes].map(([entry, size]): [string, StoredMedia] => [entry, { storedName: storedNames.get(entry)!, size }]))
}

/** Range les portraits d'un fichier exporté par l'application avec les photos de l'arbre. Renvoie les fiches servies. */
async function storePortraits(source: string, folder: string, dataDir: string, treeId: number, portraits: readonly FoundPortrait[]): Promise<Set<GedcomStructure>> {
  const people = new Set<GedcomStructure>()
  if (portraits.length === 0) return people
  const waiting = join(folder, 'portraits')
  await rm(waiting, { recursive: true, force: true })
  await mkdir(waiting)
  const targets = new Map(portraits.map(({ entry }, rank) => [entry, join(waiting, String(rank))]))
  const found = await extractFiles(source, targets)
  for (const { person, line, entry } of portraits) {
    try {
      if (!found.has(entry)) throw new PhotoError('Fichier absent.')
      line.payload = `${PHOTO_FOLDER}/${await storePhoto(dataDir, treeId, await readFile(targets.get(entry)!))}`
      people.add(person)
    } catch (error) {
      if (!(error instanceof PhotoError)) throw error
      // Image refusée : la personne garde ses initiales, et la photo d'origine reste sur sa fiche.
      person.children = person.children.filter((child) => child !== line)
    }
  }
  await rm(waiting, { recursive: true, force: true })
  return people
}

/**
 * Lit un fichier et remplace le contenu d'un arbre. S'arrête avant toute écriture
 * s'il faut une confirmation. En cas d'erreur, l'arbre reste comme il était.
 */
export async function runImport(db: AppDatabase, request: ImportRequest, onProgress: OnProgress = () => {}): Promise<ImportOutcome> {
  const { dataDir, folder, fileName, fileHash, fileSize } = request
  const scope = openTree(db, request.userId, request.treeId)
  if (!scope) throw new Error('Arbre introuvable')
  const paths = dataPaths(dataDir)
  const staged = join(paths.staging, folder)
  const source = join(staged, SOURCE_FILE)

  onProgress('reading')
  const { format, dataset, archiveFiles } = await readGedcomFile(source)
  const appLines = takeAppLines(dataset, archiveFiles)
  const portraitFiles = new Set(appLines.portraits.map(({ entry }) => entry))
  const report = reportOn(dataset, archiveFiles?.filter((name) => !portraitFiles.has(name.normalize('NFC'))), APP_TAGS)
  const tree = projectTree(dataset)

  const current = readCurrentImport(db, scope)
  let comparison: Comparison | undefined
  if (current) {
    onProgress('comparing')
    comparison = compareWithCurrent(db, scope, tree, request.answers)
    if (!request.isConfirmed || comparison.isPending) {
      // Les photos et les actes ajoutés dans l'application s'ajoutent à ceux du fichier.
      const media = report.media.records + readPhotoXrefs(db, scope).size
      const after = { individuals: report.individuals, families: report.families, sources: report.sources + readKeptActRecords(db, scope).length, media }
      return { state: 'confirm', preview: { ...comparison.preview, after, isSameFile: current.fileHash === fileHash, edited: countEdited(db, scope, current.id) } }
    }
  }

  const media = format === 'GDZ' ? await extractMedia(source, staged, tree, onProgress) : new Map<string, StoredMedia>()

  const portraits = await storePortraits(source, staged, dataDir, scope.treeId, appLines.portraits)

  onProgress('saving')
  if (current) backupDatabase(db, dataDir, 'reimport')
  const importReport: ImportReport = {
    ...report,
    format,
    fileName,
    fileSize,
    importedAt: Date.now(),
    reimport: comparison?.preview.counts ?? null,
  }
  const target = paths.import(scope.treeId, folder)
  await mkdir(paths.tree(scope.treeId), { recursive: true })
  // Les fichiers d'abord : la base ne cite jamais un fichier absent. Un dossier orphelin est retiré ensuite.
  await rename(staged, target)
  replaceTreeContent(
    db,
    scope,
    {
      tree,
      unreadable: dataset.unreadable,
      keptIds: comparison?.keptIds ?? new Map(),
      rootId: comparison?.rootId ?? null,
      media,
      state: {
        // Un réimport garde la racine et les lieux de l'arbre en place.
        root: current || appLines.root === undefined ? undefined : `${appLines.root}#0`,
        places: current ? [] : appLines.places,
        ignored: new Map([...appLines.ignored].map(([xref, fields]) => [`${xref}#0`, fields])),
        portraits: new Set(tree.records.flatMap(({ key, structure }) => (portraits.has(structure) ? [key] : []))),
      },
      import: { folder, fileName, fileHash, report: importReport },
    },
    (done, total) => onProgress('saving', done, total),
  )
  return { state: 'done' }
}
