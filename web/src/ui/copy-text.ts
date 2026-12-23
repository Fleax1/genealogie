import type { CopyCounts } from '../../../core/merge/copy-people.ts'
import { plural } from '../data/trees.ts'

/** Ce qu'apporte une copie, en une ligne. */
export const copyText = ({ people, families, sources, media }: CopyCounts) => [
  plural(people, 'personne'),
  ...(families > 0 ? [plural(families, 'famille')] : []),
  ...(sources > 0 ? [plural(sources, 'source')] : []),
  ...(media > 0 ? [plural(media, 'image')] : []),
].join(', ')
