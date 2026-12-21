// Régénère core/gedcom/specification.ts depuis les tables officielles de FamilySearch GEDCOM 7.
// À lancer seulement quand une nouvelle version de la norme est adoptée : npm run gedcom:spec
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const TAG = 'v7.0.18'
const SOURCE = `https://raw.githubusercontent.com/FamilySearch/GEDCOM/${TAG}/extracted-files`
const DATE_TYPES = ['type-Date', 'type-Date#exact', 'type-Date#period']

const shorten = (uri: string) => uri.replace('https://gedcom.io/terms/v7/', '')

async function table(name: string): Promise<string[][]> {
  const response = await fetch(`${SOURCE}/${name}.tsv`)
  if (!response.ok) throw new Error(`${name}.tsv : réponse ${response.status}`)
  // Selon la version, la première ligne est un titre ou déjà une donnée.
  return (await response.text())
    .trimEnd()
    .split(/\r?\n/)
    .filter((row) => !/^(superstructure|structure)\t/.test(row))
    .map((row) => row.split('\t').map(shorten))
}

const children = new Map<string, Map<string, string>>()
for (const [parent = '', tag = '', type = ''] of await table('substructures')) {
  if (tag === 'CONT') continue
  const known = children.get(parent) ?? new Map<string, string>()
  children.set(parent, known.set(tag, type))
}
const lines = [...children]
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([parent, known]) => {
    const list = [...known].map(([tag, type]) => (tag === type ? tag : `${tag}:${type}`))
    return `  '${parent}': '${list.join(' ')}',`
  })

const pointers: string[] = []
const dates: string[] = []
for (const [type = '', payload = ''] of await table('payloads')) {
  const target = /^@<record-(\w+)>@$/.exec(payload)?.[1]
  if (target) pointers.push(`  '${type}': '${target}',`)
  if (DATE_TYPES.includes(payload)) dates.push(`  '${type}',`)
}
if (lines.length < 100 || pointers.length < 10 || dates.length < 3) {
  throw new Error('Tables inattendues : fichier non modifié')
}

await writeFile(
  join(import.meta.dirname, '../core/gedcom/specification.ts'),
  `// Fichier généré par scripts/update-gedcom-spec.ts, ne pas modifier à la main.
// Source : FamilySearch GEDCOM ${TAG}, extracted-files (licence Apache 2.0).

export const SPECIFICATION_VERSION = '${TAG.slice(1)}'

/** Pour chaque type de structure, les sous-structures permises : « TAG » ou « TAG:type ». */
export const SUBSTRUCTURES: Readonly<Record<string, string>> = {
${lines.join('\n')}
}

/** Types dont la valeur est un pointeur, avec le tag de l'enregistrement visé. */
export const POINTER_TARGETS: Readonly<Record<string, string>> = {
${pointers.join('\n')}
}

/** Types dont la valeur est une date. */
export const DATE_TYPES: ReadonlySet<string> = new Set([
${dates.join('\n')}
])
`,
)
