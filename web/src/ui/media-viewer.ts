import type { InjectionKey } from 'vue'
import type { Media } from '../../../core/tree/person-details.ts'

/** Lien entre les vignettes et l'affichage en grand. Fourni par la fiche, qui connaît toutes ses images. */
export interface Gallery {
  open: (media: Media) => void
  /** Images présentes que le navigateur ne sait pas lire. */
  broken: Set<string>
}
export const GALLERY: InjectionKey<Gallery> = Symbol('images de la fiche')

/** Désigne une image dans son arbre. */
export const mediaKey = ({ recordId, position }: Media) => `${recordId}.${position}`
