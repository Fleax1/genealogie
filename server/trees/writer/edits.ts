import { type ActEdit, applyActEdit } from '../../../core/edit/act-entry.ts'
import { applyEdit, EditError, type RecordEdit } from '../../../core/edit/edit.ts'
import type { GedcomStructure } from '../../../core/gedcom/model.ts'
import { addPhotoLink, type Crop, newPhotoRecord, type PhotoEdit, removePhotoLink, setCaption, setPortrait } from '../../../core/edit/photos.ts'
import { applyRelativeEdit, type NewPerson, type RelativeEdit } from '../../../core/edit/relatives.ts'
import type { AppDatabase } from '../../db/database.ts'
import type { TreeScope } from '../access.ts'
import { revisionOf } from '../history.ts'
import { findPhoto } from '../photos.ts'
import { readCurrentImport, readVersion } from '../queries.ts'
import { findRecord, findXref, openRecordStore } from '../record-store.ts'
import { type EditOutcome, isEmpty, type RecordChange, saveChange } from './records.ts'

/**
 * Modifie une personne ou une union. « stale » : la fiche a changé depuis sa lecture, rien n'est écrit.
 * Lève une EditError si la saisie n'est pas valide.
 */
export function editRecord(db: AppDatabase, scope: TreeScope, recordId: number, revision: string, edit: RecordEdit): EditOutcome {
  return db.transaction(
    (tx) => {
      const record = findRecord(tx, scope, recordId)
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined || !record || (record.kind !== 'INDI' && record.kind !== 'FAM')) return { state: 'missing' }
      if (revisionOf(record.structure) !== revision) return { state: 'stale' }
      const after = applyEdit(record.structure, edit)
      if (after === record.structure) return { state: 'unchanged' }
      const isKnown = (xref: string) => findXref(tx, scope, xref)?.kind === 'SOUR'
      if (edit.kind === 'citations' && !edit.citations.every(({ at, source }) => at !== null || isKnown(source))) throw new EditError('Cet acte n’est plus dans l’arbre.')
      return { state: 'done', changeId: saveChange(tx, scope, importId, [{ recordId, before: record.structure, after }]) }
    },
    { behavior: 'immediate' },
  )
}

/**
 * Ajoute, relie, détache ou supprime une personne. `version` est celle de l'arbre que l'utilisateur a sous les yeux :
 * « stale » s'il a changé depuis. Lève une EditError si le changement n'est pas possible.
 */
export function editRelatives(db: AppDatabase, scope: TreeScope, version: string, edit: RelativeEdit): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined) return { state: 'missing' }
      if (readVersion(tx, scope) !== version) return { state: 'stale' }
      const { records: list, personId } = applyRelativeEdit(openRecordStore(tx, scope), edit)
      return list.length === 0 ? { state: 'unchanged' } : { state: 'done', changeId: saveChange(tx, scope, importId, list), personId }
    },
    { behavior: 'immediate' },
  )
}

/**
 * Ajoute, complète ou supprime un acte, avec ce qu'il dit des personnes. `images` : fichiers déjà dans le dossier des photos.
 * « stale » si l'arbre a changé depuis `version`. Un simple dépôt d'images ne touche personne : il passe toujours.
 */
export function editActs(db: AppDatabase, scope: TreeScope, version: string, edit: ActEdit, images: readonly string[]): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined) return { state: 'missing' }
      if (edit.kind !== 'deposit' && readVersion(tx, scope) !== version) return { state: 'stale' }
      const { records: list, actId } = applyActEdit(openRecordStore(tx, scope), edit, images)
      return list.length === 0 ? { state: 'unchanged' } : { state: 'done', changeId: saveChange(tx, scope, importId, list), actId }
    },
    { behavior: 'immediate' },
  )
}

/** Ajoute la première personne d'un arbre vide. « stale » s'il ne l'est plus. */
export function addFirstPerson(db: AppDatabase, scope: TreeScope, person: NewPerson): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined) return { state: 'missing' }
      if (!isEmpty(tx, scope)) return { state: 'stale' }
      const { records: list, personId } = applyRelativeEdit(openRecordStore(tx, scope), { kind: 'person', who: { person } })
      return { state: 'done', changeId: saveChange(tx, scope, importId, list), personId }
    },
    { behavior: 'immediate' },
  )
}

/** Ajoute une photo à une personne. Le fichier est déjà dans le dossier des photos, sous ce nom. */
export function addPhoto(db: AppDatabase, scope: TreeScope, personId: number, name: string, caption: string): EditOutcome {
  return db.transaction(
    (tx) => {
      const person = findRecord(tx, scope, personId)
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined || person?.kind !== 'INDI') return { state: 'missing' }
      const { id, xref } = openRecordStore(tx, scope).reserve('OBJE')
      const changeId = saveChange(tx, scope, importId, [
        { recordId: id, before: null, after: newPhotoRecord(xref, name) },
        { recordId: personId, before: person.structure, after: addPhotoLink(person.structure, xref, caption) },
      ])
      return { state: 'done', changeId }
    },
    { behavior: 'immediate' },
  )
}

/** Portrait à enregistrer : son fichier, déjà dans le dossier des photos, et l'image de la fiche dont il est tiré. */
export interface NewPortrait {
  kind: 'portrait'
  recordId: number
  name: string
  crop: Crop
}

/** Change la légende, le portrait ou les photos d'une personne. « stale » : la fiche a changé depuis sa lecture, rien n'est écrit. */
export function editPhotos(db: AppDatabase, scope: TreeScope, personId: number, revision: string, edit: PhotoEdit | NewPortrait): EditOutcome {
  return db.transaction(
    (tx) => {
      const person = findRecord(tx, scope, personId)
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined || person?.kind !== 'INDI') return { state: 'missing' }
      const { structure: before } = person
      if (revisionOf(before) !== revision) return { state: 'stale' }
      const save = (after: GedcomStructure, others: readonly RecordChange[] = []): EditOutcome =>
        (after === before ? { state: 'unchanged' } : { state: 'done', changeId: saveChange(tx, scope, importId, [...others, { recordId: personId, before, after }]) })
      if (edit.kind === 'no-portrait') return save(setPortrait(before, null))

      const image = findRecord(tx, scope, edit.recordId)
      if (image?.kind !== 'OBJE' || image.xref === null) throw new EditError('Cette photo n’est plus dans l’arbre.')
      const { xref } = image
      if (edit.kind === 'portrait') return save(setPortrait(before, { name: edit.name, source: xref, crop: edit.crop }))
      if (findPhoto(tx, scope, xref) !== image.id) throw new EditError('Cette image vient du fichier importé : elle ne se modifie pas ici.')
      if (edit.kind === 'caption') return save(setCaption(before, xref, edit.caption))
      const isShared = openRecordStore(tx, scope).citing(xref).some((id) => id !== personId)
      return save(removePhotoLink(before, xref), isShared ? [] : [{ recordId: image.id, before: image.structure, after: null }])
    },
    { behavior: 'immediate' },
  )
}
