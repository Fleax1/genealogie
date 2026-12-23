import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { ApiError } from '../api.ts'
import { treeCache } from './tree-cache.ts'

/** Un serveur dont chaque réponse part quand le test le décide. */
function fakeServer() {
  const asked: { treeId: number; answer: (value: string) => Promise<void>; fail: (cause: unknown) => Promise<void> }[] = []
  const settle = () => new Promise<void>((done) => void setTimeout(done))
  const request = (treeId: number) => new Promise<string>((resolve, reject) => {
    asked.push({ treeId, answer: (value) => (resolve(value), settle()), fail: (cause) => (reject(cause as Error), settle()) })
  })
  return { asked, request }
}
function open(cache: ReturnType<typeof treeCache<string>>, { id = 1, version = 'a', isWanted = true }: { id?: number; version?: string | undefined; isWanted?: boolean } = {}) {
  const state = { id: ref(id), version: ref<string | undefined>(version), isWanted: ref(isWanted) }
  const used = effectScope(true).run(() => cache.use(() => state.id.value, () => state.version.value, () => state.isWanted.value))!
  return { ...state, ...used }
}

describe('données d’un arbre lues à part', () => {
  it('ne demande qu’une fois la même version, pour tous les écrans', async () => {
    const { asked, request } = fakeServer()
    const cache = treeCache(request)
    const [one, two] = [open(cache), open(cache)]
    expect(asked).toHaveLength(1)
    await asked[0]!.answer('lu')
    expect([one.value.value, two.value.value, open(cache).value.value]).toEqual(['lu', 'lu', 'lu'])
    expect(asked).toHaveLength(1)
  })

  it('garde l’ancienne valeur pendant la relecture, et chaque arbre a la sienne', async () => {
    const { asked, request } = fakeServer()
    const { value, version, id } = open(treeCache(request))
    await asked[0]!.answer('ancien')
    version.value = 'b'
    await nextTick()
    expect(value.value).toBe('ancien')
    await asked[1]!.answer('nouveau')
    expect(value.value).toBe('nouveau')
    id.value = 2
    await nextTick()
    expect(value.value).toBeUndefined()
    expect(asked[2]!.treeId).toBe(2)
  })

  it('ignore une réponse dépassée par une version plus récente', async () => {
    const { asked, request } = fakeServer()
    const { value, version } = open(treeCache(request))
    version.value = 'b'
    await nextTick()
    await asked[1]!.answer('nouveau')
    await asked[0]!.answer('ancien')
    expect(value.value).toBe('nouveau')
  })

  it('ignore une réponse partie avant une écriture', async () => {
    const { asked, request } = fakeServer()
    const cache = treeCache(request)
    const { value } = open(cache)
    cache.keep(1, 'a', 'écrit')
    await asked[0]!.answer('ancien')
    expect(value.value).toBe('écrit')
  })

  it('dit pourquoi une lecture a échoué, puis réessaie sur demande', async () => {
    const { asked, request } = fakeServer()
    const { value, error, retry } = open(treeCache(request))
    await asked[0]!.fail(new ApiError('Le serveur ne répond pas.'))
    expect(error.value).toBe('Le serveur ne répond pas.')
    void retry()
    expect(error.value).toBeUndefined()
    await asked[1]!.answer('lu')
    expect([value.value, error.value]).toEqual(['lu', undefined])
  })

  it('ne demande rien tant que ce n’est pas utile', async () => {
    const { asked, request } = fakeServer()
    const { isWanted } = open(treeCache(request), { isWanted: false })
    expect(asked).toHaveLength(0)
    isWanted.value = true
    await nextTick()
    expect(asked).toHaveLength(1)
  })
})
