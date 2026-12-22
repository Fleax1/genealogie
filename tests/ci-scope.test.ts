import { execFileSync } from 'node:child_process'
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chooseScope as choose, distanceFrom, isSafe, type Change, type Commit, type Distance } from '../scripts/ci-scope.ts'

const root = join(import.meta.dirname, '..')
const commit = (over: Partial<Commit> = {}): Commit => ({ id: 'abcdef1234', isMerge: false, isTouchUp: true, ...over })
const modified = (path: string): Change => ({ status: 'M', path })
const distance = (over: Partial<Distance> = {}): Distance =>
  ({ base: '1234567890', isPublished: false, commits: [commit()], changes: [modified('web/src/main.css')], ...over })

const chooseScope = (distances: Distance[], isMain = false) => choose(distances, isMain)

describe('choix des contrôles', () => {
  it('une retouche annoncée, sur des fichiers sans risque, se contente des contrôles rapides', () => {
    expect(chooseScope([distance()]).level).toBe('rapide')
  })
  it('une version déjà au vert n’est pas testée une seconde fois en entier', () => {
    expect(chooseScope([distance({ commits: [], changes: [] })]).level).toBe('deja-vert')
    expect(chooseScope([distance({ commits: [], changes: [], isPublished: true })], true).level).toBe('deja-vert')
  })
  it('des documents seuls ne lancent rien, même sans annonce ou avec un nouveau fichier', () => {
    const changes = [modified('README.md'), { status: 'A', path: 'docs/nouveau.md' }]
    expect(chooseScope([distance({ commits: [commit({ isTouchUp: false })], changes })]).level).toBe('documents')
  })
  it('un document accompagné d’autre chose suit la règle habituelle', () => {
    const changes = [modified('README.md'), modified('server/api.ts')]
    expect(chooseScope([distance({ changes })]).level).toBe('complet')
  })
  it('sur main, des documents ne font pas oublier une nouveauté pas encore publiée', () => {
    const documents = distance({ base: 'nouveaute', changes: [modified('README.md')] })
    const published = distance({ base: 'publiee', isPublished: true, commits: [commit(), commit({ isTouchUp: false })], changes: [modified('server/api.ts'), modified('README.md')] })
    expect(chooseScope([documents, published], true).level).not.toBe('documents')
    expect(chooseScope([{ ...documents, isPublished: true }], true).level).toBe('documents')
    const green = distance({ commits: [], changes: [] })
    expect(chooseScope([green, documents, published], true).level).toBe('deja-vert')
  })
  it('la série complète est la règle quand rien n’est annoncé', () => {
    expect(chooseScope([distance({ commits: [commit(), commit({ isTouchUp: false })] })]).level).toBe('complet')
  })
  it('sans version au vert, c’est la série complète', () => {
    expect(chooseScope([]).level).toBe('complet')
  })
  it.each(['A', 'D', 'T'])('un fichier au statut %s demande la série complète', (status) => {
    expect(chooseScope([distance({ changes: [{ status, path: 'web/src/main.css' }] })]).level).toBe('complet')
  })
  it('un seul fichier à risque suffit pour demander la série complète', () => {
    const changes = [modified('web/src/main.css'), modified('server/db/schema.ts')]
    expect(chooseScope([distance({ changes })])).toMatchObject({ level: 'complet', reason: expect.stringContaining('server/db/schema.ts') })
  })
  it('une fusion compte par ses commits et ses fichiers', () => {
    const merge = commit({ isMerge: true, isTouchUp: false })
    expect(chooseScope([distance({ commits: [merge, commit()] })]).level).toBe('rapide')
    expect(chooseScope([distance({ commits: [merge, commit({ isTouchUp: false })] })]).level).toBe('complet')
  })
  it('une seule version au vert convenable suffit', () => {
    const feature = distance({ commits: [commit({ isTouchUp: false })] })
    expect(chooseScope([feature, distance({ commits: [commit(), commit()] })]).level).toBe('rapide')
  })
  it('un test à l’écran modifié est lancé avec la retouche', () => {
    expect(chooseScope([distance({ changes: [modified('e2e/person.spec.ts'), modified('README.md')] })]).specs).toEqual(['e2e/person.spec.ts'])
  })
})

describe('fichiers sans risque', () => {
  it.each(['web/src/main.css', 'web/src/pages/FamilyPage.vue', 'core/family-view.ts', 'core/family-view.test.ts', 'docs/avancement.md', 'CLAUDE.md'])(
    '%s peut être retouché', (path) => expect(isSafe(path)).toBe(true))
  it.each([
    'server/api.ts', 'server/db/schema.ts', 'server/backup/create.ts', 'server/backup/backup.test.ts',
    'core/privacy.ts', 'core/shield.ts', 'core/sharing.ts', 'core/reimport.ts', 'core/missing.ts', 'core/gedcom/parse.ts',
    'web/src/session.ts', 'web/src/pages/SharePage.vue', 'web/src/pages/ImportPage.vue',
    'package.json', 'package-lock.json', 'Dockerfile', '.github/workflows/ci.yml', 'scripts/ci-scope.ts', 'tests/ci-scope.test.ts',
    'e2e/support.ts', 'playwright.config.ts', 'un-nouveau-dossier/fichier.ts',
  ])('%s demande la série complète', (path) => expect(isSafe(path)).toBe(false))

  it('aucun ne sert au serveur, donc ni à l’import, ni aux accès, ni aux sauvegardes', () => {
    const reached = new Set<string>()
    const follow = (file: string) => {
      if (reached.has(file)) return
      reached.add(file)
      const code = readFileSync(join(root, file), 'utf8')
      for (const [, target = ''] of code.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) {
        const path = join(dirname(file), target).replaceAll('\\', '/')
        if (path.endsWith('.ts') && existsSync(join(root, path))) follow(path)
      }
    }
    globSync('server/**/*.ts', { cwd: root }).filter((file) => !file.endsWith('.test.ts')).forEach((file) => follow(file.replaceAll('\\', '/')))
    expect(reached).toContain('core/privacy.ts')
    expect([...reached].filter(isSafe)).toEqual([])
  })
})

describe('lecture de l’historique', () => {
  let repo: string
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' }).trim()
  const save = (path: string, content: string, ...message: string[]) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), content)
    git('add', '.')
    git('commit', '-q', ...message.flatMap((part) => ['-m', part]))
    return git('rev-parse', 'HEAD')
  }
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'genealogie-ci-'))
    git('init', '-q', '-b', 'main')
  })
  afterEach(() => rmSync(repo, { recursive: true, force: true, maxRetries: 5 }))

  it('reconnaît l’annonce en fin de message, à côté des autres mentions', () => {
    const base = save('web/src/main.css', 'a', 'Départ')
    save('web/src/main.css', 'b', 'Couleur', 'Retouche: oui\nCo-Authored-By: Test <test@example.com>')
    expect(distanceFrom(base, repo)).toMatchObject({ commits: [{ isTouchUp: true, isMerge: false }], changes: [modified('web/src/main.css')] })
  })
  it('n’est pas trompé par une phrase qui en parle', () => {
    const base = save('a.md', 'a', 'Départ')
    save('a.md', 'b', 'Retouche: oui, mais dans le titre', 'Et du texte ensuite.')
    expect(distanceFrom(base, repo)?.commits).toMatchObject([{ isTouchUp: false }])
  })
  it('voit un renommage comme un ajout et une suppression', () => {
    const base = save('web/src/un.ts', 'contenu', 'Départ')
    git('mv', 'web/src/un.ts', 'web/src/deux.ts')
    git('commit', '-q', '-m', 'Renomme')
    expect(distanceFrom(base, repo)?.changes.map((change) => change.status).toSorted()).toEqual(['A', 'D'])
  })
  it('écarte une version inconnue ou d’une autre branche', () => {
    const base = save('a.md', 'a', 'Départ')
    git('checkout', '-q', '-b', 'autre')
    const other = save('b.md', 'b', 'Ailleurs')
    git('checkout', '-q', 'main')
    expect(distanceFrom(other, repo)).toBeUndefined()
    expect(distanceFrom('0'.repeat(40), repo)).toBeUndefined()
    expect(distanceFrom(base, repo)).toEqual({ base, isPublished: false, commits: [], changes: [] })
  })
})
