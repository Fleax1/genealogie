import { crc32, deflateRawSync } from 'node:zlib'

export interface ZipFileInput {
  name: string
  content?: string | Uint8Array
  /** Valeurs mensongères, pour fabriquer des archives piégées. */
  announcedSize?: number
  announcedCrc?: number
  unixMode?: number
  encrypted?: boolean
}

/** Fabrique un ZIP en mémoire. Il accepte tout, y compris des archives invalides. */
export function buildZip(files: readonly ZipFileInput[]): Buffer {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const content = Buffer.from(file.content ?? '')
    const compressed = deflateRawSync(content)
    // Champs communs aux deux en-têtes : version, drapeaux, méthode, date, CRC, tailles, nom.
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0)
    common.writeUInt16LE(0x800 | (file.encrypted ? 1 : 0), 2)
    common.writeUInt16LE(8, 4)
    common.writeUInt16LE(0x21, 8)
    common.writeUInt32LE(file.announcedCrc ?? crc32(content), 10)
    common.writeUInt32LE(compressed.length, 14)
    common.writeUInt32LE(file.announcedSize ?? content.length, 18)
    common.writeUInt16LE(name.length, 22)

    const local = Buffer.concat([Buffer.from('504b0304', 'hex'), common, name, compressed])
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(((file.unixMode ?? 0o100644) << 16) >>> 0, 6)
    tail.writeUInt32LE(offset, 10)
    directory.push(Buffer.from('504b01021403', 'hex'), common, tail, name)
    parts.push(local)
    offset += local.length
  }
  const central = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.write('504b0506', 'hex')
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, central, end])
}
