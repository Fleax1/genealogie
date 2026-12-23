/**
 * Sites officiels où lire les registres paroissiaux et d'état civil. Adresses relevées et recoupées le 23 décembre 2026 :
 * docs/avancement.md, lot 31, dit comment. Un lieu absent d'ici n'a pas de site connu : l'appli le dit, elle n'en devine pas.
 */
export interface ArchiveSite {
  url: string
  /** Ce qu'il faut savoir avant d'y aller. */
  note?: string
  /** Le site existe, mais ses registres ne s'ouvraient pas le jour du contrôle. `note` dit pourquoi. */
  isClosed?: true
}
export const SITES_CHECKED_ON = '23 décembre 2026'

/** Un département par ligne : code, adresse. */
const DEPARTMENTS = `
01 https://www.archives.ain.fr/
02 https://archives.aisne.fr/
03 https://archives.allier.fr/
04 https://www.archives04.fr/
05 https://archives.hautes-alpes.fr/
06 https://archives06.fr/
07 https://archives.ardeche.fr/
08 https://archives.cd08.fr/
09 https://archives.ariege.fr/
10 https://www.archives-aube.fr/
11 https://archivesdepartementales.aude.fr/
12 https://archives.aveyron.fr/
13 https://www.archives13.fr/
14 https://archives.calvados.fr/
15 https://archives.cantal.fr/
16 https://lasource.archives.lacharente.fr/
17 https://archives.charente-maritime.fr/
18 https://www.archives18.fr/
19 https://www.archives.correze.fr/
21 https://archives.cotedor.fr/v2/site/AD21/Accueil
22 https://archives.cotesdarmor.fr/
23 https://archives.creuse.fr/
24 https://archives.dordogne.fr/
25 https://archives.doubs.fr/
26 https://archives.ladrome.fr/
27 https://archives.eure.fr/
28 https://archives28.fr/
29 https://archives.finistere.fr/
2A https://archives.isula.corsica/
2B https://archives.isula.corsica/
30 https://archives.gard.fr/accueil.html
31 https://archives.haute-garonne.fr/
32 https://www.archives32.fr/
33 https://archives.gironde.fr/
34 https://archives-pierresvives.herault.fr/
35 https://archives.ille-et-vilaine.fr/
36 https://www.archives36.fr/
37 https://archives.touraine.fr/
38 https://archives.isere.fr/
39 https://archives39.fr/
40 https://archives.landes.fr/
41 https://www.archives41.fr/
42 https://archives.loire.fr/
43 https://www.archives43.fr/
44 https://archives.loire-atlantique.fr/
45 https://www.archives-loiret.fr/
46 https://archives.lot.fr/
47 https://archivesdepartementales.lotetgaronne.fr/accueil
48 https://archives.lozere.fr/
49 https://archives.maine-et-loire.fr/
50 https://www.archives-manche.fr/
51 https://archives.marne.fr/
52 https://archives.haute-marne.fr/
53 https://archives.lamayenne.fr/
54 https://archives.meurthe-et-moselle.fr/
55 https://archives.meuse.fr/
56 https://patrimoines-archives.morbihan.fr/
57 https://www.archives57.com/
58 https://archives.nievre.fr/
59 https://archivesdepartementales.lenord.fr/
60 https://archives.oise.fr/
61 https://archives.orne.fr/
62 https://www.archivespasdecalais.fr/archives-numerisees
63 https://www.archivesdepartementales.puy-de-dome.fr/
64 http://earchives.le64.fr/
65 https://archivesenligne65.fr/
66 https://www.ledepartement66.fr/lesarchivesenligne/
67 https://archives67.alsace.eu/
68 https://archives68.alsace.eu/
69 https://archives.rhone.fr/
70 https://archives.haute-saone.fr/
71 https://www.archives71.fr/
72 https://archives.sarthe.fr/
73 https://archives.savoie.fr/
74 https://archives.hautesavoie.fr/
75 https://archives.paris.fr/
76 https://www.archivesdepartementales76.net/
77 https://archives.seine-et-marne.fr/fr
78 https://archives.yvelines.fr/
79 https://archives-deux-sevres-vienne.fr/
80 https://archives.somme.fr/
81 https://archives.tarn.fr/accueil
82 http://www.archives82.fr/
83 https://archives.var.fr/
84 https://memento.vaucluse.fr/
85 https://archives.vendee.fr/
86 https://archives-deux-sevres-vienne.fr/
87 https://archives.haute-vienne.fr/
88 https://archives.vosges.fr/
89 https://archives.yonne.fr/
90 https://archives.territoiredebelfort.fr/
91 https://archives.essonne.fr/
92 https://archives.hauts-de-seine.fr/
93 https://archives.seinesaintdenis.fr/
94 https://archives.valdemarne.fr/
95 https://archives.valdoise.fr/
971 https://www.archivesguadeloupe.fr/
972 https://www.patrimoines-martinique.org/`

const OVERSEAS = 'http://anom.archivesnationales.culture.gouv.fr/caomec2/'
/** Archives nationales d'outre-mer : un seul site, une recherche par territoire. */
const overseas = (territory: string, more = ''): ArchiveSite => ({
  url: `${OVERSEAS}recherche.php?territoire=${territory}`, note: `Les registres sont sur le site des Archives nationales d’outre-mer.${more}`,
})

const DETAILS: Record<string, Omit<ArchiveSite, 'url'>> = {
  'FR-24': { isClosed: true, note: 'Le département a fermé ce site après des cyberattaques, sans date de retour.' },
  'FR-62': { isClosed: true, note: 'Les registres numérisés sont coupés depuis octobre 2026, sans date de retour. Les archives envoient la copie d’un acte dont tu connais la commune et la date.' },
  'FR-66': { isClosed: true, note: 'Les archives en ligne sont en maintenance. Le retour est annoncé pour janvier 2027.' },
  'FR-75': { note: 'Les registres d’avant 1860 ont brûlé en 1871. Une partie a été reconstituée.' },
  'FR-971': { note: 'Quelques registres sont retirés pendant leur numérisation. Les Archives nationales d’outre-mer en ont aussi une copie en ligne.' },
  'FR-972': { note: 'Les Archives nationales d’outre-mer en ont aussi une copie en ligne.' },
}

/** Clé : « FR-76 » pour un département, sinon le code du pays ou du territoire. */
const SITES = new Map<string, ArchiveSite>([
  ...DEPARTMENTS.trim().split('\n').map((line): [string, ArchiveSite] => {
    const [code, url] = line.split(' ') as [string, string]
    return [`FR-${code}`, { url, ...DETAILS[`FR-${code}`] }]
  }),
  ['FR-973', overseas('GUYANE')],
  ['FR-974', overseas('REUNION')],
  ['FR-976', overseas('MAYOTTE')],
  ['BL', overseas('SAINT-BARTHELEMY')],
  ['MF', overseas('SAINT-MARTIN')],
  ['NC', overseas('NOUVELLE-CALEDONIE')],
  ['PM', overseas('SAINT-PIERRE-ET-MIQUELON')],
  ['WF', overseas('WALLIS-ET-FUTUNA')],
  ['PF', { ...overseas(''), url: OVERSEAS }],
  ['DZ', overseas('ALGERIE', ' Ils couvrent l’état civil européen, à partir de 1830.')],
  ['BE', { url: 'https://genealogie.arch.be/', note: 'Site des Archives de l’État, gratuit. Il demande de créer un compte.' }],
  ['IT', { url: 'https://antenati.cultura.gov.it/', note: 'Site des Archives d’État, gratuit. Toutes les provinces n’y sont pas.' }],
  ['LU', { url: 'https://data.matricula-online.eu/de/LU/luxemburg/', note: 'Registres paroissiaux du diocèse. L’état civil n’est pas sur ce site.' }],
])

export const siteOf = (key: string): ArchiveSite | undefined => SITES.get(key)
export const siteKeys = (): string[] => [...SITES.keys()]
