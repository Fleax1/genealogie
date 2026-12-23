import type { Crop } from '../../../core/edit/photos.ts'

/** Plus grand côté d'une photo gardée : assez pour l'agrandir à l'écran, sans remplir le serveur. */
const PHOTO_SIDE = 2000
/** Un acte doit rester lisible une fois agrandi. */
const ACT_SIDE = 3000
const PORTRAIT_SIDE = 320

/** Image que le navigateur ne sait pas lire. Le message s'adresse à l'utilisateur. */
export class UnreadableImage extends Error {}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new UnreadableImage('Cette photo n’a pas pu être préparée.'))), 'image/jpeg', quality))

function drawOn(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const context = canvas.getContext('2d')!
  // Une image transparente deviendrait noire.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.imageSmoothingQuality = 'high'
  draw(context)
  return canvas
}

/** Réduit une photo et l'enregistre en JPEG. Le lieu et l'appareil, écrits dans le fichier d'origine, n'y sont plus. */
export const shrinkPhoto = (file: File) => shrink(file, PHOTO_SIDE, 0.85)
export const shrinkAct = (file: File) => shrink(file, ACT_SIDE, 0.82)

async function shrink(file: File, side: number, quality: number): Promise<Blob> {
  // L'image est remise à l'endroit d'après ce que l'appareil a noté.
  const image = await createImageBitmap(file).catch(() => {
    throw new UnreadableImage(`« ${file.name} » ne s’ouvre pas dans ce navigateur. Essaie en JPEG ou en PNG.`)
  })
  const ratio = Math.min(1, side / Math.max(image.width, image.height))
  const [width, height] = [Math.max(1, Math.round(image.width * ratio)), Math.max(1, Math.round(image.height * ratio))]
  try {
    return await toJpeg(drawOn(width, height, (context) => context.drawImage(image, 0, 0, width, height)), quality)
  } finally {
    image.close()
  }
}

export const cutPortrait = (image: HTMLImageElement, { left, top, size }: Crop): Promise<Blob> =>
  toJpeg(drawOn(PORTRAIT_SIDE, PORTRAIT_SIDE, (context) => context.drawImage(image, left, top, size, size, 0, 0, PORTRAIT_SIDE, PORTRAIT_SIDE)), 0.88)
