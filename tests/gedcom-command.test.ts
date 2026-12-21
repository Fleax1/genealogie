import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { gedcom } from './support/gedcom.ts'
import { buildZip } from './support/zip.ts'

const root = join(import.meta.dirname, '..')
let folder: string
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'genealogie-commande-'))
})
afterAll(() => rm(folder, { recursive: true }))

async function run(name: string, content: string | Uint8Array) {
  const path = join(folder, name)
  await writeFile(path, content)
  const { stdout, stderr, status } = spawnSync(process.execPath, ['scripts/gedcom-report.ts', path], {
    cwd: root,
    encoding: 'utf8',
  })
  return { stdout, stderr, status, output: stdout + stderr }
}

// Un mot secret à chaque endroit où une donnée personnelle peut se glisser.
const SECRETS = [
  '0 @SECRET1@ INDI', '1 NAME Secret /Secret/', '2 NICK Secret', '1 BIRT', '2 DATE 12 MAR 1987', '2 PLAC Secret', '2 ADDR Secret',
  '1 DEAT', '2 DATE vers Secret 1987', '1 OCCU Secret', '1 NOTE Secret', 'Secret 1987', '1987 SECRET Secret', '1 SECRET Secret', '1 _EXT Secret',
  '1 FAMC @SECRET9@', '1 OBJE @O1@', '0 @O1@ OBJE', '1 FILE Secret.jpg', '2 TITL Secret', '0 @S1@ SOUR', '1 TITL Secret', '0 @U1@ SUBM', '1 NAME Secret',
]

describe('npm run gedcom', () => {
  it.each(['7.0', '5.5.1'])('n’affiche aucune donnée personnelle, en %s', async (version) => {
    for (const [name, content] of [
      ['Secret.ged', gedcom(version, ...SECRETS)],
      ['Secret.gdz', buildZip([{ name: 'gedcom.ged', content: gedcom(version, ...SECRETS) }, { name: 'Secret-2.jpg' }])],
    ] as const) {
      const { output, status } = await run(name, content)
      expect(output).toMatch(/Individus +1\n/)
      expect(output).toContain('INDI._EXT [extension] : 1')
      expect(output).toContain('INDI.(tag masqué, voir la ligne) : 1')
      expect(output).toContain('mot mot 9999 : 1')
      expect(output).not.toMatch(/secret|1987|mars?\b/i)
      expect(status).toBe(0)
    }
  })

  it('refuse un ANSEL en expliquant quoi faire', async () => {
    const { stderr, status } = await run('a.ged', '0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR ANSEL\n0 TRLR\n')
    expect(stderr).toMatch(/Refusé\. .*ANSEL.*UTF-8/s)
    expect(status).toBe(1)
  })

  it('ne cite pas les noms de fichiers d’une archive piégée', async () => {
    const { stderr, status } = await run('b.gdz', buildZip([{ name: '../Secret.jpg' }]))
    expect(stderr).toMatch(/en dehors/)
    expect(stderr).not.toMatch(/secret/i)
    expect(status).toBe(1)
  })
})
