import { copyFile, mkdir, rename, rm } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { APP_TAGS, takeAppLines } from '../../core/gedcom/app-lines.ts'
import { projectTree, type ProjectedTree } from '../../core/gedcom/project.ts'
import { reportOn } from '../../core/gedcom/report.ts'
import { lifespan } from '../../core/dates/lifespan.ts'
import { mergeTree, type MergedTree, type MergedTreeRecord } from '../../core/merge/merge-tree.ts'
import { displayName } from '../../core/text/names.ts'
import { MERGE_KINDS, type ImportAnswers, type ImportChoices, type ImportPreview, type ImportQuestion, type ImportReport, type ImportStep, type MergeItem } from '../../core/tree/trees.ts'
import { backupDatabase, type AppDatabase } from '../db/database.ts'
import { dataPaths, MEDIA_FOLDER, SOURCE_FILE } from '../files.ts'
import { extractFiles } from '../gedcom/archive.ts'
import { readGedcomFile } from '../gedcom/read-file.ts'
import { listPhotos } from '../photo-files.ts'
import { openTree, type TreeScope } from '../trees/access.ts'
import { readCurrentTree, type CurrentTree } from '../trees/merge-source.ts'
import { readPhotoNames, readPortraitNames } from '../trees/photos.ts'
import { readCounts, readCurrentImport, readPerson } from '../trees/queries.ts'
import { carriedKey, replaceTreeContent, restoreTree, type StoredMedia } from '../trees/writer/content.ts'
import { adoptImages, storePortraits } from './app-images.ts'

export interface ImportRequest {
  dataDir: string
  treeId: number
  userId: string
  /** Dossier provisoire qui contient le fichier reçu. Il devient le dossier de l'import. */
  folder: string
  fileName: string
  fileHash: string
  fileSize: number
  /** Vrai une fois les changements confirmés. Un premier import n'en a pas besoin. */
  isConfirmed: boolean
  answers: ImportAnswers
  choices: ImportChoices
  /** Vrai pour revenir à l'état d'avant le dernier import : aucun fichier n'est lu. */
  isReturn: boolean
}

export type ImportOutcome = { state: 'confirm'; preview: ImportPreview; items: MergeItem[] } | { state: 'done' }
export type OnProgress = (step: ImportStep, done?: number, total?: number) => void

function describeQuestions(db: AppDatabase, scope: TreeScope, { source }: CurrentTree, { questions, edited }: MergedTree, next: ProjectedTree, answers: ImportAnswers): ImportQuestion[] {
  const byKey = new Map(next.individuals.map((individual) => [individual.key, individual]))
  const placed = new Map(source.records.map((one) => [one.id, one]))
  return questions.map(({ personId, candidates }) => {
    const { mine } = placed.get(personId)!
    const answer = answers[personId]
    return {
      person: readPerson(db, scope, personId)!,
      isRoot: personId === source.rootId,
      isMarked: source.marked.has(personId),
      isSought: source.sought.has(personId),
      hasPhotos: source.pictured.has(personId),
      isEdited: edited.has(personId),
      candidates: candidates.map((candidate) => {
        const { names, events, xref } = byKey.get(candidate)!
        const dateOf = (tag: string) => events.find((event) => event.tag === tag && event.dateRaw)?.dateRaw
        return { key: candidate, name: displayName(names[0]), life: lifespan(dateOf('BIRT'), dateOf('DEAT')), sameXref: xref !== undefined && xref === mine!.xref }
      }),
      ...((answer === null || (answer !== undefined && candidates.includes(answer))) && { answer }),
    }
  })
}

const countOf = (records: readonly MergedTreeRecord[]): ImportPreview['after'] => {
  const of = (kind: string) => records.filter(({ structure }) => structure.tag === kind).length
  return { individuals: of('INDI'), families: of('FAM'), sources: of('SOUR'), media: of('OBJE') }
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

/** Reprend les images en place que le nouveau fichier ne joint pas : celles d'une fiche gardée, ou d'un GEDCOM envoyé sans ses images. */
async function carryImages(from: string, folder: string, { images }: CurrentTree, records: readonly MergedTreeRecord[], tree: ProjectedTree, extracted: ReadonlyMap<string, StoredMedia>) {
  const known = new Map(images.map((image) => [carriedKey(String(image.recordId), image.path), image]))
  const rankOf = new Map(tree.records.map(({ key }, rank) => [key, rank]))
  const target = join(folder, MEDIA_FOLDER)
  await mkdir(target, { recursive: true })
  const carried = new Map<string, StoredMedia>()
  const copied = new Map<string, StoredMedia>()
  for (const { record, path, archivePath } of tree.media) {
    const { id, base } = records[rankOf.get(record)!]!
    const image = known.get(carriedKey(String(id), path))
    // Une fiche que le fichier n'a pas garde son image, même s'il en joint une autre sous le même nom.
    if (!image || (base !== null && archivePath !== undefined && extracted.has(archivePath))) continue
    let copy = copied.get(image.storedName)
    if (!copy) {
      copy = { storedName: `${extracted.size + copied.size + 1}${extname(image.storedName)}`, size: image.size }
      try {
        await copyFile(join(from, MEDIA_FOLDER, image.storedName), join(target, copy.storedName))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        continue
      }
      copied.set(image.storedName, copy)
    }
    carried.set(carriedKey(record, path), copy)
  }
  return carried
}

/**
 * Lit un fichier et l'enregistre dans un arbre. Un arbre déjà rempli est comparé au fichier : l'import s'arrête avant toute
 * écriture et attend la confirmation. En cas d'erreur, l'arbre reste comme il était.
 */
export async function runImport(db: AppDatabase, request: ImportRequest, onProgress: OnProgress = () => {}): Promise<ImportOutcome> {
  const { dataDir, folder, fileName, fileHash, fileSize, answers, choices } = request
  const scope = openTree(db, request.userId, request.treeId)
  if (!scope) throw new Error('Arbre introuvable')
  if (request.isReturn) return returnToPrevious(db, dataDir, scope, onProgress)
  const paths = dataPaths(dataDir)
  const staged = join(paths.staging, folder)
  const source = join(staged, SOURCE_FILE)

  onProgress('reading')
  const { format, dataset, archiveFiles } = await readGedcomFile(source)
  const appLines = takeAppLines(dataset, archiveFiles)
  const portraitFiles = new Set(appLines.portraits.map(({ entry }) => entry))
  const report = reportOn(dataset, archiveFiles?.filter((name) => !portraitFiles.has(name.normalize('NFC'))), APP_TAGS)

  const inPlace = readCurrentImport(db, scope)
  const photoNames = readPhotoNames(db, scope)
  const images = { source, staged, dataDir, treeId: scope.treeId, archiveFiles }
  const portraits = await adoptImages(images, dataset, appLines.portraits, { photoNames, portraits: readPortraitNames(db, scope) })

  let current: CurrentTree | undefined
  let merged: MergedTree | undefined
  if (inPlace) {
    onProgress('comparing')
    current = readCurrentTree(db, scope, inPlace.id, photoNames, dataset.records)
    const file = projectTree(dataset)
    merged = mergeTree({ ...current.source, file }, answers, choices)
    if (!request.isConfirmed || merged.isPending) {
      const { items, counts, edited } = merged
      return {
        state: 'confirm',
        items,
        preview: {
          before: readCounts(db, scope), after: countOf(merged.records), counts, edited: edited.size,
          questions: describeQuestions(db, scope, current, merged, file, answers),
          isSameFile: inPlace.fileHash === fileHash,
          points: Object.fromEntries(MERGE_KINDS.map((kind) => [kind, items.filter((item) => item.kind === kind).length])) as ImportPreview['points'],
        },
      }
    }
  }
  await storePortraits(images, portraits)
  // Les nouveaux portraits ont pris leur nom définitif.
  if (current && portraits.length > 0) merged = mergeTree({ ...current.source, file: projectTree(dataset) }, answers, choices)
  const records: readonly MergedTreeRecord[] = merged?.records ?? projectTree(dataset).records.map(({ structure }) => ({ id: null, structure }))
  const tree = projectTree({ records: records.map(({ structure }) => structure) })

  const media = format === 'GDZ' ? await extractMedia(source, staged, tree, onProgress) : new Map<string, StoredMedia>()
  const carried = inPlace && current ? await carryImages(paths.import(scope.treeId, inPlace.folder), staged, current, records, tree, media) : new Map<string, StoredMedia>()

  onProgress('saving')
  if (inPlace) backupDatabase(db, dataDir, 'reimport')
  const importReport: ImportReport = { ...report, format, fileName, fileSize, importedAt: Date.now(), reimport: merged?.counts ?? null }
  const target = paths.import(scope.treeId, folder)
  await mkdir(paths.tree(scope.treeId), { recursive: true })
  // Les fichiers d'abord : la base ne cite jamais un fichier absent. Un dossier orphelin est retiré ensuite.
  await rename(staged, target)
  const isManual = (id: number | null) => id !== null && (current?.sources.get(id)?.origin ?? 'import') !== 'import'
  replaceTreeContent(
    db,
    scope,
    {
      tree,
      unreadable: dataset.unreadable,
      // Une fiche du fichier prend la date de cet import. Ce qui a été saisi ici garde son auteur.
      rows: records.map(({ id, base }) => ({ id, ...(id !== null && (base === null || isManual(id)) && { source: current?.sources.get(id) }) })),
      bases: [
        // Sans ligne, une fiche saisie ici passerait pour absente du fichier.
        ...records.flatMap(({ id, base, structure }, rank) => (base !== undefined ? [{ rank, id, structure: base }] : isManual(id) ? [{ rank, id, structure }] : [])),
        ...(merged?.leftOut ?? []),
      ],
      rootId: current && records.some(({ id }) => id !== null && id === current.source.rootId) ? current.source.rootId : null,
      media,
      carried,
      photos: await listPhotos(dataDir, scope.treeId),
      state: {
        // Un réimport garde la racine et les lieux de l'arbre en place.
        root: current || appLines.root === undefined ? undefined : `${appLines.root}#0`,
        places: current ? [] : appLines.places,
        ignored: new Map([...appLines.ignored].map(([xref, fields]) => [`${xref}#0`, fields])),
      },
      import: { folder, fileName, fileHash, report: importReport },
    },
    (done, total) => onProgress('saving', done, total),
  )
  return { state: 'done' }
}

async function returnToPrevious(db: AppDatabase, dataDir: string, scope: TreeScope, onProgress: OnProgress): Promise<ImportOutcome> {
  onProgress('saving')
  backupDatabase(db, dataDir, 'retour')
  if (!restoreTree(db, scope, await listPhotos(dataDir, scope.treeId), (done, total) => onProgress('saving', done, total))) throw new Error('Aucun état à reprendre')
  return { state: 'done' }
}
