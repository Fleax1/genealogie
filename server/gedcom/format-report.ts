import type { GedcomReport } from '../../core/gedcom/report.ts'

const MAX_ROWS = 40
const number = new Intl.NumberFormat('fr-FR')
const format = (value: number) => number.format(value).replaceAll('\u202F', ' ')

const row = (label: string, value: number | string, detail = '') =>
  `  ${label.padEnd(24)}${typeof value === 'number' ? format(value) : value}${detail && ` (${detail})`}`

function details(...parts: [count: number | undefined, label: string][]): string {
  return parts
    .filter(([count]) => count !== undefined && count > 0)
    .map(([count = 0, label]) => `${format(count)} ${label}`)
    .join(', ')
}

function limited(rows: string[]): string[] {
  const hidden = rows.length - MAX_ROWS
  return hidden > 0 ? [...rows.slice(0, MAX_ROWS), `    … et ${format(hidden)} autre(s)`] : rows
}

/**
 * Rapport en texte, sans donnée personnelle : ni nom, ni date, ni lieu, ni
 * contenu de ligne. Un tag qui ressemble à du texte est masqué aussi.
 */
export function formatReport(report: GedcomReport, fileFormat: string): string {
  const { media, dates, links, loops, lines, source } = report
  const software = [source.id ?? 'non indiqué', source.version].filter(Boolean).join(', version ')
  const notUnderstood = dates.notUnderstood.reduce((sum, { count }) => sum + count, 0)

  const text = [
    row('Format', `${fileFormat}, GEDCOM ${report.version ?? 'sans version'}`),
    row('Logiciel', software),
    row('Encodage', report.encoding),
    '',
    row('Individus', report.individuals),
    row('Familles', report.families),
    row('Sources', report.sources),
    row('Dépôts', report.repositories),
    row('Notes partagées', report.notes),
    row(
      'Médias',
      media.records,
      details(
        [media.files, 'fichiers cités'],
        [media.missing, 'absents de l’archive'],
        [media.external, 'hors archive'],
        [media.unused, 'joints mais jamais cités'],
      ),
    ),
    '',
    row('Dates', dates.total, details([dates.textOnly, 'en toutes lettres'])),
    row('Dates non comprises', notUnderstood),
    ...limited(
      dates.notUnderstood.map(
        ({ shape, count, firstLine }) => `    ${shape} : ${format(count)}, d’abord ligne ${firstLine}`,
      ),
    ),
    row('Liens', links.total),
    row('Liens cassés', links.broken),
    row('Liens d’un seul côté', links.oneSided),
    row('Identifiants en double', links.duplicateIds),
    row('Boucles de filiation', loops.count, details([loops.individuals, 'individus'])),
    row('Tags inconnus', report.unknownTags.length),
    ...limited(
      report.unknownTags.map(({ path, isPlausible, isExtension, count, firstLine }) => {
        const name = isPlausible ? path : `${path.replace(/[^.]+$/, '')}(tag masqué, voir la ligne)`
        return `    ${name}${isExtension ? ' [extension]' : ''} : ${format(count)}, d’abord ligne ${firstLine}`
      }),
    ),
    '',
    row(
      'Lignes',
      lines.total,
      `${format(lines.interpreted)} interprétées, ${format(lines.kept)} conservées sans être comprises, ${format(lines.unreadable)} illisibles`,
    ),
  ]
  if (report.warnings.length > 0) text.push('', '  À savoir', ...report.warnings.map((item) => `  - ${item}`))
  return text.join('\n')
}
