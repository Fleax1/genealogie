/**
 * Sites officiels où lire les registres paroissiaux et d'état civil. Adresses relevées et recoupées le 23 décembre 2026 :
 * docs/historique.md, lots 31 et 44, dit comment. Un lieu absent d'ici n'a pas de site connu : l'appli le dit, elle n'en devine pas.
 */
export interface ArchiveSite {
  url: string
  /** Page du site où chercher les registres. Donnée par FranceArchives, et pas toujours ouverte par nous : l'accueil reste proposé à côté. */
  registers?: string
  /** Années en ligne, seulement quand le site ou FranceArchives les annonce. */
  years?: string
  /** Ce qu'il faut savoir avant d'y aller. */
  note?: string
  /** Le site existe, mais ses registres ne s'ouvraient pas le jour du contrôle. `note` dit pourquoi. */
  isClosed?: true
}
export const SITES_CHECKED_ON = '23 décembre 2026'

/** Un département par ligne : code, accueil du site, puis page des registres si elle est connue. */
const DEPARTMENTS = `
01 https://www.archives.ain.fr/
02 https://archives.aisne.fr/ https://archives.aisne.fr/archive/recherche/etatcivil/n:11
03 https://archives.allier.fr/ https://archives.allier.fr/rechercher/archives-numerisees/genealogie-histoire-des-familles/etat-civil-en-ligne
04 https://www.archives04.fr/
05 https://archives.hautes-alpes.fr/ https://archives.hautes-alpes.fr/archive/resultats/etatcivil/n:198?type=etatcivil
06 https://archives06.fr/ https://archives06.fr/archive/resultats/etatcivil2/n:101?type=etatcivil2
07 https://archives.ardeche.fr/ https://archives.ardeche.fr/archive/recherche/etatcivil/n:96
08 https://archives.cd08.fr/ https://archives.cd08.fr/archives-numerisees/sources-genealogiques/registres-paroissiaux-et-detat-civil?arko_default_6776ac3012e9d--ficheFocus=
09 https://archives.ariege.fr/ https://archives.ariege.fr/rechercher-et-consulter/archives-en-ligne/etat-civil/
10 https://www.archives-aube.fr/ https://www.archives-aube.fr/recherches/documents-numerises/genealogie/tout-letat-civil/etat-civil-des-communes-de-laube-hors-troyes-1552-1919?arko_default_6228a5627b9b1--ficheFocus=
11 https://archivesdepartementales.aude.fr/
12 https://archives.aveyron.fr/
13 https://www.archives13.fr/
14 https://archives.calvados.fr/ https://archives.calvados.fr/editorial/page/e5ec9ee8-9556-45fc-8d78-f7f551ed1b54
15 https://archives.cantal.fr/ https://archives.cantal.fr/vos-archives/etat-civil
16 https://lasource.archives.lacharente.fr/ https://lasource.archives.lacharente.fr/archive/resultats/etatcivil/n:115?type=etatcivil
17 https://archives.charente-maritime.fr/
18 https://www.archives18.fr/ https://www.archives18.fr/archives-numerisees/registres-paroissiaux-et-etat-civil?arko_default_61011a8e5db65--ficheFocus=
19 https://www.archives.correze.fr/ https://www.archives.correze.fr/search/form/3b1ba8cc-6c08-47cd-a90e-f9b231fdc30f
21 https://archives.cotedor.fr/v2/site/AD21/Accueil
22 https://archives.cotesdarmor.fr/ https://archives.cotesdarmor.fr/registres-paroissiaux-et-d-etat-civil
23 https://archives.creuse.fr/ https://archives.creuse.fr/rechercher/archives-numerisees/registres-paroissiaux-et-de-letat-civil?arko_default_6089614c0e9ed--ficheFocus=
24 https://archives.dordogne.fr/
25 https://archives.doubs.fr/ https://portail-archives.doubs.fr/search/form/4d44dde5-4523-4384-a2da-c1169870f1b2
26 https://archives.ladrome.fr/ https://archives.ladrome.fr/search/form/f6e7c1a1-9bda-40bc-a68b-13ed003eb0e5
27 https://archives.eure.fr/ https://archives.eure.fr/search/form/a3b9883f-0939-449a-bcbf-9de4c2d49b89
28 https://archives28.fr/ https://archives28.fr/archives-et-inventaires-en-ligne/histoire-des-individus-des-populations-et-genealogie/les-registres-paroissiaux-et-detat-civil?arko_default_6241bc24d7427--ficheFocus=
29 https://archives.finistere.fr/ https://recherche.archives.finistere.fr/archive/resultats/etatcivil/n:138?type=etatcivil
2A https://archives.isula.corsica/ https://archives.isula.corsica/Internet_THOT/FrmSommaireFrame.asp
2B https://archives.isula.corsica/ https://archives.isula.corsica/Internet_THOT/FrmSommaireFrame.asp
30 https://archives.gard.fr/accueil.html
31 https://archives.haute-garonne.fr/ https://archives.haute-garonne.fr/archive/recherche/etatcivil/n:97
32 https://www.archives32.fr/
33 https://archives.gironde.fr/ https://archives.gironde.fr/archive/recherche/etatcivil/n:629
34 https://archives-pierresvives.herault.fr/ https://archives-pierresvives.herault.fr/archive/recherche/etatcivil/n:23
35 https://archives.ille-et-vilaine.fr/ https://archives-en-ligne.ille-et-vilaine.fr/thot_internet/FrmSommaireFrame.asp
36 https://www.archives36.fr/ https://www.archives36.fr/fonds-numerises/etat-civil
37 https://archives.touraine.fr/ https://archives.touraine.fr/search/form/e9414896-40cc-4ec3-936c-8acdfdb11770
38 https://archives.isere.fr/ https://archives.isere.fr/page/registres-paroissiaux-et-detat-civil
39 https://archives39.fr/ https://archives39.fr/search/form/1eb1f0a3-b7ba-4c8a-bdae-395b322800e4
40 https://archives.landes.fr/ https://archives.landes.fr/faire-une-recherche/archives-numerisees/etat-civil
41 https://www.archives41.fr/
42 https://archives.loire.fr/ https://archives.loire.fr/archive/recherche/etatcivil/n:92
43 https://www.archives43.fr/ https://www.archives43.fr/archives-en-ligne/familles-et-individus-en-haute-loire/etat-civil-de-la-haute-loire?arko_default_616fd22b91d20--ficheFocus=
44 https://archives.loire-atlantique.fr/ https://archives-numerisees.loire-atlantique.fr/v2/ad44/registre.html
45 https://www.archives-loiret.fr/ https://archives-loiret.fr/faire-vos-recherches/archives-numerisees/etat-civil?arko_default_61e6b3f775f99--ficheFocus=
46 https://archives.lot.fr/ https://archives.lot.fr/recherche-en-ligne/archives-numerisees/registres-paroissiaux-et-detat-civil?arko_default_67ebab2c7f97d--ficheFocus=
47 https://archivesdepartementales.lotetgaronne.fr/accueil
48 https://archives.lozere.fr/ https://archives.lozere.fr/archive/recherche/etatcivil/n:88
49 https://archives.maine-et-loire.fr/ https://archives.maine-et-loire.fr/recherche-et-consulter/archives-numerisees#c3280
50 https://www.archives-manche.fr/ https://www.archives-manche.fr/recherche/registres-paroissiaux-et-detat-civil?arko_default_635b873d1f4a7--ficheFocus=
51 https://archives.marne.fr/ https://archives.marne.fr/search/form/6977c5eb-072c-470c-8dfa-6d6488a2d71e
52 https://archives.haute-marne.fr/
53 https://archives.lamayenne.fr/ https://chercher-archives.lamayenne.fr/archives-en-ligne/etat-civil-search-form.html
54 https://archives.meurthe-et-moselle.fr/ https://archivesenligne.meurthe-et-moselle.fr/archives-en-ligne/registres-paroissiaux-et-detat-civil?arko_default_62bc67565d099--ficheFocus=
55 https://archives.meuse.fr/ https://archives.meuse.fr/search/form/32239fba-c3ac-416c-b0f7-889cfa87214a
56 https://patrimoines-archives.morbihan.fr/ https://rechercher.patrimoines-archives.morbihan.fr/archive/recherche/etatcivil/n:6
57 https://www.archives57.com/ https://www.archives57.com/n/registres-paroissiaux-et-d-etat-civil/n:307
58 https://archives.nievre.fr/ https://archives.nievre.fr/search/form/9430efb3-399f-4de3-a3e7-004e232d8601
59 https://archivesdepartementales.lenord.fr/ https://archivesdepartementales.lenord.fr/editorial/page/8060fb62-b2e8-44ea-91d2-565e4c6aaa24
60 https://archives.oise.fr/ https://archives.oise.fr/rechercher/archives-en-ligne/etat-civil
61 https://archives.orne.fr/ https://archives.orne.fr/etat-civil
62 https://www.archivespasdecalais.fr/archives-numerisees
63 https://www.archivesdepartementales.puy-de-dome.fr/ https://www.archivesdepartementales.puy-de-dome.fr/archive/recherche/etatcivil/n:13
64 http://earchives.le64.fr/
65 https://archivesenligne65.fr/ https://archivesenligne65.fr/archives/acces-thematique/naitre-vivre-et-mourir/les-registres-detat-civil?arko_default_636924f5785e7--ficheFocus=
66 https://www.ledepartement66.fr/lesarchivesenligne/
67 https://archives67.alsace.eu/
68 https://archives68.alsace.eu/ https://archives68.alsace.eu/search/form/f4ed0a71-fe36-42d4-81bd-780da14c2125
69 https://archives.rhone.fr/ https://archives.rhone.fr/search/form/dde23a8f-cc71-4300-9805-bda67eec1ac0
70 https://archives.haute-saone.fr/
71 https://www.archives71.fr/ https://www.archives71.fr/consulter/en-ligne/familles-et-individus/etat-civil?arko_default_61b1ccdceb9a7--ficheFocus=
72 https://archives.sarthe.fr/ https://archives.sarthe.fr/archives-en-ligne/registres-paroissiaux-etat-civil?arko_default_6319dbb9a1c43--ficheFocus=
73 https://archives.savoie.fr/ https://recherche-archives.savoie.fr/?id=recherche_guidee_etat_civil_web
74 https://archives.hautesavoie.fr/ https://archives.hautesavoie.fr/archive/recherche/etatcivil/n:139
75 https://archives.paris.fr/ https://archives.paris.fr/r/124/etat-civil-de-paris/
76 https://www.archivesdepartementales76.net/ https://www.archivesdepartementales76.net/archive/resultats/etatcivil/n:113?type=etatcivil
77 https://archives.seine-et-marne.fr/fr
78 https://archives.yvelines.fr/ https://archives.yvelines.fr/rechercher/archives-en-ligne/registres-paroissiaux-et-detat-civil
79 https://archives-deux-sevres-vienne.fr/ https://archives-deux-sevres-vienne.fr/archive/resultats/ecalternatif/n:100?type=ecalternatif
80 https://archives.somme.fr/ https://archives.somme.fr/search/form/cebd4a00-25b1-4b1c-a31e-8ea66d58efa2
81 https://archives.tarn.fr/accueil https://archives.tarn.fr/rechercher/archives-et-images-en-ligne/documents-numerises/registres-paroissiaux-et-detat-civil
82 http://www.archives82.fr/
83 https://archives.var.fr/ https://archives.var.fr/rechercher-dans-les-archives-numerisees-et-les-inventaires-5/registres-paroissiaux-et-de-letat-civil?arko_default_68638fc9de3cb--ficheFocus=
84 https://memento.vaucluse.fr/
85 https://archives.vendee.fr/ https://etatcivil-archives.vendee.fr/consulter/etat-civil-et-recensements/etat-civil?arko_default_643d0101d83ae--ficheFocus=
86 https://archives-deux-sevres-vienne.fr/
87 https://archives.haute-vienne.fr/ https://archives.haute-vienne.fr/rechercher/archives-en-ligne/etat-civil?arko_default_603517b8650b3--ficheFocus=
88 https://archives.vosges.fr/ https://recherche-archives.vosges.fr/archive/recherche/etatcivil/n:2
89 https://archives.yonne.fr/ https://archivesenligne.yonne.fr/archive/recherche/etatcivil
90 https://archives.territoiredebelfort.fr/ https://archives.territoiredebelfort.fr/search/form/ce8c3b7f-77f9-493b-81dd-d09d11bdc431
91 https://archives.essonne.fr/ https://archives.essonne.fr/search/form/f282515f-9106-4c17-a633-95f49fe7da66
92 https://archives.hauts-de-seine.fr/ https://archives.hauts-de-seine.fr/archive/resultats/etatcivil/n:92?type=etatcivil
93 https://archives.seinesaintdenis.fr/ https://archives.seinesaintdenis.fr/archive/resultats/etatcivil/n:217?type=etatcivil
94 https://archives.valdemarne.fr/ https://archives.valdemarne.fr/recherches/archives-en-ligne/etat-civil?arko_default_6303325b22a2d--ficheFocus=
95 https://archives.valdoise.fr/ https://archives.valdoise.fr/archive/recherche/EtatCivilNumerise/n:419
971 https://www.archivesguadeloupe.fr/
972 https://www.patrimoines-martinique.org/ https://www.patrimoines-martinique.org/search/form/8ea80f22-2f9c-456b-94a0-adbd50d31e1c`

const ANOM = 'https://recherche-bases-anom.culture.gouv.fr/rediffusion/search/search/form:etatcivilanom?page=1&size=20'
/** Adresse d'une recherche dans l'état civil des Archives nationales d'outre-mer. */
export const anomSearch = (territory: string, communes: readonly string[] = []): string =>
  [`${ANOM}&facet%5Bterritoire%5D%5B0%5D=${encodeURIComponent(territory)}`, ...communes.map((name, rank) => `facet%5Bcommune%5D%5B${rank}%5D=${encodeURIComponent(name)}`)].join('&')
/** Un seul site, une recherche et une période par territoire. */
const overseas = (territory: string, period: string, more = ''): ArchiveSite => ({
  url: anomSearch(territory), registers: anomSearch(territory), years: `De ${period}, avec des manques selon les communes.${more}`, note: 'Les registres sont sur le site des Archives nationales d’outre-mer.',
})

const DETAILS: Record<string, Omit<ArchiveSite, 'url' | 'registers'>> = {
  'FR-10': { years: 'Du XVIe siècle à 1923. La ville de Troyes a sa propre page sur ce site.' },
  'FR-24': { isClosed: true, note: 'Le département a fermé ce site après des cyberattaques, sans date de retour.' },
  'FR-27': { years: 'Du XVIe siècle à 1925. Pour quelques communes, les mariages et les décès vont jusqu’en 1939.', note: 'Beaucoup de registres de l’arrondissement des Andelys ont été détruits. Une commune qui a fusionné est à son ancien nom.' },
  'FR-35': { years: 'Tous les actes de plus de 100 ans, sauf ceux de Rennes, qui sont sur le site des archives de la ville.', note: 'Sur ce site, choisis « Registres paroissiaux et état civil », puis la commune.' },
  'FR-39': { years: 'Du XVIe siècle à 1922. Les tables décennales vont jusqu’en 1942.' },
  'FR-61': { isClosed: true, note: 'Les registres numérisés sont coupés jusqu’en mars 2027, le temps de changer de système. Ils allaient jusqu’en 1902.' },
  'FR-62': { isClosed: true, note: 'Les registres numérisés sont coupés depuis octobre 2026, sans date de retour. Les archives envoient la copie d’un acte dont tu connais la commune et la date.' },
  'FR-66': { isClosed: true, note: 'Les archives en ligne sont en maintenance. Le retour est annoncé pour janvier 2027.' },
  'FR-68': { years: 'État civil de 1793 à 1902. Les registres paroissiaux y sont aussi, sauf ceux restés dans leur commune.' },
  'FR-75': { note: 'Les registres d’avant 1860 ont brûlé en 1871. Une partie a été reconstituée.' },
  'FR-88': { years: 'Jusqu’en 1923 au moins, d’après une annonce des archives en 2024.' },
  'FR-971': { note: 'Quelques registres sont retirés pendant leur numérisation. Les Archives nationales d’outre-mer en ont aussi une copie en ligne.' },
  'FR-972': { note: 'Les Archives nationales d’outre-mer en ont aussi une copie en ligne.' },
}

/** Clé : « FR-76 » pour un département, sinon le code du pays ou du territoire. */
const SITES = new Map<string, ArchiveSite>([
  ...DEPARTMENTS.trim().split('\n').map((line): [string, ArchiveSite] => {
    const [code, url, registers] = line.split(' ') as [string, string, string?]
    return [`FR-${code}`, { url, ...(registers && { registers }), ...DETAILS[`FR-${code}`] }]
  }),
  ['FR-973', overseas('GUYANE', '1677 à 1907')],
  ['FR-974', overseas('REUNION', '1704 à 1907')],
  ['FR-976', overseas('MAYOTTE', '1844 à 1921')],
  ['BL', overseas('SAINT-BARTHELEMY', '1724 à 1905')],
  ['MF', overseas('SAINT-MARTIN', '1773 à 1907')],
  ['NC', overseas('NOUVELLE-CALEDONIE', '1855 à 1907')],
  ['PM', overseas('SAINT-PIERRE-ET-MIQUELON', '1763 à 1907')],
  ['WF', overseas('WALLIS-ET-FUTUNA', '1894 à 1907')],
  // Un territoire par archipel : la recherche s'ouvre sans en choisir un.
  ['PF', { url: ANOM, registers: ANOM, note: 'Les registres sont sur le site des Archives nationales d’outre-mer, rangés par archipel.' }],
  ['DZ', overseas('ALGERIE', '1830 à 1923', ' Seulement l’état civil européen, et un tiers des registres manque.')],
  ['MG', overseas('MADAGASCAR', '1807 à 1921')],
  ['BE', { url: 'https://genealogie.arch.be/', note: 'Site des Archives de l’État, gratuit. Il demande de créer un compte.' }],
  ['IT', { url: 'https://antenati.cultura.gov.it/', note: 'Site des Archives d’État, gratuit. Toutes les provinces n’y sont pas.' }],
  ['LU', { url: 'https://data.matricula-online.eu/de/LU/luxemburg/', note: 'Registres paroissiaux du diocèse. L’état civil n’est pas sur ce site.' }],
])

export const siteOf = (key: string): ArchiveSite | undefined => SITES.get(key)
export const siteKeys = (): string[] => [...SITES.keys()]
