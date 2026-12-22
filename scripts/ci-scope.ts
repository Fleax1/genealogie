import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { join, matchesGlob } from 'node:path'

/**
 * Choisit les contrôles que GitHub Actions lance pour un envoi : la série complète, sauf preuve
 * qu'il ne s'agit que de documents, d'une version déjà contrôlée ou de petites corrections. La règle est expliquée dans docs/avancement.md.
 *
 * On part d'une version déjà au vert. Tout ce qui la sépare de l'envoi doit être annoncé comme
 * retouche (« Retouche: oui » à la fin du message de commit) et ne modifier que des fichiers sans risque.
 */
export interface Commit {
  id: string
  isMerge: boolean
  /** Le message se termine par « Retouche: oui ». */
  isTouchUp: boolean
}
export interface Change {
  /** Lettre donnée par Git : A ajouté, M modifié, D supprimé, etc. */
  status: string
  path: string
}
/** Ce qui sépare l'envoi d'une version au vert. */
export interface Distance {
  base: string
  /** La version de départ est au vert sur `main`, donc publiée. */
  isPublished: boolean
  commits: Commit[]
  changes: Change[]
}
export interface Scope {
  /**
   * - `documents` : rien à contrôler ni à publier ;
   * - `deja-vert` : ce commit a passé ses contrôles sur sa branche, `main` n'a plus qu'à le publier ;
   * - `rapide` : seulement des retouches ;
   * - `complet` : tout le reste.
   */
  level: 'documents' | 'deja-vert' | 'rapide' | 'complet'
  reason: string
  /** Tests à l'écran modifiés par la retouche, lancés en plus des indispensables. */
  specs: string[]
}

/** Seuls ces fichiers peuvent faire l'objet d'une retouche. Un fichier absent d'ici demande la série complète. */
const SAFE = [
  '*.md',
  'docs/**',
  'web/src/**',
  'e2e/*.spec.ts',
  // Dessin des arbres et mots affichés. Le serveur n'utilise aucun de ces fichiers, un test le vérifie.
  'core/{ascent,descent,family,link,wheel}-view{,.test}.ts',
  'core/{descendants,family-block,kinship,missing-list,relationship,tree-drawing}{,.test}.ts',
]
/** Écrans de l'import et des accès, et ce qui relie la page au serveur. */
const SENSITIVE = [
  'web/src/{App.vue,api.ts,main.ts,router.ts,session.ts,tree-data.ts,trees.ts}',
  'web/src/pages/{Account,Emergency,Import,Privacy,Share,SignIn}Page.vue',
  'web/src/components/{ImportReport,JobProgress}.vue',
]

/** Rien de tout cela n'entre dans l'image. */
const DOCUMENTS = ['*.md', 'docs/**']

const matches = (path: string, patterns: string[]) => patterns.some((pattern) => matchesGlob(path, pattern))
export const isSafe = (path: string) => matches(path, SAFE) && !matches(path, SENSITIVE)

/** Ce qui empêche de se contenter des contrôles rapides depuis cette version, s'il y a lieu. */
function obstacle({ commits, changes }: Distance): string | undefined {
  // Une fusion n'annonce rien : ses commits sont dans la liste, et ses fichiers dans la comparaison.
  const feature = commits.find((commit) => !commit.isMerge && !commit.isTouchUp)
  if (feature) return `${feature.id.slice(0, 7)} n’est pas annoncé comme retouche`
  const other = changes.find((change) => change.status !== 'M')
  if (other) return `${other.path} est ajouté, supprimé ou renommé`
  const risky = changes.find((change) => !isSafe(change.path))
  if (risky) return `${risky.path} demande la série complète`
}

export function chooseScope(distances: Distance[], isMain: boolean): Scope {
  const nearestFirst = distances.toSorted((a, b) => a.commits.length - b.commits.length)
  // Sur main, il faut partir d'une version publiée. Sinon, une nouveauté dont le passage a été
  // interrompu par un envoi de documents ne serait jamais mise en ligne.
  const documents = nearestFirst.find((distance) =>
    distance.changes.length > 0
    && (distance.isPublished || !isMain)
    && distance.changes.every((change) => matches(change.path, DOCUMENTS)))
  if (documents) return { level: 'documents', reason: `seulement des documents depuis ${documents.base.slice(0, 7)}`, specs: [] }

  let reason = 'aucune version au vert avant celle-ci'
  for (const [index, distance] of nearestFirst.entries()) {
    if (distance.commits.length === 0) return { level: 'deja-vert', reason: 'cette version est déjà au vert', specs: [] }
    const found = obstacle(distance)
    if (!found) {
      const specs = distance.changes.map((change) => change.path).filter((path) => path.startsWith('e2e/'))
      return { level: 'rapide', reason: `seulement des retouches depuis ${distance.base.slice(0, 7)}`, specs }
    }
    // La version la plus proche donne la raison la plus parlante.
    if (index === 0) reason = found
  }
  return { level: 'complet', reason, specs: [] }
}

const run = (command: string, args: string[], cwd: string) => execFileSync(command, args, { cwd, encoding: 'utf8' })

/** `undefined` si la version n'est pas un ancêtre de HEAD, ou n'existe plus. */
export function distanceFrom(base: string, cwd: string, isPublished = false): Distance | undefined {
  const git = (...args: string[]) => run('git', args, cwd)
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', base, 'HEAD'], { cwd, stdio: 'ignore' })
  } catch {
    return undefined
  }
  const commits = git('log', '--format=%H%x09%P%x09%(trailers:key=Retouche,valueonly,separator=%x2C)', `${base}..HEAD`)
    .split('\n').filter(Boolean)
    .map((line) => {
      const [id = '', parents = '', touchUp = ''] = line.split('\t')
      return { id, isMerge: parents.includes(' '), isTouchUp: touchUp.trim().toLowerCase() === 'oui' }
    })
  const fields = git('diff', '--no-renames', '--name-status', '-z', base, 'HEAD').split('\0').filter(Boolean)
  const changes = fields.flatMap((status, index) => (index % 2 === 0 ? [{ status, path: fields[index + 1] ?? '' }] : []))
  return { base, isPublished, commits, changes }
}

/** Versions dont tous les contrôles demandés ont réussi, quelle que soit la branche. Vrai si c'est arrivé sur `main`. */
function greenVersions(cwd: string): Map<string, boolean> {
  const path = `repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?status=success&per_page=100`
  const versions = new Map<string, boolean>()
  for (const line of run('gh', ['api', path, '--jq', '.workflow_runs[] | [.head_sha, .head_branch] | @tsv'], cwd).split('\n').filter(Boolean)) {
    const [version = '', branch] = line.split('\t')
    versions.set(version, versions.get(version) === true || branch === 'main')
  }
  return versions
}

function main() {
  const root = join(import.meta.dirname, '..')
  let scope: Scope
  if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    scope = { level: 'complet', reason: 'série complète demandée à la main', specs: [] }
  } else {
    try {
      const distances = [...greenVersions(root)].flatMap(([base, isPublished]) => distanceFrom(base, root, isPublished) ?? [])
      scope = chooseScope(distances, process.env.GITHUB_REF === 'refs/heads/main')
    } catch (error) {
      console.error(error)
      scope = { level: 'complet', reason: 'les versions au vert n’ont pas pu être lues', specs: [] }
    }
  }
  console.log(`Contrôles : ${scope.level} (${scope.reason})`)
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `level=${scope.level}\nspecs=${scope.specs.join(' ')}\n`)
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `**Contrôles : ${scope.level}** (${scope.reason})\n`)
}

if (import.meta.main) main()
