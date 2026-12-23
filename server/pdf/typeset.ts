import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NodeCompiler, type NodeTypstDocument } from '@myriaddreamin/typst-ts-node-compiler'
import { TEXT_SIZES, type Paper, type PrintedDocument, type TextSize, type Theme } from '../../core/print/print.ts'
import { readHeader, wrapJpeg } from './pictures.ts'

export interface Typesetting {
  document: PrintedDocument
  paper: Paper
  theme: Theme
  textSize: TextSize
  /** Nom de l'arbre et jour d'impression, en bas de page. */
  tree: string
  day: string
  images: ReadonlyMap<string, Uint8Array>
}

/** Les arbres dessinés arrivent déjà mis en page : leur modèle ne fait que poser chaque élément. */
const templateOf = ({ kind }: PrintedDocument) => join(import.meta.dirname, kind === 'drawing' ? 'drawing.typ' : kind === 'book' ? 'book.typ' : kind === 'statistics' || kind === 'missing' ? 'report.typ' : 'document.typ')
/** Modules que les modèles partagent. */
const MODULES = ['theme.typ', 'marks.typ']
const FONTS = join(import.meta.dirname, 'fonts')
/** Dossier vide aux yeux de Typst : il ne lit que ce qui lui est donné, aucun fichier du serveur. */
const WORKSPACE = join(import.meta.dirname, 'espace')

/** Points d'image que Typst peut décoder pour un document. Il les garde tous en mémoire, à 3 ou 4 octets chacun. Les JPEG n'y comptent pas. */
const MAX_DECODED = 60_000_000

/** Met en page avec Typst. À appeler dans un processus à part : voir printer.ts. Les images illisibles ou trop grandes sont laissées de côté. */
export function typeset({ document, paper, theme, textSize, tree, day, images }: Typesetting): { pdf: Buffer; pages: number; unreadable: number } {
  const compiler = NodeCompiler.create({ workspace: WORKSPACE, fontArgs: [{ fontPaths: [FONTS] }] })
  const compile = (mainFileContent: string): NodeTypstDocument | undefined => {
    const outcome = compiler.compile({ mainFileContent })
    return outcome.hasError() ? undefined : (outcome.result ?? undefined)
  }
  const usable: Record<string, string> = {}
  let decoded = 0
  for (const [key, content] of images) {
    const header = readHeader(content)
    if (!header) continue
    if (header.type === 'jpeg') {
      compiler.mapShadow(join(WORKSPACE, key), wrapJpeg(content, header))
      usable[key] = key
      continue
    }
    const points = header.width * header.height
    if (decoded + points > MAX_DECODED) continue
    decoded += points
    compiler.mapShadow(join(WORKSPACE, key), Buffer.from(content))
    // Une seule image abîmée ferait échouer tout le document.
    if (compile(`#image(read(${JSON.stringify(key)}, encoding: none), width: 1cm)`)) usable[key] = key
  }
  compiler.mapShadow(join(WORKSPACE, 'data.json'), Buffer.from(JSON.stringify({ document, images: usable, sizes: TEXT_SIZES[textSize], paper, theme, tree, day })))
  for (const name of MODULES) compiler.mapShadow(join(WORKSPACE, name), readFileSync(join(import.meta.dirname, name)))
  const outcome = compiler.compile({ mainFileContent: readFileSync(templateOf(document), 'utf8') })
  if (outcome.hasError() || !outcome.result) {
    const [first] = compiler.fetchDiagnostics(outcome.takeError()!) as { message?: string }[]
    throw new Error(`Typst : ${first?.message ?? 'erreur inconnue'}`)
  }
  return { pdf: compiler.pdf(outcome.result), pages: outcome.result.numOfPages, unreadable: images.size - Object.keys(usable).length }
}
