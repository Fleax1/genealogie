import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import type { Context } from 'hono'
import { displayedType } from '../files.ts'

export const readId = (text: string): number | undefined => (/^\d{1,15}$/.test(text) ? Number(text) : undefined)

/** Nom d'origine, sans son dossier, pour l'en-tête Content-Disposition. */
export const encodeFileName = (path: string) =>
  encodeURIComponent((path.split(/[\\/]/).at(-1) ?? 'fichier').toWellFormed()).replace(/['()*]/g, (one) => `%${one.charCodeAt(0).toString(16)}`)

export async function readJson(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => undefined)
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
}

export const readForm = async (c: Context) => {
  const form = await c.req.parseBody().catch(() => ({}) as Record<string, string | File>)
  const { photo } = form
  return { form, photo: photo instanceof File ? new Uint8Array(await photo.arrayBuffer()) : undefined }
}

/** Envoie un fichier. Le navigateur le garde, mais redemande à chaque fois : les droits sont donc toujours vérifiés. */
export const sendFile = async (c: Context, path: string, tag: string, title: string, isDownload = false) => {
  const size = (await stat(path).catch(() => undefined))?.size
  if (size === undefined) return c.json({ error: 'Ce fichier n’est pas dans l’arbre.' }, 404)
  c.header('Cache-Control', 'private, no-cache')
  c.header('ETag', tag)
  c.header('X-Content-Type-Options', 'nosniff')
  if (c.req.header('if-none-match') === tag) return c.body(null, 304)
  const type = isDownload ? undefined : displayedType(path)
  c.header('Content-Type', type ?? 'application/octet-stream')
  c.header('Content-Length', String(size))
  c.header('Content-Disposition', `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeFileName(title)}`)
  return c.body(Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>)
}
