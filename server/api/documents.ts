import { readBranch } from '../../core/tree/branch.ts'
import { isExportFormat } from '../../core/gedcom/export.ts'
import { isWholeTree, type PrintSubject, readPrintRequest } from '../../core/print/print.ts'
import { isOwner } from '../../core/sharing/sharing.ts'
import { whenFree } from '../db/database.ts'
import { readReport } from '../trees/queries.ts'
import { recordDownload } from '../trees/writer/shares.ts'
import { encodeFileName, readJson, sendFile } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Export et documents à imprimer. */
export function addDocumentRoutes(api: Api, { db, exports, printer, refuseDuringImport }: ApiTools): void {
  // Export. Le propriétaire reçoit tout, un invité seulement ce que l'application lui montre : core/gedcom/guest-copy.ts.
  api.get('/trees/:treeId/export', (c) => c.json(exports.get(c.get('scope'))))
  api.post('/trees/:treeId/export', refuseDuringImport, async (c) => {
    const { format, branch } = await readJson(c)
    const [scope, people] = [c.get('scope'), readBranch(branch)]
    if (!isExportFormat(format) || !people) return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    if (!readReport(db, scope)) return c.json({ error: 'Cet arbre est encore vide.' }, 409)
    return c.json(await exports.start(scope, format, people), 202)
  })
  api.get('/trees/:treeId/export/:exportId', async (c) => {
    const [scope, exportId] = [c.get('scope'), c.req.param('exportId')]
    const file = exports.file(scope, exportId)
    if (!file) return c.json({ error: 'Ce fichier n’est plus disponible. Prépare-le de nouveau.' }, 404)
    const { format, isBranch } = file
    if (!isOwner(scope)) await whenFree(() => recordDownload(db, scope, { exportId, format, isBranch }))
    return sendFile(c, file.path, `"${exportId}"`, file.fileName, true)
  })

  // Document à imprimer. Il part des mêmes lectures que l'écran, donc avec le même masquage : server/pdf/run-print.ts.
  const subjectId = (subject: PrintSubject) =>
    subject.kind === 'family' ? subject.familyId : isWholeTree(subject) ? 'arbre' : subject.kind === 'link' ? `${subject.personId}-${subject.otherId}` : subject.personId
  api.post('/trees/:treeId/print', async (c) => {
    const [scope, request] = [c.get('scope'), readPrintRequest(await readJson(c))]
    if (!request) return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    const { pdf, pages, points, fileName, leftOut } = await printer.print(scope, request, c.req.raw.signal)
    if (!isOwner(scope)) {
      // Chaque réglage refait le document : une même fiche ne compte qu'une fois par jour.
      const { subject } = request
      const day = new Date().toISOString().slice(0, 10)
      const exportId = ['pdf', scope.treeId, scope.userId, subject.kind, subjectId(subject), day].join('.')
      await whenFree(() => recordDownload(db, scope, { exportId, format: 'pdf', isBranch: true }))
    }
    c.header('Content-Type', 'application/pdf')
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeFileName(fileName)}`)
    c.header('X-Pages', String(pages))
    c.header('X-Text-Points', `${points.body} ${points.small}`)
    c.header('X-Images-Left-Out', String(leftOut))
    return c.body(pdf as Uint8Array<ArrayBuffer>)
  })
}
