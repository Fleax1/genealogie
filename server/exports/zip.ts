import { closeSync, openSync, readSync, writeSync } from 'node:fs'
import { crc32, deflateRawSync } from 'node:zlib'
import { GEDCOM_ENTRY } from '../../core/gedcom/export.ts'
import { GedcomError } from '../../core/gedcom/model.ts'
import { ARCHIVE_LIMITS } from '../gedcom/archive.ts'

/** Au-delà, le format ZIP d'origine ne suffit plus, et l'application ne relirait pas son propre fichier. */
const LIMITS = { entries: ARCHIVE_LIMITS.entries, size: 4 * 1024 ** 3 - 1024 ** 2 }
const CHUNK = 1024 * 1024
const [STORED, DEFLATED] = [0, 8]

export interface ZipSource {
  entry: string
  /** Fichier à copier. */
  path: string
}

/** Champs communs aux deux en-têtes d'un fichier : version, noms en UTF-8, méthode, date, contrôle, tailles, longueur du nom. */
function fields(name: Buffer, method: number, date: Date, checksum: number, packed: number, size: number): Buffer {
  const common = Buffer.alloc(26)
  common.writeUInt16LE(20, 0)
  common.writeUInt16LE(0x800, 2)
  common.writeUInt16LE(method, 4)
  common.writeUInt16LE((date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1), 6)
  common.writeUInt16LE(((date.getUTCFullYear() - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(), 8)
  common.writeUInt32LE(checksum, 10)
  common.writeUInt32LE(packed, 14)
  common.writeUInt32LE(size, 18)
  common.writeUInt16LE(name.length, 22)
  return common
}

/**
 * Écrit un .gdz : le GEDCOM à la racine, puis les images telles quelles, car elles sont déjà compressées. Bloque le fil :
 * à n'appeler que hors du serveur.
 */
export function writeArchive(target: string, gedcom: Uint8Array, files: readonly ZipSource[], date: Date): void {
  if (files.length + 1 > LIMITS.entries) throw new GedcomError(`Cet arbre a plus de ${LIMITS.entries} images : exporte-le branche par branche.`)
  const output = openSync(target, 'wx')
  const directory: Buffer[] = []
  let offset = 0
  const append = (bytes: Uint8Array) => {
    for (let done = 0; done < bytes.length;) done += writeSync(output, bytes, done, bytes.length - done, offset + done)
    offset += bytes.length
    if (offset > LIMITS.size) throw new GedcomError('Cet arbre dépasse 4 Go avec ses images : exporte-le branche par branche.')
  }
  const add = (entry: string, method: number, write: () => { checksum: number; size: number }) => {
    const name = Buffer.from(entry, 'utf8')
    const start = offset
    // L'en-tête vient avant le contenu, mais son contrôle n'est connu qu'après : sa place est gardée.
    append(Buffer.alloc(30 + name.length))
    const { checksum, size } = write()
    const common = fields(name, method, date, checksum, offset - start - 30 - name.length, size)
    const local = Buffer.concat([Buffer.from('504b0304', 'hex'), common, name])
    writeSync(output, local, 0, local.length, start)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE((0o100644 << 16) >>> 0, 6)
    tail.writeUInt32LE(start, 10)
    directory.push(Buffer.from('504b01021403', 'hex'), common, tail, name)
  }
  try {
    add(GEDCOM_ENTRY, DEFLATED, () => {
      append(deflateRawSync(gedcom))
      return { checksum: crc32(gedcom), size: gedcom.length }
    })
    const buffer = Buffer.alloc(CHUNK)
    for (const { entry, path } of files) {
      add(entry, STORED, () => {
        const input = openSync(path, 'r')
        try {
          let [checksum, size] = [0, 0]
          for (let read = readSync(input, buffer, 0, CHUNK, null); read > 0; read = readSync(input, buffer, 0, CHUNK, null)) {
            const chunk = buffer.subarray(0, read)
            checksum = crc32(chunk, checksum)
            size += read
            append(chunk)
          }
          return { checksum, size }
        } finally {
          closeSync(input)
        }
      })
    }
    const start = offset
    for (const part of directory) append(part)
    const end = Buffer.alloc(22)
    end.write('504b0506', 'hex')
    end.writeUInt16LE(files.length + 1, 8)
    end.writeUInt16LE(files.length + 1, 10)
    end.writeUInt32LE(offset - start, 12)
    end.writeUInt32LE(start, 16)
    append(end)
  } finally {
    closeSync(output)
  }
}
