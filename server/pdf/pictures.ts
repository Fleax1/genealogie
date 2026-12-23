/** Ce que l'en-tête d'une image dit d'elle, sans la décoder. */
export interface PictureHeader {
  type: 'jpeg' | 'png' | 'gif' | 'webp'
  /** Taille telle qu'elle est enregistrée, avant redressement. */
  width: number
  height: number
  /** Sens noté par l'appareil photo (Exif), de 1 à 8. */
  orientation: number
}

/** Sens de la prise de vue, dans le bloc Exif d'un JPEG. */
function orientationIn(exif: DataView): number {
  if (exif.byteLength < 14 || exif.getUint32(0) !== 0x45786966) return 1
  const start = 6
  const isLittle = exif.getUint16(start) === 0x4949
  const list = start + exif.getUint32(start + 4, isLittle)
  if (list + 2 > exif.byteLength) return 1
  for (let entry = list + 2, left = exif.getUint16(list, isLittle); left > 0 && entry + 12 <= exif.byteLength; entry += 12, left--) {
    if (exif.getUint16(entry, isLittle) !== 0x0112) continue
    const value = exif.getUint16(entry + 8, isLittle)
    return value >= 1 && value <= 8 ? value : 1
  }
  return 1
}

/** Repères d'un JPEG qui portent sa taille : tous les SOF, sans DHT, JPG ni DAC. */
const isFrame = (marker: number) => marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

function readJpeg(view: DataView): PictureHeader | undefined {
  let size: { width: number; height: number } | undefined
  let orientation = 1
  for (let at = 2; at + 4 <= view.byteLength; ) {
    if (view.getUint8(at) !== 0xff) return undefined
    const marker = view.getUint8(at + 1)
    if (marker === 0xff) {
      at++
      continue
    }
    const length = view.getUint16(at + 2)
    if (length < 2 || at + 2 + length > view.byteLength) return undefined
    // Les points de l'image commencent ici : sans taille lue avant, elle est inutilisable.
    if (marker === 0xda) return size && { type: 'jpeg', ...size, orientation }
    if (isFrame(marker) && length >= 7) size = { height: view.getUint16(at + 5), width: view.getUint16(at + 7) }
    if (marker === 0xe1 && orientation === 1) orientation = orientationIn(new DataView(view.buffer, view.byteOffset + at + 4, length - 2))
    at += 2 + length
  }
  return undefined
}

function readWebp(view: DataView): PictureHeader | undefined {
  const known = { type: 'webp', orientation: 1 } as const
  switch (view.getUint32(12)) {
    case 0x56503858: { // VP8X
      const uint24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16)
      return { ...known, width: uint24(24) + 1, height: uint24(27) + 1 }
    }
    case 0x5650384c: { // VP8L
      const bits = view.getUint32(21, true)
      return { ...known, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    }
    case 0x56503820: // VP8
      return { ...known, width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
  }
  return undefined
}

/** Lit l'en-tête d'une image. Rien pour un format que le PDF ne sait pas montrer, ou pour un fichier abîmé dès son début. */
export function readHeader(content: Uint8Array): PictureHeader | undefined {
  if (content.byteLength < 30) return undefined
  const view = new DataView(content.buffer, content.byteOffset, content.byteLength)
  const header =
    view.getUint16(0) === 0xffd8 ? readJpeg(view)
    : view.getUint32(0) === 0x89504e47 ? { type: 'png' as const, width: view.getUint32(16), height: view.getUint32(20), orientation: 1 }
    : view.getUint32(0) === 0x47494638 ? { type: 'gif' as const, width: view.getUint16(6, true), height: view.getUint16(8, true), orientation: 1 }
    : view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250 ? readWebp(view)
    : undefined
  return header && header.width > 0 && header.height > 0 ? header : undefined
}

/** Ce qui remet l'image debout, pour chaque sens de prise de vue. */
const TURNS: Record<number, (width: number, height: number) => string> = {
  2: (width) => `-1 0 0 1 ${width} 0`,
  3: (width, height) => `-1 0 0 -1 ${width} ${height}`,
  4: (_, height) => `1 0 0 -1 0 ${height}`,
  5: () => '0 1 1 0 0 0',
  6: (_, height) => `0 1 -1 0 ${height} 0`,
  7: (width, height) => `0 -1 -1 0 ${height} ${width}`,
  8: (width) => `0 -1 1 0 0 ${width}`,
}

/**
 * Glisse un JPEG dans un dessin SVG. Typst décode en entier, et garde en mémoire, une image qu'il pose lui-même :
 * 20 Mo pour une page de registre. Dans un SVG, il recopie le fichier tel quel dans le PDF, sans perte.
 */
export function wrapJpeg(content: Uint8Array, { width, height, orientation }: PictureHeader): Buffer {
  const isTurned = orientation > 4
  const [across, down] = isTurned ? [height, width] : [width, height]
  const turn = TURNS[orientation]?.(width, height)
  const base64 = Buffer.from(content.buffer, content.byteOffset, content.byteLength).toString('base64')
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${across}" height="${down}" viewBox="0 0 ${across} ${down}"><image width="${width}" height="${height}"${turn ? ` transform="matrix(${turn})"` : ''} href="data:image/jpeg;base64,${base64}"/></svg>`)
}
