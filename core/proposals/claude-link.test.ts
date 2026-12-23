import { expect, it } from 'vitest'
import { claudeCommand, readClaudeTrees, readLinkName } from './claude-link.ts'

it('masque les personnes vivantes sans réponse claire', () => {
  expect(readClaudeTrees([{ treeId: 1 }, { treeId: 2, seesLiving: true }, { treeId: 3, seesLiving: 'oui' }])).toEqual([
    { treeId: 1, seesLiving: false }, { treeId: 2, seesLiving: true }, { treeId: 3, seesLiving: false },
  ])
})
it.each([[undefined], [[]], ['1'], [[1]], [[{ treeId: '1' }]], [[{ treeId: 1 }, { treeId: 1, seesLiving: true }]]])('refuse la liste d’arbres %j', (value) => {
  expect(readClaudeTrees(value)).toBeUndefined()
})
it('nettoie le nom et refuse un nom vide ou trop long', () => {
  expect(readLinkName('  Mon   ordinateur ')).toBe('Mon ordinateur')
  expect([readLinkName(' '), readLinkName(3), readLinkName('a'.repeat(61))]).toEqual([undefined, undefined, undefined])
})
it('prépare la commande de Claude Code', () => {
  expect(claudeCommand('https://genealogie.example', 'gen_x')).toBe('claude mcp add --transport http --scope user genealogie https://genealogie.example/api/mcp --header "Authorization: Bearer gen_x"')
})
