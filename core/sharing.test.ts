import { describe, expect, it } from 'vitest'
import { canEdit, isOwner, isShareRole, readEmail } from './sharing.ts'

describe('droits', () => {
  it('dit ce que chaque droit permet', () => {
    const rows = (['owner', 'editor', 'reader'] as const).map((role) => [canEdit({ role, seesLiving: true, canDownload: true }), isOwner({ role, seesLiving: true, canDownload: true })])
    expect(rows).toEqual([[true, true], [true, false], [false, false]])
  })

  it('ne donne jamais le droit de propriétaire par un partage', () => {
    expect(['reader', 'editor', 'owner', 'admin', '', undefined].map(isShareRole)).toEqual([true, true, false, false, false, false])
  })
})

describe('adresse', () => {
  it('ignore les majuscules et les espaces autour', () => {
    expect(readEmail('  Cousine.Fictive+arbre@Example.COM ')).toBe('cousine.fictive+arbre@example.com')
  })

  it.each(['', 'cousine', 'cousine@', '@example.com', 'a b@example.com', 'a@example', 'a@b.fr, c@d.fr', 'Léa <lea@example.com>', `${'a'.repeat(250)}@example.com`, 12, null])(
    'refuse %s',
    (value) => expect(readEmail(value)).toBeUndefined(),
  )
})
