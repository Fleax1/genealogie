import { describe, expect, it } from 'vitest'
import { readHeader, wrapJpeg } from './pictures.ts'

const segment = (marker: number, ...content: number[]) => [0xff, marker, (content.length + 2) >> 8, (content.length + 2) & 255, ...content]
const exif = (orientation: number, isLittle: boolean) => {
  const two = (value: number) => (isLittle ? [value, 0] : [0, value])
  const four = (value: number) => (isLittle ? [value, 0, 0, 0] : [0, 0, 0, value])
  return segment(0xe1, 0x45, 0x78, 0x69, 0x66, 0, 0, ...(isLittle ? [0x49, 0x49] : [0x4d, 0x4d]), ...two(42), ...four(8), ...two(1), ...(isLittle ? [0x12, 0x01] : [0x01, 0x12]), ...two(3), ...four(1), ...two(orientation), 0, 0)
}
const FRAME = segment(0xc2, 8, 1, 44, 2, 88, 3)
const SCAN = [...segment(0xda, 1, 2, 3), ...Array<number>(20).fill(1)]
const jpeg = (...parts: number[][]) => Uint8Array.from([0xff, 0xd8, ...parts.flat()])
const padded = (...bytes: number[]) => Uint8Array.from([...bytes, ...Array<number>(40).fill(0)])

describe('en-tête des images', () => {
  it('lit la taille et le sens d’un JPEG', () => {
    expect(readHeader(jpeg(FRAME, SCAN))).toEqual({ type: 'jpeg', width: 600, height: 300, orientation: 1 })
    for (const isLittle of [true, false]) expect(readHeader(jpeg(exif(6, isLittle), FRAME, SCAN))).toEqual({ type: 'jpeg', width: 600, height: 300, orientation: 6 })
    expect(readHeader(jpeg(exif(9, true), FRAME, SCAN))?.orientation).toBe(1)
  })

  it('lit la taille des autres formats', () => {
    expect(readHeader(padded(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 88, 0, 0, 1, 44))).toMatchObject({ type: 'png', width: 600, height: 300 })
    expect(readHeader(padded(0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 88, 2, 44, 1))).toMatchObject({ type: 'gif', width: 600, height: 300 })
    const webp = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38]
    expect(readHeader(padded(...webp, 0x58, 10, 0, 0, 0, 0, 0, 0, 0, 87, 2, 0, 43, 1, 0))).toMatchObject({ type: 'webp', width: 600, height: 300 })
    expect(readHeader(padded(...webp, 0x20, 9, 0, 0, 0, 0, 0, 0, 0x9d, 1, 0x2a, 88, 2, 44, 1))).toMatchObject({ type: 'webp', width: 600, height: 300 })
    const bits = 599 | (299 << 14)
    expect(readHeader(padded(...webp, 0x4c, 9, 0, 0, 0, 0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255))).toMatchObject({ type: 'webp', width: 600, height: 300 })
  })

  it('refuse un fichier abîmé, coupé ou d’un autre format', () => {
    for (const content of [new Uint8Array(), padded(1, 2, 3), padded(0xff, 0xd8, 0xff, 0xe0), jpeg(SCAN, SCAN), jpeg(FRAME, FRAME, FRAME), jpeg(exif(6, true), [0xff, 0xc0, 0xff])]) expect(readHeader(content)).toBeUndefined()
  })

  it('remet debout une photo prise de côté', () => {
    const svg = wrapJpeg(Uint8Array.from([1, 2, 3]), { type: 'jpeg', width: 600, height: 300, orientation: 6 }).toString()
    expect(svg).toContain('viewBox="0 0 300 600"')
    expect(svg).toContain('matrix(0 1 -1 0 300 0)')
    expect(svg).toContain('base64,AQID"')
    expect(wrapJpeg(Uint8Array.from([1]), { type: 'jpeg', width: 600, height: 300, orientation: 1 }).toString()).not.toContain('matrix')
  })
})
