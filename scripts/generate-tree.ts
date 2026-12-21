// Crée un arbre fictif : npm run gedcom:generate -- 50000 /tmp/arbre.gdz [7.0|5.5.1]
import { writeFile } from 'node:fs/promises'
import { generateTree } from '../tests/support/tree.ts'
import { buildZip } from '../tests/support/zip.ts'

const [size = '', path = '', version = '7.0'] = process.argv.slice(2)
const individuals = Number(size)
if (!Number.isInteger(individuals) || individuals < 1 || !path || (version !== '7.0' && version !== '5.5.1')) {
  console.error('Usage : npm run gedcom:generate -- <individus> <fichier .ged ou .gdz> [7.0|5.5.1]')
  process.exit(1)
}

const { gedcom, mediaFiles, expected } = generateTree({ individuals, version })
const content = path.toLowerCase().endsWith('.gdz')
  ? buildZip([
      { name: 'gedcom.ged', content: gedcom },
      ...mediaFiles.map((name) => ({ name, content: 'image fictive' })),
    ])
  : gedcom
await writeFile(path, content)
console.log(`${path} : ${expected.individuals} individus, ${expected.families} familles, ${expected.lines} lignes`)
