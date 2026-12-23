import { describe, expect, it } from 'vitest'
import { canEdit, canModify, canPropose, isOwner, isShareRole, readEmail } from './sharing.ts'

describe('droits', () => {
  it('dit ce que chaque droit permet', () => {
    const rows = (['owner', 'editor', 'contributor', 'reader'] as const).map((role) => [canEdit, canPropose, isOwner].map((can) => can({ role, seesLiving: true, canDownload: true })))
    expect(rows).toEqual([[true, false, true], [true, false, false], [false, true, false], [false, false, false]])
  })

  it('ne laisse ni modifier ni proposer à qui les personnes vivantes sont masquées', () => {
    const rows = (['editor', 'contributor', 'reader'] as const).map((role) => [canModify, canPropose].map((can) => can({ role, seesLiving: false, canDownload: true })))
    expect(rows).toEqual([[false, false], [false, false], [false, false]])
  })

  it('ne donne jamais le droit de propriétaire par un partage', () => {
    expect(['reader', 'contributor', 'editor', 'owner', 'admin', '', undefined].map(isShareRole)).toEqual([true, true, true, false, false, false, false])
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
