import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')

describe('version de Node', () => {
  it('est la même pour le Mac, GitHub Actions et Docker', () => {
    const major = read('.nvmrc').trim()
    const pkg = JSON.parse(read('package.json')) as { engines: { node: string } }
    expect(pkg.engines.node).toBe(`^${major}.0.0`)
    expect(process.versions.node.split('.')[0]).toBe(major)

    const images = [...read('Dockerfile').matchAll(/^FROM (node:\S+)/gm)].map((match) => match[1])
    expect(images.length).toBeGreaterThan(0)
    expect(new Set(images)).toEqual(new Set([`node:${major}-slim`]))

    const workflow = read('.github/workflows/ci.yml')
    expect(workflow).toContain('node-version-file: .nvmrc')
    expect(workflow).not.toContain('node-version:')
  })
})

describe('dépendances', () => {
  it('sont toutes en version stable', () => {
    const lock = JSON.parse(read('package-lock.json')) as {
      packages: Record<string, { version?: string }>
    }
    const unstable = Object.entries(lock.packages)
      .filter(([, { version }]) => /-(alpha|beta|rc|next|canary|dev|pre)/i.test(version ?? ''))
      .map(([name]) => name)
    expect(unstable).toEqual([])
  })
})

describe('données privées', () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })

  it('sont ignorées par Git et aucune n’est suivie', () => {
    expect(git('check-ignore', 'data/private/arbre.ged').trim()).toBe('data/private/arbre.ged')
    expect(git('ls-files', 'data').trim()).toBe('')
  })

  it('n’entrent pas dans l’image Docker', () => {
    expect(read('.dockerignore').split('\n')).toEqual(expect.arrayContaining(['data', '.env*']))
  })
})
