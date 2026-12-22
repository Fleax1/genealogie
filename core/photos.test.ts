import { describe, expect, it } from 'vitest'
import { describeChange } from './changes.ts'
import { structure } from './edit.ts'
import type { GedcomStructure } from './gedcom/model.ts'
import {
  addPhotoLink, clampCrop, firstCrop, isPhotoName, newPhotoRecord, photoFiles, readAlbum, readCrop, readPhotoEdit, readPortrait,
  removePhotoLink, restoreAlbum, setCaption, setPortrait, withoutPhotos, zoomCrop,
} from './photos.ts'

const NAME = `${'1'.repeat(24)}.jpg`
const SMALL = `${'2'.repeat(24)}.jpg`
const link = (pointer: string): GedcomStructure => ({ ...structure('OBJE'), pointer })
const jean: GedcomStructure = { ...structure('INDI', undefined, [structure('NAME', 'Jean /Témoin/'), link('@O1@'), structure('NOTE', 'Meunier')]), xref: '@I1@' }
const crop = { left: 10, top: 20, size: 300 }
const tags = ({ children }: GedcomStructure) => children.map(({ tag, pointer }) => pointer ?? tag)

describe('photos d’une fiche', () => {
  it('s’écrivent comme le demande la norme, à la suite des images du fichier', () => {
    const record = newPhotoRecord('@NO1@', NAME)
    expect(record).toMatchObject({ tag: 'OBJE', xref: '@NO1@', children: [{ tag: 'FILE', payload: `photos/${NAME}`, children: [{ tag: 'FORM', payload: 'image/jpeg' }] }] })
    expect(photoFiles(record)).toEqual([{ path: `photos/${NAME}`, name: NAME }])
    const next = addPhotoLink(jean, '@NO1@', 'Au moulin')
    expect(tags(next)).toEqual(['NAME', '@O1@', '@NO1@', 'NOTE'])
    expect(next.children[2]!.children).toMatchObject([{ tag: 'TITL', payload: 'Au moulin' }])
    expect(addPhotoLink(jean, '@NO1@', '').children[2]!.children).toEqual([])
  })

  it('ne prennent jamais un fichier importé pour une photo ajoutée', () => {
    for (const path of ['photos/1.jpg', `../${NAME}`, `photos/../${NAME}`, NAME, `photos/${NAME}/..`]) expect(photoFiles(structure('OBJE', undefined, [structure('FILE', path)]))).toEqual([])
    expect(isPhotoName(NAME)).toBe(true)
    expect(isPhotoName('12.jpg')).toBe(false)
    expect(readPortrait(structure('INDI', undefined, [structure('_PORTRAIT', '../../secret.jpg')]))).toBeUndefined()
  })

  it('changent de légende sans toucher au reste', () => {
    const one = addPhotoLink(jean, '@NO1@', 'Au moulin')
    expect(setCaption(one, '@NO1@', 'Au moulin')).toBe(one)
    expect(setCaption(one, '@NO1@', '').children[2]!.children).toEqual([])
    expect(setCaption(one, '@NO1@', 'À la foire').children[2]).toMatchObject({ pointer: '@NO1@', children: [{ tag: 'TITL', payload: 'À la foire' }] })
    expect(() => setCaption(one, '@NO9@', 'x')).toThrow(/plus sur cette fiche/)
  })

  it('emportent le portrait qui en vient, et seulement celui-là', () => {
    const two = addPhotoLink(addPhotoLink(jean, '@NO1@', ''), '@NO2@', '')
    const portrait = setPortrait(two, { name: SMALL, source: '@NO1@', crop })
    expect(readPortrait(portrait)).toEqual({ name: SMALL, source: '@NO1@', crop })
    expect(readPortrait(removePhotoLink(portrait, '@NO2@'))).toBeDefined()
    expect(removePhotoLink(portrait, '@NO1@')).toEqual(addPhotoLink(jean, '@NO2@', ''))
    expect(setPortrait(portrait, null)).toEqual(two)
  })

  it('un seul portrait à la fois, pris sur la fiche', () => {
    const one = setPortrait(setPortrait(jean, { name: NAME, source: '@O1@', crop }), { name: SMALL, source: '@O1@', crop })
    expect(one.children.filter(({ tag }) => tag === '_PORTRAIT')).toHaveLength(1)
    expect(readPortrait(one)?.name).toBe(SMALL)
    expect(() => setPortrait(jean, { name: SMALL, source: '@O2@', crop })).toThrow(/plus sur cette fiche/)
  })

  it('se lisent dans l’historique', () => {
    const one = addPhotoLink(jean, '@NO1@', '')
    expect(describeChange(jean, one)).toEqual([{ label: 'Photo', after: 'sans légende' }])
    expect(describeChange(one, setCaption(one, '@NO1@', 'Au moulin'))).toEqual([{ label: 'Photo', before: 'sans légende', after: '« Au moulin »' }])
    const first = setPortrait(one, { name: NAME, source: '@NO1@', crop })
    expect(describeChange(one, first)).toEqual([{ label: 'Portrait', after: 'image choisie' }])
    expect(describeChange(first, setPortrait(one, { name: SMALL, source: '@NO1@', crop }))).toEqual([{ label: 'Portrait', before: 'ancienne image', after: 'nouvelle image' }])
  })
})

describe('réimport', () => {
  const isPhoto = (xref: string) => xref === '@NO1@'
  const mine = setPortrait(addPhotoLink(jean, '@NO1@', 'Au moulin'), { name: SMALL, source: '@NO1@', crop })
  const fresh: GedcomStructure = { ...structure('INDI', undefined, [structure('NAME', 'Jehan /Témoin/')]), xref: '@I7@' }

  it('remet les photos, leurs légendes et le portrait sur la nouvelle fiche', () => {
    expect(readAlbum(jean, isPhoto)).toBeUndefined()
    const next = restoreAlbum(fresh, readAlbum(mine, isPhoto)!, (xref) => (xref === '@NO1@' ? '@NO1X2@' : undefined))
    expect(tags(next)).toEqual(['NAME', '@NO1X2@', '_PORTRAIT'])
    expect(next.children[1]!.children).toMatchObject([{ payload: 'Au moulin' }])
    expect(readPortrait(next)).toEqual({ name: SMALL, source: '@NO1X2@', crop })
  })

  it('garde un portrait dont l’image a disparu du fichier', () => {
    const imported = setPortrait(jean, { name: SMALL, source: '@O1@', crop })
    expect(readPortrait(restoreAlbum(fresh, readAlbum(imported, isPhoto)!, () => undefined))).toEqual({ name: SMALL })
    expect(readPortrait(restoreAlbum(fresh, readAlbum(imported, isPhoto)!, () => '@O5@'))).toEqual({ name: SMALL })
    expect(readPortrait(restoreAlbum({ ...fresh, children: [...fresh.children, link('@O5@')] }, readAlbum(imported, isPhoto)!, () => '@O5@'))).toEqual({ name: SMALL, source: '@O5@', crop })
  })

  it('compare la fiche au fichier sans ses photos', () => {
    expect(withoutPhotos(mine, isPhoto)).toEqual(jean)
  })
})

describe('cadrage', () => {
  it('part du plus grand carré et reste dans l’image', () => {
    expect(firstCrop(400, 1000)).toEqual({ left: 0, top: 180, size: 400 })
    expect(firstCrop(1000, 400)).toEqual({ left: 300, top: 0, size: 400 })
    expect(clampCrop({ left: -50, top: 900, size: 200 }, 400, 1000)).toEqual({ left: 0, top: 800, size: 200 })
    expect(clampCrop({ left: 0, top: 0, size: 5000 }, 400, 1000).size).toBe(400)
    expect(clampCrop({ left: 0, top: 0, size: 1 }, 400, 1000).size).toBe(50)
    expect(firstCrop(1, 1)).toEqual({ left: 0, top: 0, size: 1 })
  })
  it('agrandit autour du centre', () => {
    expect(zoomCrop({ left: 100, top: 100, size: 400 }, 2, 600, 600)).toEqual({ left: 150, top: 150, size: 300 })
    expect(zoomCrop({ left: 0, top: 0, size: 300 }, 1, 600, 800)).toEqual({ left: 0, top: 0, size: 600 })
  })
})

describe('demande du navigateur', () => {
  it('refuse ce qui n’a pas la bonne forme', () => {
    expect(readPhotoEdit({ kind: 'caption', recordId: 3, caption: ' Au\nmoulin ' })).toEqual({ kind: 'caption', recordId: 3, caption: 'Au moulin' })
    expect(readPhotoEdit({ kind: 'remove', recordId: 3, autre: 1 })).toEqual({ kind: 'remove', recordId: 3 })
    expect(readPhotoEdit({ kind: 'no-portrait' })).toEqual({ kind: 'no-portrait' })
    for (const bad of [null, {}, { kind: 'remove' }, { kind: 'caption', recordId: 3 }, { kind: 'autre', recordId: 3 }]) expect(readPhotoEdit(bad)).toBeUndefined()
    expect(readCrop({ left: 1, top: 2, size: 3 })).toEqual({ left: 1, top: 2, size: 3 })
    for (const bad of [undefined, { left: -1, top: 0, size: 3 }, { left: 0, top: 0, size: 0 }, { left: 0.5, top: 0, size: 3 }]) expect(readCrop(bad)).toBeUndefined()
  })
})
