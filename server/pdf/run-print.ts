import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { indexTree } from '../../core/tree/compact.ts'
import { prepareAncestors } from '../../core/print/print-ancestors.ts'
import { prepareBook } from '../../core/print/print-book.ts'
import { prepareDrawing } from '../../core/print/print-lineage.ts'
import { prepareLink } from '../../core/print/print-link.ts'
import { prepareMissing } from '../../core/print/print-missing.ts'
import { prepareSheet, type PrintInput } from '../../core/print/print-sheet.ts'
import { prepareStatistics } from '../../core/print/print-statistics.ts'
import { PrintError, printFileName, printTitle, TEXT_SIZES, type PrintedDocument, type PrintImage, type PrintRequest } from '../../core/print/print.ts'
import type { AppDatabase } from '../db/database.ts'
import { dataPaths, MEDIA_FOLDER } from '../files.ts'
import { openTree, viewOf, withoutLiving, type TreeScope } from '../trees/access.ts'
import { readCompactTree, readMediaFile, readPersonDetails, readPortraitFile } from '../trees/person-queries.ts'
import { readTree } from '../trees/queries.ts'
import { Shields, today } from '../trees/shields.ts'
import { placesOf } from './gazetteer.ts'
import { rulerOf } from './metrics.ts'
import { typeset } from './typeset.ts'

export interface PrintJob {
  dataDir: string
  treeId: number
  userId: string
  /** Ce que l'utilisateur voyait au moment de la demande. */
  view: string
  request: PrintRequest
}
export interface PrintResult {
  pdf: Uint8Array
  fileName: string
  pages: number
  /** Tailles du texte sur le papier, en points. */
  points: { body: number; small: number }
  /** Images qui n'ont pas pu entrer dans le document. */
  leftOut: number
}

/** Images d'un document. Au-delà, elles sont laissées de côté et le nombre est annoncé : la mémoire du serveur est comptée. */
const MAX_IMAGE = 15 * 1024 ** 2
const MAX_IMAGES = 60 * 1024 ** 2

function readImages(db: AppDatabase, scope: TreeScope, dataDir: string, shields: Shields, wanted: readonly PrintImage[]) {
  const paths = dataPaths(dataDir)
  const pathOf = (image: PrintImage): string | undefined => {
    if (image.kind === 'portrait') {
      const name = readPortraitFile(db, scope, image.personId, shields)
      return name && join(paths.photos(scope.treeId), name)
    }
    const file = readMediaFile(db, scope, image.recordId, image.position, shields)
    return file && join(file.folder === null ? paths.photos(scope.treeId) : join(paths.import(scope.treeId, file.folder), MEDIA_FOLDER), file.storedName)
  }
  const images = new Map<string, Uint8Array>()
  let total = 0
  for (const image of wanted) {
    const path = pathOf(image)
    const size = path === undefined ? undefined : statSync(path, { throwIfNoEntry: false })?.size
    if (path === undefined || size === undefined || size > MAX_IMAGE || total + size > MAX_IMAGES) continue
    total += size
    images.set(image.key, readFileSync(path))
  }
  return images
}

/** Prépare un document avec ce que cet utilisateur voit à l'écran : les mêmes lectures, donc le même masquage. Ne change rien à l'arbre. */
export function runPrint(db: AppDatabase, { dataDir, treeId, userId, view, request }: PrintJob, now = new Date()): PrintResult {
  const opened = openTree(db, userId, treeId)
  if (!opened?.canDownload || viewOf(opened) !== view) throw new PrintError('Ton accès à cet arbre a changé. Recommence.')
  const { subject, paper, theme, textSize, contents } = request
  const scope = subject.kind === 'book' && subject.hidesLiving ? withoutLiving(opened) : opened
  // Le jour en France, pas celui du serveur.
  const day = now.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' })
  // Une seule lecture de la base : un changement fait au même moment est dans le document en entier, ou pas du tout.
  const { name, title, document, images } = db.$client.transaction(() => {
    const shields = new Shields()
    const compact = readCompactTree(db, scope, shields)
    if (!compact) throw new PrintError('Cet arbre est encore vide.')
    const { name, root } = readTree(db, scope, shields)
    const input: PrintInput = { tree: indexTree(compact), rootId: root?.id ?? null, contents }
    const setup = { paper, theme, textSize, ruler: rulerOf(theme), tree: name, day }
    const whole = { today: today(now), name }
    const prepare = (): PrintedDocument => {
      switch (subject.kind) {
        case 'ancestors': return prepareAncestors(input, subject)
        case 'book': return prepareBook(input, subject, (id) => readPersonDetails(db, scope, id, shields), setup)
        case 'link': return prepareLink(input, subject, setup)
        case 'missing': return prepareMissing(input, subject, whole)
        case 'statistics': return prepareStatistics(input, subject, { ...whole, placeOf: subject.themes.includes('places') ? placesOf(input.tree) : undefined })
        case 'person':
        case 'family': return prepareSheet(input, subject, (id) => readPersonDetails(db, scope, id, shields))
        default: return prepareDrawing(input, subject, setup)
      }
    }
    const document = prepare()
    return { name, title: printTitle(input.tree, subject, name)!, document, images: readImages(db, scope, dataDir, shields, document.images) }
  })()
  const { pdf, pages, unreadable } = typeset({ document, paper, theme, textSize, tree: name, day, images })
  return {
    pdf, pages, points: document.kind === 'drawing' ? document.drawing.points : TEXT_SIZES[textSize],
    fileName: printFileName(subject.kind, title), leftOut: document.images.length - images.size + unreadable,
  }
}
