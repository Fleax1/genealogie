# Cahier des charges : appli de généalogie multi-arbres

21 déc. 2026 · @Antoine · décisions de la phase 1 intégrées

## Objectif et périmètre

L’appli est un atelier de généalogie complet pour un utilisateur confirmé qui mène plusieurs arbres en parallèle. Elle couvre la saisie, la preuve, la recherche en archives et l’analyse.

- **Utilisateur** : un généalogiste principal, qui peut inviter d’autres personnes sur les arbres de son choix.
- **Source de vérité** : le logiciel d’origine (Filae) en phases 1 et 2, où l’arbre n’est pas modifiable dans l’appli : les corrections s’y font, puis se réimportent. L’appli devient la source de vérité en phase 3, avec la saisie. Un réimport reste possible.
- **Claude** : connecté à l’appli, il consulte les arbres et y écrit des brouillons. Seul l’utilisateur peut les appliquer.
- **Réversibilité** : tout ressort en GEDCOM 7, avec les médias.

Hors périmètre : inscription libre, publication publique, recherche automatique dans les sites d’archives, analyse ADN.

## Multi-arbres : règles de fonctionnement

Chaque arbre est étanche. Les croisements passent par des liens explicites, jamais par une fusion automatique.

1. **Un import vise un seul arbre.** Il ne peut rien modifier dans les autres.
2. **Une même personne peut exister dans plusieurs arbres.** Un lien « même personne » relie les fiches, et chacune garde ses propres données.
3. **L’appli propose ces liens, l’utilisateur tranche.** Un refus est mémorisé et la proposition ne revient pas.
4. **Une branche ou une fiche se copie d’un arbre à l’autre**, avec ses sources et ses médias.
5. **Les lieux et les dépôts d’archives sont communs.** Une commune normalisée une fois l’est partout. Chaque arbre garde son texte brut, et un import peut ajouter un lieu commun, jamais en modifier un. En phase 1, la normalisation se limite à un nettoyage du texte, sans référentiel des communes.
6. **L’arbre actif est toujours visible** (nom et couleur). Un arbre est en cours, en pause ou archivé, et l’accueil montre d’abord ceux en cours. On en change depuis n’importe quel écran.
7. **La recherche porte sur l’arbre actif**, avec une option « tous les arbres », calculée par le serveur.
8. **Les pistes d’archives se regroupent entre arbres.** Une commune affiche tous les actes à chercher, quel que soit l’arbre.
9. **Supprimer un arbre** efface ses données, ses notes et ses liens, sans toucher aux autres.

## Fonctionnalités

### Filtre « Ancêtres directs »

Un seul bouton, au même endroit sur tous les écrans, limite l’affichage aux ancêtres directs de l’individu racine. Il s’active aussi au clavier.

- **Portée** : arbre, recherche, listes, statistiques, carte, actes manquants, contrôles et exports.
- **Persistant** : le choix reste actif d’un écran à l’autre et il est mémorisé pour chaque arbre.
- **Toujours visible** : un bandeau indique que le filtre est actif et combien d’individus sont affichés sur le total.
- **Définition** : la racine (Sosa 1) et tous ses ancêtres, c’est-à-dire toutes les personnes qui ont un numéro Sosa. Les frères, sœurs, oncles, cousins et autres conjoints sont masqués.
- **Filiation suivie** : la filiation de naissance, sinon la première du fichier, avec un signalement. Une filiation uniquement adoptive ne donne pas de numéro Sosa.
- **Affinage** : côté paternel, côté maternel, ou une plage de générations.
- **Racine** : choisie à la fin de l’import, modifiable ensuite. Le filtre se recalcule aussitôt.
- **Implexe** : un ancêtre présent sur plusieurs branches compte une seule fois dans les statistiques.
- **Même ensemble partout** : tous les écrans s’appuient sur le même ensemble de personnes, même si l’arbre n’en dessine qu’une partie.
- **Fiche d’un non-ancêtre** : elle reste consultable quand le filtre est actif, avec une mention.

### Individus et familles

- Saisie et modification complètes : individus, unions, filiations, événements, professions, résidences.
- Ajout direct depuis l’arbre (phase 3) : un clic sur « Père inconnu » ou « Mère inconnue », dans la vue famille, ouvre la saisie de ce parent, déjà relié à son enfant.
- Filiations biologique, adoptive, reconnue ou incertaine. Unions multiples et enfants naturels.
- Variantes de patronymes et recherche phonétique adaptée au français.
- Témoins, parrains et marraines reliés aux fiches, avec leur rôle dans l’acte.
- Dates approximatives, intervalles et calendrier républicain.
- Photos des personnes (phase 3) : l’utilisateur ajoute des photos à un membre de l’arbre et en choisit une comme portrait. Le portrait remplace les initiales dans les arbres.

### Sources et preuves

- Chaque information peut citer un acte : dépôt, cote, registre, numéro de vue, lien et image. L’image est copiée dans l’appli, pour ne pas dépendre du site d’origine.
- Transcription de l’acte à côté de l’image, avec les personnes citées.
- Niveau de confiance par information, et plusieurs versions contradictoires côte à côte.
- Distinction visible entre fait prouvé, déduction et hypothèse.

### Recherche en archives

La méthode de travail est ascendante : partir d’un ancêtre et remonter, acte après acte.

- **Front de recherche** : l’accueil d’un arbre liste les ancêtres directs dont les parents manquent, classés par numéro Sosa, avec le prochain acte à trouver. Avant la phase 6, l’accueil d’un arbre montre la fiche de la racine et les compteurs.
- **Actes manquants** par individu, par branche, par commune et par période.
- **Dossiers d’énigme** : une question, des hypothèses, les indices pour et contre, les registres déjà vus. Un dossier se met en pause et se reprend.
- **Journal de recherche** : registres dépouillés, vues parcourues, résultats négatifs compris.
- **Feuille de route** par dépôt d’archives, tous arbres confondus.
- **Collatéraux et témoins récurrents** pour contourner un blocage.

### Arbres et analyse

- Ascendance, descendance, roue, arbre mixte et chronologie de vie.
- **Vue famille** (phase 1) : la personne centrale, ses ascendants au-dessus avec leurs fratries, ses conjoints à côté, ses enfants en dessous, et les autres unions de ses parents avec leurs enfants.
  - Couleurs de branche activables, avec légende : père du père, mère du père, père de la mère, mère de la mère. Seuls les ascendants directs portent une couleur. Le père porte celle de son père, la mère celle de son père.
  - Aucune barre de défilement : glisser à la souris ou au doigt déplace l’arbre, la molette ou le pincement zoome, un clic ou un appui sélectionne une personne.
- Numérotation Sosa-Stradonitz avec choix de l’individu racine, et d’Aboville pour les descendances.
- Complétude par génération, implexe, consanguinité et ancêtres communs.
- Calcul de tous les chemins de parenté dans un arbre.
- Carte des événements par lieu, et carte animée des déplacements, par branche et par génération. Un lieu vague est montré comme approximatif, et aucun lieu ne part vers un service extérieur.

### Lien de parenté entre deux individus

Deux personnes choisies, et l’appli répond par une phrase : « Jean est le cousin issu de germain de Marie, par Pierre et Anne ».

- **Accès direct** : un bouton « Lien avec… » sur chaque fiche, ou deux personnes sélectionnées dans l’arbre.
- **Lien avec la racine** : affiché d’office sur chaque fiche.
- **Résultat** : terme français, ancêtres communs, degré civil et degré canonique.
- **Schéma** : les deux lignées descendent côte à côte depuis les ancêtres communs, avec export en PDF.
- **Liens multiples** : tous les chemins sont listés, du plus proche au plus lointain. Les demi-parentés sont indiquées.
- **Alliance** : à défaut de lien de sang, l’appli cherche un lien par mariage et le dit clairement.
- **Fiabilité** : un chemin qui passe par une filiation incertaine ou un brouillon est signalé.
- **Indépendant du filtre** « Ancêtres directs » : le calcul porte toujours sur l’arbre entier.

### Statistiques

Les statistiques sont une fonction centrale. Elles suivent le filtre « Ancêtres directs » et se filtrent toutes par arbre, branche, génération, période, sexe et lieu, et deux sélections se comparent côte à côte.

| Thème | Mesures |
| --- | --- |
| Métiers | Répartition par siècle et par commune, transmission de parent à enfant, évolution dans une lignée |
| Âges | Au mariage, à la première naissance, au décès, écart entre conjoints |
| Familles | Nombre d’enfants, intervalle entre naissances, mortalité infantile, veuvages et remariages |
| Lieux | Communes d’origine, distance entre les naissances des conjoints, mobilité par génération |
| Noms | Patronymes, prénoms par période, transmission des prénoms |
| Calendrier | Saisonnalité des naissances, mariages et décès |
| Recherche | Complétude par génération, part de faits prouvés, actes trouvés par mois |

- **Du graphique aux fiches** : un clic sur une valeur ouvre la liste des individus concernés.
- **Métiers normalisés** : « journalier » et « journalière » comptent ensemble, et le texte d’origine reste conservé.
- **Effectif toujours affiché.** Une moyenne calculée sur 6 personnes doit se voir comme telle.
- **Dates imprécises** : exclues des calculs d’âge par défaut, avec le nombre d’exclus indiqué.
- **Biais signalé** : les ancêtres directs ont tous vécu assez longtemps pour avoir des enfants. Quand le filtre est actif, la longévité affiche cet avertissement et la valeur avec leurs frères et sœurs en comparaison.

### Informations manquantes

Un écran dédié montre en un coup d’œil ce qui manque à chaque personne : une ligne par individu, une colonne par information.

- **Colonnes** : naissance, mariage, décès, lieux, métier, père, mère, acte. Chacune se masque et se trie.
- **Cinq états** : complet, imprécis (« vers 1780 »), manquant, ignoré, sans objet. Ils se distinguent par une icône en plus de la couleur.
- **Filtres combinables** : « sans décès » et « né à Rouen » et « ancêtres directs », par exemple. Un filtre s’enregistre.
- **Sans objet** : pas de décès réclamé pour une personne présumée vivante, ni de mariage ou de métier pour un enfant mort avant 15 ans ou qui a moins de 15 ans aujourd’hui. L’acte n’est pas réclamé non plus pour un enfant vivant de moins de 15 ans.
- **Ignoré** : l’utilisateur écarte une information qui ne se trouvera jamais, comme une date de naissance dont seul le pays est connu. Elle n’est plus signalée ni datée d’une période probable, mais ce qui est connu reste affiché. L’acte d’un événement ignoré n’est plus réclamé non plus. Le choix se fait pour une personne, depuis le tableau ou sa fiche, ou pour plusieurs à la fois. Il se défait et survit à un réimport.
- **Mariage** : « manquant » seulement si une union ou un enfant est connu. Sinon « sans objet », avec la mention « aucune union connue ». Pour plusieurs unions, la colonne affiche l’état le moins complet.
- **Personne sans date** : dans ce tableau, son époque est estimée d’après ses parents, conjoints et enfants. Sans aucun indice, le décès est « manquant ». La règle stricte de présomption de vie reste réservée à la confidentialité.
- **Lieux et acte** : ces deux colonnes portent sur la naissance, le mariage et le décès connus. « Lieux » est complet si chacun a un lieu, « acte » si chacun a une source ou une image. L’état est imprécis si c’est partiel, manquant si aucun n’en a, et sans objet si aucun de ces événements n’est connu.
- **Baptême et inhumation** : acceptés à la place de la naissance et du décès, avec une mention distincte.
- **Période probable** (phase 2) : l’appli déduit où chercher. Un père vivant au mariage de sa fille en 1812 et dit décédé à celui de son fils en 1820 est mort entre les deux.
- **Dans l’arbre** : une pastille sur chaque case signale les lacunes, avec un mode qui les met en évidence.
- **Export** de la liste en CSV (phase 1) et en PDF (phase 5), pour l’emporter aux archives.

### Qualité des données

- Contrôles de cohérence avec seuils réglables et exceptions mémorisées.
- Détection des doublons, puis fusion guidée champ par champ et annulable.
- Une date de décès absente est une lacune, pas une erreur.
- Historique complet : qui a changé quoi, quand, et retour arrière.

### Éditions

Un PDF doit se lire une fois imprimé, sans zoomer. La lisibilité passe avant le nombre de personnes sur une page.

- **Documents** : arbre d’ascendance, de descendance, roue, fiche individuelle ou familiale, liste d’ascendance, statistiques, informations manquantes, livre de branche.
- **Taille de texte garantie** : jamais moins de 8 points sur le papier. Si tout ne tient pas, l’arbre passe sur plusieurs pages au lieu de rétrécir.
- **Découpage intelligent** : 4 ou 5 générations par page, avec des renvois numérotés (« suite page 7 ») et un sommaire.
- **Formats** : A4 et A3 pour imprimer chez soi, A2 à A0 pour une affiche chez un imprimeur.
- **Contenu au choix** : dates, lieux, métiers, photos, numéros Sosa, sources. Les noms longs passent à la ligne et ne sont jamais coupés.
- **Texte et tracés vectoriels** : nets à toute taille, avec un texte sélectionnable et recherchable.
- **Aperçu fidèle** avant export, avec le nombre de pages et la taille réelle du texte.
- **Thèmes** : un sobre, un décoratif et un noir et blanc économe en encre.
- **Filtres respectés** : ancêtres directs, branche, générations et masquage des personnes vivantes.

## Comptes et partage

La connexion se fait avec Google, et le partage se règle arbre par arbre. Un compte sans invitation ne voit rien.

| Droit sur un arbre | Lecteur (par défaut) | Contributeur | Éditeur | Propriétaire |
| --- | --- | --- | --- | --- |
| Consulter | Oui | Oui | Oui | Oui |
| Télécharger le GEDCOM | Oui, désactivable | Oui, désactivable | Oui, désactivable | Oui |
| Proposer un changement | Non | Oui | Oui | Oui |
| Modifier et valider | Non | Non | Oui | Oui |
| Voir les personnes vivantes | Oui, désactivable | Oui, désactivable | Oui, désactivable | Oui |
| Inviter, changer les droits, supprimer | Non | Non | Non | Oui |

- **Invitation** par adresse e-mail, en lecteur sauf choix contraire, avec expiration après 30 jours sans connexion et retrait immédiat de l’accès.
- **Pas d’inscription libre** : seules les adresses invitées peuvent se connecter. Un invité ne crée pas d’arbre.
- **Personnes vivantes** : le propriétaire choisit pour chaque invité si elles sont visibles. Elles le sont par défaut, car il partage surtout avec sa famille. Masquées, elles gardent seulement leur place dans l’arbre. Notes, sources, images et témoins qui parlent d’elles sont retirés aussi, et dans le doute l’information est retirée.
- **Avancé au 22 décembre 2026** : masquage, invitations, lecture et modification arrivent avant la suite de la phase 2. Le contributeur arrive en phase 5, avec la file de validation de la phase 4. Comme l’éditeur, il doit voir les personnes vivantes. Un éditeur modifie les fiches s’il voit les personnes vivantes ; sinon, il choisit seulement la racine et ignore une information introuvable. Importer, renommer, supprimer et partager restent au propriétaire.
- **Pages publiques** : un accueil qui décrit l’appli et une politique de confidentialité, sans aucune donnée d’arbre. Le nom et l’adresse du responsable n’y figurent que si le propriétaire les saisit.
- **Contributeurs** : leurs changements suivent le même circuit de validation que ceux de Claude.
- **Partage d’une branche** : possible à partir d’un individu, avec ses ancêtres, ses descendants ou les deux, sans ouvrir le reste de l’arbre. En lecture seulement. Une information qui cite quelqu’un du reste de l’arbre est retirée.
- **Liens entre arbres** : visibles seulement par les personnes ayant accès aux deux.
- **Contrôle des droits côté serveur**, sur chaque requête. Masquer un bouton ne suffit pas. Ce contrôle existe dès les premières données, avec un propriétaire local tant que la connexion Google n’est pas en place. D’ici là, aucune vraie donnée n’est mise en ligne.
- **Compte Google** : reconnu par son identifiant stable, pas par son adresse e-mail. Un accès de secours existe pour le propriétaire de l’appli : un lien à usage unique, créé par une commande sur le serveur. Le propriétaire réglé sur le serveur peut autoriser d’autres comptes Google dans l’appli. Chacun a ses propres arbres : ni liaison, ni transfert, ni changement de compte dans l’appli. Les autres personnes n’entrent que sur invitation.

### Téléchargement par les invités

Un invité repart avec une copie indépendante, dont il fait ce qu’il veut. Rien de ce qu’il y change ne revient dans l’arbre d’origine.

- **Formats** : GEDCOM 7, GDZ avec médias, et GEDCOM 5.5.1 pour les logiciels qui ne lisent pas la version 7.
- **Contenu** : exactement ce que l’invité a le droit de voir. Une branche partagée donne le fichier de cette branche.
- **Personnes vivantes** : remplacées par une fiche anonyme qui préserve les filiations, sauf autorisation.
- **Notes privées, pistes et brouillons** : jamais incluses.
- **Journal** : qui a téléchargé quel arbre, et quand.

Un fichier téléchargé ne peut plus être repris. Retirer l’accès n’agit que sur la suite.

## Connexion de Claude et validation des changements

Claude se connecte par un serveur MCP intégré à l’appli et écrit dans l’arbre en mode brouillon. Rien n’entre dans l’arbre officiel sans validation humaine. L’appli n’appelle aucune IA elle-même : c’est le Claude de l’utilisateur qui s’y connecte.

| Action de Claude | Droit |
| --- | --- |
| Chercher, lire une fiche, lister les lacunes, interroger les statistiques | Direct |
| Ajouter ou corriger un individu, un événement, une filiation, une source | Brouillon |
| Rédiger une note, une transcription, une piste ou un indice de dossier | Brouillon |
| Retirer une note de l’arbre | Brouillon |
| Modifier ou retirer ses propres brouillons | Direct |
| Valider, importer, supprimer un arbre, changer les droits | Impossible |

### Fonctionnement des brouillons

- **Visibles dans l’arbre** : un ancêtre en brouillon apparaît à sa place, en pointillés. Un bouton masque tous les brouillons.
- **Enchaînables** : Claude peut ajouter un père, puis le père de ce père, sans attendre la première validation.
- **Dépendants** : refuser le père met en attente tout ce qui s’appuie sur lui.
- **Exclus** des statistiques, des exports et de la vue des lecteurs.
- **Regroupés par session**, avec le résumé de ce que Claude a cherché et conclu.

### Garanties

- **Le verrou est dans le serveur**, pas dans une consigne donnée à Claude. Aucun outil MCP n’applique un changement.
- **La validation passe par l’interface web**, avec une session que le jeton de Claude ne peut pas ouvrir.
- **Le jeton est révocable** et limité aux arbres choisis, sans jamais dépasser les droits de la personne qui l’a créé.

### Écran de validation

1. Chaque brouillon montre l’avant et l’après, la justification et la source citée. L’image de l’acte s’affiche à côté quand elle existe.
2. L’utilisateur valide, corrige puis valide, ou refuse avec un motif facultatif.
3. La validation se fait depuis la fiche, depuis l’arbre ou depuis une file d’attente.
4. Une lignée se valide en une fois ou ancêtre par ancêtre.
5. Claude peut lire les refus, pour ne pas réécrire la même chose.
6. Si la donnée a changé entre-temps, le brouillon est périmé et ne peut plus être validé tel quel.
7. Un brouillon sans source est marqué comme hypothèse.
8. Tout changement validé est historisé et annulable.

## Import et export GEDCOM

La référence est FamilySearch GEDCOM 7.0.18. Le 5.5.1 est converti à l’entrée et n’apparaît plus ensuite dans le code.

- **Formats lus** : `.ged` 5.5.1, `.ged` 7.x et `.gdz` (ZIP contenant `gedcom.ged` et les médias). Le type est détecté par le contenu.
- **Encodages lus** : UTF-8, UTF-16 et Windows-1252. L’ANSEL est détecté et refusé avec un message clair, sauf si l’un des fichiers du propriétaire l’utilise.
- **Fichiers attendus** : des exports Filae, à confirmer par l’en-tête de chacun.
- **Médias importés** : affichés en lecture seule dès la phase 1, comme les sources et les citations. Leur ajout et leur modification arrivent en phase 3. Une image absente du fichier est signalée.
- **Formats écrits** : `.ged` 7 et `.gdz`, plus une conversion vers 5.5.1 qui signale ce qui est perdu. Pour un arbre entier ou une branche.
- **Versions** : une 7.x inconnue déclenche un avertissement, jamais un rejet. Le brouillon 7.1 est ignoré.
- **Tags inconnus et extensions** : toujours conservés, listés dans le rapport et réexportés.
- **Dates** : texte d’origine conservé, plus des bornes min et max. `AFT` est une borne basse, exclue des contrôles de cohérence.
- **Dates approchées** : « vers » et « estimé » valent plus ou moins 5 ans, « calculé » plus ou moins 2 ans. Ces marges sont des constantes réglables. Elles servent aux calculs seulement, et le texte d’origine reste affiché.
- **Sécurité ZIP** : chemins sortants bloqués, limites sur la taille décompressée et le nombre de fichiers.

### Réimport

En phases 1 et 2, l’arbre n’est pas modifiable dans l’appli : un réimport le remplace simplement, après confirmation et copie locale de la base. La comparaison ci-dessous arrive en phase 3, avec la saisie.

La racine, les informations ignorées et les identifiants internes survivent à ce remplacement :

- Le rattachement se fait par l’identifiant GEDCOM. Un nom ou une date corrigé ne suffit pas à détacher un réglage.
- Si l’identifiant a changé ou désigne clairement une autre personne, l’appli cherche par nom, dates et famille.
- En cas de doute, elle demande à l’utilisateur. Rien n’est rattaché ni perdu en silence.

À partir de la phase 3 :

1. Le nouveau fichier est comparé à l’arbre en place.
2. Les individus sont rapprochés par identifiant, puis par nom, dates et famille, car les identifiants peuvent changer d’un export à l’autre.
3. Un aperçu montre ajouts, modifications, disparitions et conflits avec les saisies faites dans l’appli.
4. L’utilisateur choisit quoi reprendre. Rien n’est écrit avant.
5. L’état précédent reste restaurable.

## Modèle de données

Une information n’est pas un simple champ : c’est une affirmation, reliée à ses sources et à un niveau de confiance. C’est ce qui permet de garder deux dates contradictoires.

| Famille | Entités | Portée |
| --- | --- | --- |
| Généalogie | Individu, nom, union, filiation, événement, participant | Un arbre |
| Preuve | Source, citation, transcription, média, niveau de confiance | Un arbre |
| Recherche | Piste, registre dépouillé, note | Un arbre |
| Changement | Brouillon, modification, historique | Un arbre, ou deux pour un lien |
| Commun | Lieu, dépôt d’archives, lien « même personne » | Tous les arbres |
| Technique | Arbre, import, fichier d’origine, jeton | Selon l’entité |

Toute donnée d’arbre porte l’identifiant de son arbre. Chaque individu a un identifiant interne stable, distinct de celui du GEDCOM.

Les modifications de l’utilisateur et les brouillons validés passent par le même mécanisme d’écriture, donc par le même historique.

## Contraintes techniques et confidentialité

Un seul projet, un seul conteneur, aucun service payant obligatoire.

- **Stack** : Vue, Hono et SQLite dans un projet unique, en TypeScript strict. Le détail figure dans le tableau ci-dessous.
- **Serveur MCP** : intégré au même serveur, en HTTP.
- **Hébergement** : OVH VPS-1, en Docker via Coolify, en HTTPS, pour que les invités y accèdent sans Tailscale. Une seule instance à la fois, y compris pendant une mise à jour.
- **Sauvegarde** : base, médias et fichiers d’origine dans un même volume, copié chiffré chaque nuit sur le NAS (TrueNAS SCALE), qui vient chercher les copies. La clé publique est sur le VPS, la clé privée dans le gestionnaire de mots de passe du propriétaire. Conservation : 7 copies quotidiennes, 4 hebdomadaires, 12 mensuelles.
- **Copie locale** : faite automatiquement avant chaque migration et chaque réimport, dès les premières données.

| Besoin | Choix | Phase |
| --- | --- | --- |
| Moteur de généalogie | TypeScript pur dans `core/`, exécuté dans le navigateur et sur le serveur | 1 |
| Interface | Vue 3 et Vite, application monopage, Nuxt UI en mode Vue, Tailwind CSS | 1 |
| Serveur | Hono sur Node.js LTS, qui sert aussi l’interface | 1 |
| Base de données | SQLite en mode WAL, better-sqlite3, Drizzle en version stable | 1 |
| Connexion | Better Auth avec Google, sessions en base pour pouvoir les révoquer | 1 |
| Import GEDCOM et GDZ | Parseur maison, exécuté dans un worker | 1 |
| Dessin des arbres | SVG, avec d3-zoom et seulement les cases visibles à l’écran | 1 |
| Tests | Vitest et Playwright, lancés aussi par GitHub Actions | 1 |
| Graphiques | ECharts | 2 |
| Connexion de Claude | SDK MCP officiel en TypeScript | 4 |
| PDF | Typst, confirmé par un essai sur un vrai arbre | 5 |
| Carte | MapLibre | Avancée, pendant la 3 |

### Calculs dans le navigateur

Le navigateur reçoit une version compacte de l’arbre actif et calcule sur place. Le filtre « Ancêtres directs », la recherche, la parenté et les statistiques répondent ainsi sans aller-retour réseau.

- **Droits** : le serveur filtre avant l’envoi. Le navigateur ne reçoit jamais une donnée que l’utilisateur n’a pas le droit de voir.
- **À la demande** : notes, transcriptions, sources et images se chargent à l’ouverture de la fiche.
- **Calculs longs** : dans un web worker, pour ne pas figer l’écran.
- **Même moteur côté serveur** : pour Claude, les exports et les PDF.

Ce que Claude lit quitte le serveur et part chez Anthropic. Les personnes présumées vivantes lui sont donc masquées par défaut, avec un réglage par arbre. Est présumée vivante toute personne sans décès connu, née il y a moins de 100 ans ou impossible à dater. Pour les invités, le choix se fait personne par personne (voir « Comptes et partage »). Le masquage existe depuis le 22 décembre 2026 et servira aussi à Claude en phase 4.

## Rapidité, fiabilité et confort

L’appli doit être plus rapide et plus agréable que Filae au quotidien. Ces objectifs se mesurent sur un arbre de test de 50 000 individus, hébergé sur le VPS. Avant la mise en ligne, ils sont mesurés en local. La recherche dans tous les arbres, faite par le serveur, n’est pas soumise à l’objectif de 50 ms.

| Action, arbre déjà chargé | Objectif à l’écran |
| --- | --- |
| Ouvrir une fiche | Moins de 100 ms, détails compris sous 300 ms |
| Rechercher un individu | Moins de 50 ms par frappe |
| Activer « Ancêtres directs » | Moins de 100 ms |
| Afficher 10 générations d’ascendance | Moins de 300 ms |
| Premier chargement d’un arbre | Moins de 3 s |

- **Navigation continue** : passer d’un parent à un enfant sans recharger la page ni perdre sa position dans l’arbre.
- **Clavier** : recherche globale, saisie d’un acte et validation des brouillons sans la souris.
- **Saisie depuis un acte** : une image, une cote, et toutes les personnes citées se créent ou se relient sur un seul écran.
- **Traitements longs** (import, doublons, export) en arrière-plan, sans bloquer l’interface.
- **Pannes** : surveillance de disponibilité par Uptime Kuma, hébergé sur le NAS, sauvegarde quotidienne et restauration testée.

**Design** : l’interface est moderne, claire et épurée, en thème clair et sombre selon le réglage de l’appareil. Tous les écrans partagent les mêmes couleurs, espacements et composants.

L’usage principal est sur ordinateur. Sur téléphone et tablette, la consultation, la recherche et l’ajout d’une photo d’acte doivent rester confortables. La saisie longue et les graphiques comparés ne sont pas optimisés pour ces écrans.

La reprise des actes existants, environ 100 par arbre, passe par un dépôt de plusieurs images à la fois, à rattacher ensuite aux fiches.

## Phases de réalisation

L’ordre suit trois règles : l’utile au quotidien d’abord, chaque phase utilisable seule, et rien qui dépende d’une phase suivante.

| Phase | Contenu | Pourquoi à ce moment |
| --- | --- | --- |
| 1. Consulter | Connexion Google, arbres multiples, import, fiches, recherche, vue famille, ascendance avec Sosa, filtre « Ancêtres directs », informations manquantes, sauvegardes et mise en ligne. Images et sources importées en lecture seule | Rend les 5 arbres consultables sans Filae, où se font encore les corrections |
| 2. Analyser | Statistiques, métiers normalisés, lien de parenté, roue, descendance, période probable | Fonctionne sur les données importées, sans attendre la saisie |
| Avancé. Partager | Masquage des personnes vivantes, invitations et droits par arbre, accueil public, politique de confidentialité | Demandé par le propriétaire dès la mise en ligne, et réalisé pendant la phase 2 |
| 3. Travailler | Modification complète, historique, photos des personnes, actes et images, citations, transcriptions, export GEDCOM, réimport avec comparaison | L’appli devient l’endroit où les arbres sont tenus à jour |
| Avancé. Carte | Événements par lieu, déplacements animés par branche et par génération, distances en kilomètres | Demandé par le propriétaire pendant la phase 3 |
| 4. Claude en brouillon | Serveur MCP avec personnes vivantes masquées, brouillons dans l’arbre, validation | S’appuie sur la saisie, les sources et l’historique de la phase 3 |
| 5. Montrer | PDF lisibles, contributeurs, téléchargement du GEDCOM | Les arbres sont assez propres pour être partagés |
| 6. Enquêter | Front de recherche, dossiers d’énigme, journal, feuille de route, contrôles, doublons et fusion | Approfondit ce que les informations manquantes couvrent déjà |
| 7. Compléter | Livre de branche, partage d’une branche, copie et liens entre arbres | Agréable, mais rien n’en dépend |

### Critères d’acceptation de la phase 1

- [ ] Deux arbres importés affichent le même nombre d’individus et de familles que leurs fichiers.
- [ ] Importer ou supprimer un arbre ne change aucune donnée de l’autre.
- [ ] Un `.gdz` avec médias s’importe et ses images s’affichent sur les fiches.
- [ ] Réimporter deux fois le même fichier ne crée aucun doublon.
- [ ] Aucun tag n’est perdu : tout tag inconnu est conservé et figure dans le rapport d’import.
- [ ] Un réimport conserve la racine et les informations ignorées.
- [ ] Un ZIP piégé est refusé sans rien écrire.

* [ ] Avec le filtre « Ancêtres directs », l’arbre, la recherche et les informations manquantes s’appuient exactement sur le même ensemble de personnes.
* [ ] Une filiation en boucle dans un fichier ne bloque ni l’import ni l’affichage.
* [ ] Une adresse Google non autorisée ne voit aucune donnée.
* [ ] Les objectifs de rapidité sont tenus sur l’arbre de 50 000 individus.

## Décisions à prendre

Le choix par défaut s’applique tant que rien d’autre n’est décidé.

| Question | Choix par défaut |
| --- | --- |
| Depuis où Claude se connecte-t-il ? | Claude Code avec un jeton personnel, puis claude.ai dans un second temps |
| Claude voit-il les personnes vivantes ? | Non |
| Les invités voient-ils les personnes vivantes ? | Oui, désactivable pour chaque invité (décidé le 22 décembre 2026) |
| Combien d’individus dans le plus gros des 5 arbres ? | Dimensionné pour 20 arbres et 100 000 individus au total, dont 50 000 dans un seul arbre |
| Quel nom de domaine ? | Décidé au lot 7 de la phase 1 |
