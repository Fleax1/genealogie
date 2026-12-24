# Historique des lots

Ce que chaque lot devait faire, ses critères de fin et ce qu'il y a à vérifier à l'écran. À ouvrir seulement pour le lot concerné. L'état actuel est dans `docs/avancement.md`.

## Phases

Phase 1 « Consulter ». Découpage validé le 21 décembre 2026. **Lots 5 et 6 à tester. Lot 7 : l'appli est en ligne, les vérifications avec le propriétaire restent à faire.**

Phase 2 « Analyser », commencée le 22 décembre 2026 à la demande du propriétaire, sans attendre la mise en ligne. Découpage proposé le même jour. **Tous les lots sont faits. Lots 8 à 12 à tester.**

Phase 3 « Travailler », commencée le 22 décembre 2026 : le propriétaire, absent, a demandé d'enchaîner les lots. Découpage fait le même jour, à relire par lui. **Tous les lots sont faits. Lots 13 à 18 et carte à tester.** La carte, prévue en phase 7, a été avancée à la demande du propriétaire, juste après les photos.

Phase 4 « Claude en brouillon », commencée le 23 décembre 2026 : le propriétaire, absent, a demandé d'enchaîner les phases. Découpage fait le même jour, à relire par lui. **Tous les lots sont faits. Lots 19 à 22 à tester.** Rien n'y est payant : Claude vient avec l'abonnement du propriétaire, l'appli n'appelle aucune IA elle-même.

Phase 5 « Montrer », commencée le 23 décembre 2026 : le propriétaire, absent, a demandé d'enchaîner les phases. Découpage fait le même jour, à relire par lui (lots 23 à 27). **Tous les lots sont faits. Lots 23 à 27 à tester.**

Phase 6 « Enquêter », commencée le 23 décembre 2026 : le propriétaire, absent, a demandé d'enchaîner les phases. Découpage fait le même jour, à relire par lui (lots 28 à 33). **Lots 28 à 33 à tester.**

Phase 7 « Compléter », la dernière, commencée le 23 décembre 2026 : le propriétaire a demandé d'enchaîner les phases. Découpage fait le même jour, à relire par lui (lots 34 à 37). La carte animée, prévue ici, est déjà faite. **Tous les lots sont faits. Lots 34 à 37 à tester.** C'est la fin du programme prévu.

Lot « Partage » avancé à la demande du propriétaire, avant la suite de la phase 2. **À tester, dont un essai avec un vrai invité.**

## Lot 1. Squelette, tests, lint, Docker

**Contenu**
- Un projet unique en TypeScript strict, avec `core/`, `server/` et `web/`.
- Hono sert une page Vue 3 (Vite, Nuxt UI, Tailwind) et une route de santé.
- Vitest, Playwright, ESLint et vérification des types, lancés par une seule commande.
- Règle de lint qui interdit Vue, Hono et Drizzle dans `core/`.
- Dockerfile, volume de données, `.env.example`.
- `.gitignore` avec `data/private/` et `.DS_Store`.
- Les mêmes contrôles lancés par GitHub Actions à chaque envoi.

**Critères de fin**
- Un import de Vue, Hono ou Drizzle dans `core/` fait échouer le lint. Un test le prouve.
- L'image Docker se construit, démarre et répond. Un fichier du volume survit à un redémarrage.
- Un test Playwright ouvre la page servie par le conteneur.
- Toutes les dépendances sont en version stable.

**À vérifier par toi**
- La page d'accueil s'ouvre sur ton Mac avec `npm ci` puis `npm start`, sans Docker.
- Un faux fichier posé dans `data/private/` n'apparaît pas dans GitHub Desktop.

## Lot 2. Lecture des GEDCOM et GDZ, compteurs

**Contenu**
- Parseur dans `core/` pour le 5.5.1, le 7.x et le `.gdz`, avec détection par le contenu.
- Conversion du 5.5.1 vers le modèle 7 à l'entrée.
- Encodages UTF-8, UTF-16 et Windows-1252. ANSEL détecté et refusé avec un message clair.
- Dates : texte brut, bornes min et max, calendrier républicain. Marges des dates approchées en constantes réglables. `AFT` donne une borne basse.
- Tags inconnus et extensions conservés et listés.
- Lecture ZIP protégée : chemins sortants, taille décompressée, nombre de fichiers.
- Commande qui affiche uniquement des compteurs : individus, familles, sources, médias, tags inconnus, dates non comprises, liens cassés, boucles. Elle indique aussi le logiciel, la version et l'encodage lus dans l'en-tête.
- Générateur d'arbres fictifs, dont celui de 50 000 individus.

**Critères de fin**
- Les compteurs sont exacts sur des fichiers fictifs dans chaque format.
- Chaque ligne d'un fichier est soit interprétée, soit conservée et comptée dans le rapport.
- Un ZIP piégé est refusé sans rien écrire. Une filiation en boucle est signalée sans blocage.
- Un fichier ANSEL est refusé avec un message qui explique quoi faire.
- Une version 7.x inconnue donne un avertissement, pas un rejet.
- La commande n'affiche aucun nom de personne, aucune date d'événement et aucun lieu.

**À vérifier par toi**
- Dépose tes 5 fichiers dans `data/private/`, lance la commande, et compare les individus et les familles avec ceux de Filae.
- Confirme que l'en-tête de chaque fichier indique bien Filae, et signale tout refus pour ANSEL.
- Transmets les tags inconnus et les dates non comprises, sans donnée personnelle.

## Lot 3. Base, arbres multiples, écran d'import

**Contenu**
- SQLite en mode WAL et migrations Drizzle. Toute donnée d'arbre porte l'identifiant de son arbre.
- Service d'écriture unique : auteur, origine, statut.
- Contrôle d'accès placé dès ce lot sur chaque requête, avec un propriétaire local unique.
- Arbres : créer, renommer, couleur, état (en cours, en pause, archivé), supprimer. L'arbre actif est toujours visible.
- Import en arrière-plan avec progression, rapport et choix de l'individu racine.
- Réimport par remplacement, après confirmation. La racine et les identifiants internes sont rattachés selon la règle du cahier des charges, section « Réimport ». Fichier d'origine et médias conservés.
- Copie locale de la base avant chaque migration et chaque réimport.

**Critères de fin**
- Deux arbres importés affichent les mêmes nombres d'individus et de familles que la commande du lot 2.
- Importer, réimporter ou supprimer un arbre laisse l'autre identique, comparaison de la base à l'appui.
- Réimporter deux fois le même fichier ne crée aucun doublon.
- Au réimport, un nom ou une date corrigé ne détache pas la racine. Un identifiant changé déclenche la recherche par nom, dates et famille, et un cas douteux pose la question. Chaque cas a son test.
- Un import interrompu ou refusé ne laisse aucune trace.
- Une requête sans identifiant d'arbre est impossible ou échoue en test.
- L'import de 50 000 individus ne fige pas l'interface.

**À vérifier par toi**
- Importe deux de tes arbres, compare les compteurs et lis le rapport.
- Réimporte le premier, puis supprime-le : le second ne bouge pas.
- Change d'arbre depuis plusieurs écrans : le nom et la couleur suivent.

## Lot 4. Fiches et recherche

**Contenu**
- Version compacte de l'arbre actif envoyée au navigateur. Les détails se chargent à l'ouverture de la fiche.
- Fiche en lecture seule : noms, événements, professions, parents, unions, enfants, fratrie, témoins, notes, sources et images importées.
- Passage d'une fiche à l'autre sans rechargement.
- Recherche dans l'arbre actif, sans tenir compte des accents ni de la casse, avec recherche phonétique française.
- Accueil d'un arbre : fiche de la racine et compteurs.
- Option « tous les arbres », calculée par le serveur.
- Recherche globale au clavier. Écrans utilisables sur téléphone.

**Critères de fin**
- Les images d'un `.gdz` s'affichent sur les bonnes fiches.
- Une image absente du fichier est signalée sans casser la fiche.
- Sur 50 000 individus, mesuré en local : fiche sous 100 ms, détails sous 300 ms, recherche sous 50 ms par frappe, premier chargement sous 3 s.

**À vérifier par toi**
- Compare une dizaine de fiches que tu connais bien avec Filae, dont une union multiple et une date approximative.
- Cherche un nom avec une orthographe voisine.
- Essaie une fiche et une recherche sur ton téléphone ou en fenêtre étroite.

## Lot 5. Vue famille, ascendance, Sosa, filtre « Ancêtres directs »

Vue famille ajoutée à ce lot par le propriétaire le 22 décembre 2026, et réalisée en premier. Maquette manipulable, famille fictive : https://claude.ai/artifact/XCtz9VeGbZpkyoUqrdkZvh. Concept validé le 22 décembre 2026, à condition que ce soit plus joli une fois intégré.

**Contenu**
- Vue famille, onglet « Famille » : disposition, couleurs et gestes décrits au cahier des charges, « Arbres et analyse ». Générations affichées et collatéraux réglables, mini-carte, accès à la fiche, recentrage sur une autre personne.
- Déplacement et zoom communs à la vue famille et à l'arbre d'ascendance.
- Numérotation Sosa dans `core/`, avec implexe (plusieurs numéros par personne) et arrêt sur les boucles.
- Arbre d'ascendance en SVG, avec zoom et seulement les cases visibles à l'écran.
- Choix et changement de l'individu racine.
- Filtre : fonction unique de `core/`, bouton et raccourci clavier, bandeau avec les effectifs, mémorisation par arbre.
- Affinage : côté paternel, côté maternel, plage de générations.

**Critères de fin**
- Numéros Sosa exacts sur des arbres fictifs avec implexe, filiations multiples et boucle.
- L'arbre et la recherche s'appuient sur le même ensemble de personnes quand le filtre est actif.
- Vue famille : disposition testée avec unions multiples, demi-fratrie, parent inconnu, implexe et boucle. Couleurs de branche testées dans `core/`.
- Glisser, molette, pincement et sélection testés dans Playwright, sans barre de défilement, en taille ordinateur et téléphone.
- Un ancêtre présent sur plusieurs branches compte une fois.
- Sur 50 000 individus, en local : filtre sous 100 ms, 10 générations sous 300 ms.

**À vérifier par toi**
- Parcours la vue famille à la souris puis au doigt, et active ou coupe les couleurs de branche.
- Contrôle une vingtaine de numéros Sosa, dont un implexe si tu en as un.
- Active le filtre, change d'écran, recharge : il reste actif, et chaque arbre garde son réglage.
- Change de racine : l'arbre, les numéros et l'effectif du bandeau suivent.

## Lot 6. Informations manquantes

**Contenu**
- Règles des quatre états dans `core/` : complet, imprécis, manquant, sans objet. Mariage « sans objet » avec la mention « aucune union connue » si ni union ni enfant n'est connu.
- Tableau : une ligne par individu, colonnes masquables et triables, icône en plus de la couleur.
- Baptême et inhumation acceptés, avec une mention distincte.
- Filtres combinables et enregistrés, dont « Ancêtres directs ».
- Marquage manuel « sans objet », conservé au réimport.
- Pastilles sur les cases de l'arbre et mode de mise en évidence.
- Export CSV. Le PDF est en phase 5 et la période probable en phase 2.

**Critères de fin**
- Chaque règle d'état a ses tests, cas limites compris.
- Avec le filtre, l'arbre, la recherche et ce tableau portent exactement sur les mêmes personnes.
- Un marquage manuel survit à un réimport du même fichier.
- Le tableau reste fluide sur 50 000 individus.

**À vérifier par toi**
- Relis l'état de 20 personnes connues, dont un enfant mort jeune, une personne vivante, un adulte sans union connue et un ancêtre sans aucune date.
- Combine « sans décès », une commune et « Ancêtres directs », puis enregistre ce filtre.
- Ouvre le CSV dans ton tableur : les accents sont corrects.

## Lot 7. Connexion Google, sauvegardes, mise en ligne

**Contenu**
- Better Auth avec Google, sessions en base et révocables, compte reconnu par son identifiant stable.
- Liste d'adresses autorisées réduite à celle du propriétaire, sans écran d'invitation. Accès de secours du propriétaire.
- Nom de domaine, puis déploiement sur l'OVH VPS-1 avec Coolify, en HTTPS, avec une seule instance à la fois, y compris pendant une mise à jour.
- Sauvegarde nocturne chiffrée, que le NAS TrueNAS SCALE vient chercher : base, médias et fichiers d'origine. Clé publique sur le VPS, clé privée dans le gestionnaire de mots de passe du propriétaire.
- Procédure de restauration, alerte si une sauvegarde échoue, surveillance par Uptime Kuma sur le NAS.

**Critères de fin**
- Une adresse non autorisée ne reçoit aucune donnée, sur chaque route de l'API et sur les images.
- En production, l'application refuse de démarrer si la connexion n'est pas configurée.
- Une session révoquée perd l'accès aussitôt.
- Une restauration complète sur une machine vide redonne les mêmes compteurs.
- Les objectifs de rapidité sont mesurés sur le VPS avec 50 000 individus.
- Tous les critères d'acceptation de la phase 1 sont cochés.

**À vérifier par toi**
- Connecte-toi avec ton compte, puis avec un autre compte Google : le second ne voit rien.
- Teste l'accès de secours.
- Constate la sauvegarde sur le NAS le lendemain et fais une restauration avec ta clé privée.

**Reste à faire, avec le propriétaire**
- Suivre la suite de `docs/mise-en-ligne.md` : vérifications, NAS, Uptime Kuma.
- Mesurer la rapidité sur le VPS avec `npm run test:online`.
- Faire une vraie restauration depuis le NAS avec la clé privée.
- Cocher les critères d'acceptation de la phase 1.

## Lot 8. Lien de parenté

**Contenu**
- Calcul dans `core/` : tous les chemins de sang entre deux personnes, du plus proche au plus lointain, avec demi-parenté, degré civil et degré canonique.
- À défaut de lien de sang, lien par un seul mariage, annoncé comme tel.
- Phrase en français, avec les ancêtres communs. Filiations possibles et adoptions signalées.
- Page « Lien de parenté » avec le schéma des deux lignées. Bouton « Lien avec… » sur chaque fiche et dans les deux arbres, où l'on touche une seconde personne.
- Lien avec la racine affiché d'office sur chaque fiche.
- L'export du schéma en PDF attend la phase 5, avec les autres PDF. Les brouillons n'existent qu'en phase 4.

**Critères de fin**
- Termes, degrés, liens multiples, demi-parenté, adoption, alliance, implexe et boucle ont leurs tests.
- Le résultat est le même avec ou sans le filtre « Ancêtres directs ».
- Sur 50 000 individus, une fiche reste sous 100 ms avec son lien à la racine.

**À vérifier par toi**
- Ouvre la fiche d'un cousin, d'un oncle et d'un ancêtre : le lien avec la racine est juste.
- Depuis la vue famille, choisis quelqu'un, « Lien avec… », puis une autre personne.
- Essaie un beau-frère, et deux personnes liées de plusieurs façons si tu en connais.

## Lot 9. Descendance et roue

**Contenu**
- Descendance dans `core/`, avec les numéros d'Aboville, les conjoints, l'arrêt sur les boucles et une seule fois la descendance de cousins mariés.
- Onglet « Descendance », dans la disposition et avec les gestes de la vue famille. Départ d'une personne choisie, sinon du plus lointain ancêtre de la racine en remontant de père en père.
- Roue d'ascendance, dans l'onglet « Ascendance », avec un choix « Arbre » ou « Roue ». Dix générations au plus, parents inconnus en pointillé.
- Filtre « Ancêtres directs », couleurs de branche, lacunes, lien de parenté et fiche accessibles depuis les deux dessins.
- Arbre mixte : pas de nouvel écran. La vue famille montre déjà jusqu'à 5 générations au-dessus et 4 en dessous.

**Critères de fin**
- Numéros d'Aboville exacts avec unions multiples, enfants dans le désordre, dates absentes, adoption, implexe et boucle.
- Roue : angles, parents inconnus, implexe, boucle et filtre testés dans `core/`.
- Aucune barre de défilement, en taille ordinateur et téléphone. Molette et pincement testés sur la roue.
- Roue de 10 générations complètes et descendance de 3 279 personnes en moins de 300 ms, en local.

**À vérifier par toi**
- Ouvre « Descendance » : l'ordre des enfants et les numéros sont justes. Touche « Sosa 1 » pour te retrouver.
- Pars d'une autre personne avec le bouton à son nom, ou avec « Sa descendance » depuis une carte.
- Dans « Ascendance », passe à la roue : le père est à gauche, la mère à droite. Zoome, puis touche un secteur.

## Lot Partage. Personnes vivantes, invitations, pages publiques

**Contenu**
- Masquage des personnes présumées vivantes par le serveur, au choix pour chaque invité. Affichées par défaut.
- Page « Partager » d'un arbre : invitation par adresse, lecture ou modification, message à copier, changement et retrait immédiats.
- Écrans d'un invité : ce qu'il ne peut pas faire n'est pas proposé, et le serveur le refuse.
- Plusieurs comptes Google autorisés, chacun avec ses arbres (`OWNER_EMAIL`).
- « Mon compte » : appareils connectés, comptes autorisés, contact public. Un invité peut y supprimer son accès.
- Accueil public et politique de confidentialité (`/confidentialite`).

**Critères de fin**
- Aucune réponse du serveur ne laisse passer un mot d'une personne masquée : arbre, fiches, racine, recherche, images. Le même test, fait par le propriétaire, trouve bien ces mots.
- Chaque route d'un arbre est essayée avec chaque droit. Une route ajoutée plus tard est fermée aux invités tant qu'elle n'est pas dans la liste.
- Un accès retiré ou un réglage changé agit à la demande suivante.
- Deux comptes autorisés ne voient rien l'un de l'autre, sur chaque route. Deux comptes reliés par une version précédente sont séparés, et les arbres restent au premier.
- La migration garde le compte du propriétaire, ses sessions et ses arbres, après une copie de la base.

**À vérifier par toi**
- Autorise ton adresse personnelle dans « Mon compte », puis connecte-toi avec : l'espace est vide.
- Invite une adresse Google que tu contrôles, ouvre l'arbre avec elle en navigation privée, coupe « Personnes vivantes visibles » et recharge.
- Retire l'accès : l'arbre disparaît au rechargement.
- Lis la politique de confidentialité et choisis le contact à y afficher.

**Reste à essayer avec un vrai invité**
- La connexion d'une personne absente de la liste des testeurs de Google, l'appli étant en mode « Testing ». La documentation de Google dit que c'est possible, car l'appli ne demande que le nom, l'adresse et le profil. Les tests remplacent Google : ils ne le prouvent pas.

## Lot 10. Métiers et premières statistiques

**Contenu**
- Regroupement des métiers dans `core/statistics/jobs.ts` : féminin, pluriel, accents et précisions (« chez… », « à Testigny »). Le texte du fichier reste inchangé et visible.
- Onglet « Statistiques », avec deux thèmes : métiers et âges.
- Métiers : les plus fréquents, par siècle, par commune, de parent à enfant, et au fil d'une lignée.
- Âges : au décès, au premier mariage, à la première naissance, et écart entre conjoints. Médiane, moyenne, effectif, tranches et détail par siècle.
- Filtres par sexe, siècle de naissance et commune, en plus de « Ancêtres directs » avec ses côtés et ses générations.
- Chaque nombre ouvre la liste des personnes, avec le lien vers leur fiche.
- Tous les métiers d'une personne sont envoyés au navigateur, avec leur date et leur lieu. Aucune migration : ils étaient déjà en base.

**Critères de fin**
- Regroupement, dates imprécises ou contradictoires, adoption, remariage, calendriers et boucle ont leurs tests dans `core/`.
- Une personne masquée n'entre dans aucun nombre, aucune liste ni aucune infobulle.
- Aucun débordement sur téléphone. Sur 50 000 individus, l'écran s'ouvre en moins de 1,5 s en local.

**À vérifier par toi**
- Ouvre « Statistiques » : les métiers regroupés sont-ils les bons ? Le bouton en haut à droite du cadre montre les textes d'origine.
- Touche une barre ou une case, ouvre une fiche, puis « Retour aux statistiques ».
- Dans « Âges », regarde les personnes « Non comptées », puis active « Compter les dates imprécises ».

## Lot 11. Toutes les statistiques

**Contenu**
- Cinq thèmes de plus dans l'onglet « Statistiques » : familles, lieux, noms, calendrier et recherche.
- Familles : enfants par couple, intervalle entre naissances, mortalité des enfants, veuvages et remariages.
- Lieux : communes de naissance, naissances des deux conjoints, mobilité par génération.
- Noms : patronymes, prénoms, prénoms par siècle, prénoms transmis par un parent ou un grand-parent.
- Calendrier : naissances, mariages et décès par mois.
- Recherche : complétude par génération, faits auxquels le fichier attache une source.
- Âge au décès : les ancêtres directs, leurs frères et sœurs, puis tous ensemble, quand le filtre est actif.
- « Comparer » : une sélection B, avec ses propres réglages, à côté de celle de l'écran.
- Reportés, faute de données : actes trouvés par mois (phase 6), part de faits prouvés avec un niveau de confiance (phase 3).

**Critères de fin**
- Chaque calcul a ses tests dans `core/`, avec dates imprécises, adoption, personne masquée et proche écarté par le filtre.
- Un nombre et sa liste viennent du même objet : ils ne peuvent pas se contredire.
- Aucun débordement sur téléphone, comparaison comprise. Sur 50 000 individus, chaque thème s'ouvre en moins de 1,5 s en local.

**À vérifier par toi**
- Parcours les cinq nouveaux thèmes et ouvre quelques nombres : les personnes sont-elles les bonnes ?
- Dans « Âges », active « Ancêtres directs » : le tableau compare avec leurs frères et sœurs.
- Touche « Comparer », puis choisis par exemple « Côté paternel » en face de tout l'arbre.

## Lot 12. Période probable

**Contenu**
- Période probable d'une naissance, d'un mariage ou d'un décès manquant ou imprécis, déduite des dates des proches et des propres actes de la personne.
- Onglet « Lacunes » : la période sous l'état, et les deux indices qui la bornent en touchant la case. Colonnes ajoutées à la fin de l'export CSV.
- Fiche : cadre « Périodes probables », avec les mêmes indices et un lien vers chaque proche cité.
- Recensements, résidences et présences comme témoin, parrain ou officiant sont envoyés au navigateur avec leur date. Aucune migration : ils étaient déjà en base.

**Critères de fin**
- L'exemple du cahier des charges, 1812 et 1820, a son test, dans `core/` et à l'écran.
- Chaque règle a ses tests, avec baptême, père mort avant la naissance, adoption, filiation incertaine, remariage, dates contradictoires et boucle.
- Rien n'est annoncé pour une personne présumée vivante, masquée, ou dont l'information est ignorée. Un invité qui ne voit pas les vivants ne reçoit pas la date d'un acte où un défunt était leur témoin.

**À vérifier par toi**
- Dans « Lacunes », lis quelques périodes sous « Manquant », puis touche une case : les deux indices sont-ils justes ?
- Ouvre la fiche d'une personne dont le décès est noté « avant… » : la période a maintenant un début.
- Exporte en CSV : les périodes sont dans les dernières colonnes.

## Lot 13. Modifier une fiche, historique

**Contenu**
- Sur une fiche : noms, surnom, autres noms, sexe, notes, événements, métiers et résidences, ceux des unions compris. Ajouter, corriger, supprimer.
- Date saisie en français, « vers 1780 » ou « 14 brumaire an IX », avec ce que l'appli a compris affiché dessous. Une date non comprise est gardée en toutes lettres.
- Historique par arbre et par personne : qui, quand, avant et après. Chaque changement s'annule, et l'annulation aussi.
- Un invité « Modification » qui voit les personnes vivantes peut faire la même chose.
- Avant un réimport, l'appli dit combien de fiches ont été modifiées. Elles sont gardées depuis le lot 18.

**Critères de fin**
- Ce que le formulaire ne montre pas (sources, images, témoins, tags inconnus) reste intact après une modification.
- Annuler redonne la fiche d'avant, à l'identique, dans toutes les tables.
- Deux personnes qui modifient la même fiche ne s'effacent pas : la seconde est prévenue.
- Un invité en lecture, ou qui ne voit pas les personnes vivantes, ne modifie rien et ne lit pas l'historique.
- Lacunes, statistiques, recherche et arbres suivent aussitôt.

**À vérifier par toi**
- Sur une fiche, touche le crayon d'un événement, change la date et enregistre : la fiche et l'arbre suivent.
- Ajoute un métier, puis annule depuis le message ou depuis « Historique ».
- Écris une date à ta façon, et lis ce que l'appli a compris.

## Lot 14. Ajouter et relier des proches

**Contenu**
- Vue famille : toucher « Père inconnu », « Mère inconnue » ou « Conjoint inconnu » ouvre la saisie de cette personne, déjà reliée (demande du propriétaire).
- Depuis une fiche, ou depuis la personne choisie dans la vue famille : « Ajouter un proche » (père, mère, conjoint, enfant, frère ou sœur), nouveau ou déjà dans l'arbre.
- Filiation de naissance, enfant reconnu, adoption ou incertaine. « Modifier les liens » change cette nature et détache deux personnes.
- « Supprimer la fiche » sur la page d'une personne. « Commencer sans fichier » dans un arbre vide.
- Tout passe par l'historique et s'annule, y compris une fiche ajoutée ou supprimée.

**Critères de fin**
- Un lien est écrit des deux côtés, comme le demande la norme, et se lit comme après un import du même contenu.
- Annuler un ajout, un lien, un détachement ou une suppression redonne la base à l'identique, informations ignorées comprises.
- Personne ne devient son propre ancêtre, et une famille n'a pas plus de deux parents.
- Une personne supprimée reste citée en toutes lettres là où elle était témoin, sans révéler le nom d'une personne vivante.
- Une personne d'un autre arbre ne peut pas être reliée. Un invité a les mêmes droits que pour modifier une fiche.

**À vérifier par toi**
- Dans la vue famille, touche « Père inconnu » : saisis-le, il prend sa place. Le message permet d'annuler.
- Sur une fiche, ajoute un conjoint avec la date du mariage, puis un enfant de cette union.
- « Modifier les liens » : change une filiation, détache quelqu'un, puis annule depuis « Historique ».
- Crée un arbre d'essai et choisis « Commencer sans fichier ».

## Lot 15. Photos et portrait

**Contenu**
- Ajouter des photos à une personne, les légender, les retirer, en choisir une comme portrait (demande du propriétaire).
- Le portrait se cadre dans un rond. Il remplace les initiales dans tous les arbres et suit le masquage des personnes vivantes.
- Utilisable au téléphone. Les photos entrent dans les sauvegardes et survivent à un réimport.

**Critères de fin**
- Ajouter, légender, retirer une photo ou changer de portrait s'annule depuis l'historique. Annuler la suppression d'une fiche rend aussi ses photos et son portrait.
- Un invité qui ne voit pas les personnes vivantes ne reçoit ni leurs photos ni leur portrait, même en demandant l'image directement.
- Une photo enregistrée ne contient plus le lieu ni l'appareil notés par le téléphone.
- Une sauvegarde restaurée contient les photos et les portraits.

**À vérifier par toi**
- Sur une fiche, « Ajouter une photo » : choisis-en une, écris une légende, puis cadre le visage.
- Ouvre la vue famille et l'ascendance : le portrait a remplacé les initiales.
- Sur ton téléphone, ajoute une photo prise avec l'appareil.
- Les trois points sur une photo : change la légende, retire-la, puis annule depuis le message.

## Lot Carte. Événements, déplacements, distances

Avancé de la phase 7 à la demande du propriétaire : « pas une première version simple, une version complète ».

**Contenu**
- Onglet « Carte » : naissances, mariages, décès, métiers et résidences par lieu, avec les personnes derrière chaque point. Filtre par sorte et par période.
- « Déplacements » : de l'ancêtre le plus lointain à la racine, génération par génération, une couleur par branche. Lecture, pause, vitesse, avancée à la main.
- « Voir sur la carte », depuis une fiche : le parcours d'une personne, étape par étape.
- Lieux vagues montrés comme approximatifs. Tout lieu peut être placé à la main.
- Statistiques, thème « Lieux » : distances en kilomètres entre conjoints et avec les parents.

**Critères de fin**
- Aucun lieu n'est envoyé hors de l'appli, et rien n'est payant.
- Un invité qui ne voit pas les personnes vivantes ne reçoit ni leurs événements ni leurs lieux.
- Un lieu non reconnu ou approximatif est toujours signalé, et n'entre dans aucune distance.
- Une position choisie à la main survit à un réimport.

**À vérifier par toi**
- Ouvre l'onglet « Carte » et touche un point : ses événements s'affichent.
- Bouton « Lieux » : regarde les non placés et les approximatifs, et places-en un.
- « Déplacements », puis lecture. Éteins une branche dans la légende.
- Depuis une fiche, « Voir sur la carte ».
- Statistiques, thème « Lieux » : les deux cadres de distance.

## Lot 16. Actes, sources et transcriptions

**Contenu**
- Citer un acte pour chaque information : dépôt, cote, registre, vue, lien, images, transcription, niveau de confiance.
- Saisir un acte sur un seul écran, l'image à côté, avec les personnes citées, reliées à une fiche, créées ou seulement nommées, et « vivant » ou « décédé » pour chaque parent cité. La période probable s'en sert.
- Déposer plusieurs images d'actes à la fois, à rattacher ensuite.
- Deux dates qui se contredisent restent côte à côte, avec leurs sources. On choisit celle que l'on préfère.

**Critères de fin**
- Un acte de décès avec ses parents et un témoin se saisit sans souris.
- Un parent cité « décédé » borne son décès dans les périodes probables, sans que son décès soit inventé.
- Une saisie entière s'annule d'un coup, personnes créées et images comprises.
- Un invité qui ne voit pas les personnes vivantes ne reçoit ni les actes, ni les images, ni les noms cités.
- Un réimport ne perd aucun acte saisi dans l'appli.

**À vérifier par toi**
- Accueil de l'arbre, « Actes et sources » : dépose deux images d'un coup.
- Ouvre l'une d'elles, « Saisir ce qu'il contient » : choisis la personne, dis si chaque parent est vivant ou décédé, puis enregistre.
- Ouvre la fiche du parent décédé : sa période probable a changé.
- Saisis une date différente de celle de la fiche : les deux restent, « Préférer cette version » choisit.
- Refais une saisie sur ton téléphone.
- Ouvre un acte et glisse l'image à la souris ou au doigt. Molette, pincement ou double clic pour zoomer (retour du 23 décembre 2026).

## Lot 17. Export GEDCOM

**Contenu**
- « Exporter » depuis l'accueil de l'arbre, pour son propriétaire seulement. Trois fichiers : GDZ avec les images, GEDCOM 7 seul, GEDCOM 5.5.1 seul.
- Tout l'arbre, une personne et ses ancêtres, ou une personne et ses descendants avec leurs conjoints. Le nombre de personnes d'une branche s'affiche avant de préparer le fichier.
- Le fichier se prépare en arrière-plan. L'appli affiche ensuite les nombres, la taille, ce qui manque et ce qui est écrit autrement, puis propose le téléchargement.

**Critères de fin**
- Un GDZ réimporté dans un nouvel arbre redonne le même arbre : fiches, liens, images, photos, portraits, actes, racine, informations ignorées et lieux placés à la main.

**À vérifier par toi**
- Exporter un arbre en GDZ, l'importer dans un nouvel arbre, et comparer les nombres, une photo, un portrait et un acte.
- Exporter en 5.5.1, lire la liste de ce qui change, et ouvrir le fichier dans un autre logiciel.
- Exporter les ancêtres d'une personne.
- La même chose sur téléphone.

## Lot 18. Réimport avec comparaison

**Contenu**
- « Mettre à jour avec un fichier », depuis l'accueil de l'arbre. Le nouveau fichier est comparé à l'arbre et au fichier précédent : ce que seul le fichier a changé est repris, ce que seule l'appli a changé est gardé.
- L'écran montre quatre listes avant d'enregistrer : à départager, modifié dans le fichier, nouveau, absent. Un choix par ligne, ou pour toute une liste.
- Si l'appli n'est pas sûre de reconnaître une personne, elle demande d'abord qui est qui, puis refait la comparaison.
- « Revenir à l'état d'avant » : l'arbre d'avant le dernier import, avec ses images et son historique.
- Un fichier exporté par l'appli se réimporte dans le même arbre sans rien doubler.

**Critères de fin**
- Réimporter le fichier en place ne change rien à un arbre modifié : fiches, liens, actes, photos, portraits.
- Rien n'est écrit avant la confirmation. Une copie de la base est faite juste avant.
- Le retour redonne l'arbre à l'identique, dans toutes les tables et tous les fichiers.

**À vérifier par toi**
- Modifie une date dans l'appli, puis réimporte ton fichier d'origine : ta date reste.
- Corrige la même date autrement dans ton logiciel et réimporte : l'appli te demande laquelle garder.
- Ajoute une personne dans ton logiciel et réimporte : elle est dans « Nouveau dans le fichier ».
- Reviens à l'état d'avant, puis regarde l'arbre.
- Regarde l'écran de comparaison sur ton téléphone.

## Lot 19. Connecter Claude, en lecture seule

**Contenu**
- Page « Connecter Claude », depuis l'accueil d'un arbre ou « Mon compte ». Un nom, les arbres choisis, et l'appli donne une commande à coller dans un terminal où Claude Code est installé.
- Claude peut lister les arbres ouverts, chercher des personnes, lire une fiche avec ses sources et transcriptions, lister ce qui manque et où le chercher, lire une ascendance, trouver un lien de parenté et lire les statistiques.
- Les personnes vivantes sont masquées pour lui. Un réglage par arbre permet de les montrer.
- Une connexion se change ou se coupe à tout moment, avec effet immédiat. L'appli dit quand elle a servi pour la dernière fois.

**Critères de fin**
- Aucun outil ne modifie quoi que ce soit : la base est identique avant et après.
- Le jeton n'ouvre que les arbres choisis, et aucune autre route de l'appli. La session d'un navigateur n'ouvre pas la porte de Claude.
- Aucune réponse ne cite une personne vivante quand elles sont masquées.

**À vérifier par toi**
- Dans un arbre, clique sur « Connecter Claude », crée la connexion et colle la commande dans un terminal.
- Lance Claude Code et demande « Quels sont mes arbres ? », puis « Quels ancêtres directs n'ont pas de date de décès, et où chercher ? ».
- Demande-lui une personne vivante de l'arbre : il ne doit pas la trouver.
- Coupe la connexion, puis repose une question : Claude ne doit plus avoir accès.

## Lot 20. Propositions de Claude et file de validation

**Contenu**
- Claude propose une personne, un événement, une filiation, une source, une note ou une transcription. Rien n'entre dans l'arbre officiel.
- Chaque proposition montre l'avant et l'après, sa justification et sa source. Elles sont groupées par séance, avec un résumé.
- Tu valides, tu corriges ou tu refuses avec un motif, que Claude peut relire. Il peut corriger ou retirer ses propres propositions.
- Une proposition devenue fausse, car la fiche a changé, est signalée. Une proposition qui dépend d'une autre le dit.
- Une validation figure dans l'historique et s'annule.

**Critères de fin**
- Aucun outil de Claude ne change l'arbre : ses fiches, son historique et ses liens sont identiques avant et après. Son jeton n'ouvre aucune route de validation.
- Une personne masquée ne se vise pas, et aucune réponse ne la nomme. Une connexion qui la masque ne lit pas une séance faite en la voyant.
- Une lignée se valide en une fois ou ancêtre par ancêtre. Refuser un père met en attente ce qui s'appuie dessus.
- Une proposition périmée ne passe pas telle quelle. Deux propositions contradictoires ne passent pas ensemble : rien n'est alors écrit.
- Les propositions survivent à un réimport. Un retour en arrière remet en attente celles validées depuis.

**À vérifier par toi**
- Dans Claude Code, avec la connexion du lot 19 : « Cherche ce qui manque aux parents de telle personne et propose-le dans l'arbre. » L'arbre ne doit pas changer.
- Sur l'accueil de l'arbre, ouvre « Voir les propositions ». Valide, corrige et refuse avec un motif.
- Demande à Claude de relire ses propositions : il doit retrouver ton motif.
- Dans l'historique, annule une validation : elle revient dans la file.
- Sur ordinateur, essaie les touches ↓, ↑, V, C et R.

**Choix par défaut, faciles à changer**
- Une connexion déjà créée au lot 19 peut maintenant proposer, sans rien refaire. Elle ne peut toujours rien modifier.
- Claude ne propose pas de suppression, ni de détacher un lien. Il propose l'ajout d'une filiation incertaine, ou de changer la nature d'une filiation connue.
- Les propositions citent tout le monde : seuls le propriétaire et un éditeur qui voit les personnes vivantes les lisent et les tranchent.
- Une proposition validée fait un changement d'historique. Une lignée en fait donc plusieurs, qui s'annulent du plus récent au plus ancien.
- 300 propositions en attente par arbre, 40 qui s'enchaînent, et les 100 dernières tranchées à l'écran.
- Une proposition refusée peut être remise à valider. Une proposition retirée par Claude, non.

### Suite : l'acte joint à la proposition

Demandée par le propriétaire le 23 décembre 2026 : Claude joint l'acte, le propriétaire le lit avant de décider, et le fichier n'entre dans l'arbre, avec sa source, qu'à la validation.

- Claude donne l'adresse directe de l'image : l'application la télécharge. Ou il envoie un fichier de son espace de travail à une adresse qui ne sert qu'une fois, pendant 15 minutes.
- L'image ou le PDF se lit à côté de la source, et à côté de chaque proposition qui la cite.
- Sans image, la carte le dit, avec le lien et la transcription entière. « Ajouter l'image » permet de la joindre soi-même.
- JPEG, PNG, WebP et PDF, 20 Mo et 6 fichiers par source au plus.

**Ce qui reste impossible**
- L'envoi direct de fichiers de Claude vers une application est réservé aux connecteurs du catalogue d'Anthropic (claude.com/docs/connectors/building/files, lu le 23 décembre 2026). Un connecteur ajouté par son adresse n'y a pas droit.
- L'envoi depuis l'espace de travail de Claude demande d'autoriser le domaine de l'application dans les réglages de Claude. Des utilisateurs signalent que ce réglage ne marche pas toujours.
- Un site qui demande un compte, bloque les robots ou découpe ses images en morceaux ne donne pas de fichier.

**À vérifier par toi**
- Demande à Claude une source dont l'image est en ligne, sur Gallica par exemple. L'acte doit être visible dans « Propositions », et absent de « Actes et sources ».
- Valide : l'acte entre dans l'arbre avec son image.
- Sur une proposition sans image, essaie « Ajouter l'image ».

### Suite : une proposition tranchée quitte la liste

Signalé par le propriétaire le 23 décembre 2026. Deux causes reproduites :

- la proposition ne partait qu'après une relecture de la liste : si celle-ci tardait ou échouait, elle restait affichée, déjà validée. Elle part maintenant dès la réponse du serveur, sur la page et dans la fenêtre de l'arbre ;
- Claude pouvait proposer deux fois exactement la même chose, et le double prenait la place de la première. Il retrouve maintenant sa proposition en attente. Des doubles déjà en attente se valident ensemble, et une seule fiche entre dans l'arbre.

Une même proposition ne pouvait déjà pas entrer deux fois : le serveur refuse la seconde validation, et un test le vérifie. Deux enfants sans prénom restent deux propositions.

### Suite : relire une par une

Demandée par le propriétaire le 23 décembre 2026 : une longue liste à faire défiler le perdait.

- Une seule proposition à l'écran, l'acte à côté. Sur un téléphone, « Proposition » et « Acte » se lisent chacun leur tour.
- « Refuser », « Corriger », « Passer » et « Valider » restent en bas, toujours à la même place. Chaque décision amène la suivante. Au clavier : R, C, V, et les flèches gauche et droite.
- « 3 sur 15 » dit où l'on en est. « Passer » garde la proposition pour la fin, avec ce qui s'appuie dessus.
- Une source se lit d'abord, puis aussitôt ce qu'elle prouve (`reviewOrder` dans `core/proposals/proposals.ts`).
- « Voir la liste » montre tout ce qui attend, le résumé de chaque séance, et permet de valider une séance entière.
- Refuser une source propose de refuser aussi ce qui s'appuie dessus : coché au départ, car rien de cela ne pourrait plus être validé.
- Un proche garde sa liste, et « Déjà tranchées » ne change pas.

**À vérifier par toi**
- Ouvre « Propositions » : valide, refuse, passe. La suivante doit arriver sans défiler.
- Clique sur « Annuler » juste après une validation : la proposition revient, à la fin.

## Lot 21. Brouillons dans l'arbre

**Contenu**
- Les propositions s'affichent en pointillés dans les arbres dessinés et sur les fiches, avec un bouton pour les masquer.
- Elles se valident depuis l'arbre ou la fiche, une par une ou toute une lignée.
- Elles restent hors des statistiques, des exports et de la vue des lecteurs.
- Le lien de parenté signale un chemin qui passe par une proposition, et donne aussi la réponse sans elle.

**Critères de fin**
- L'arbre officiel, ses chiffres et la recherche sont identiques avec ou sans brouillons.
- Un lecteur ne reçoit aucun brouillon : le serveur refuse sa demande.
- Une proposition périmée, bloquée ou qui en contredit une plus ancienne n'est pas dessinée. Elle reste signalée sur la fiche concernée ou dans la file.
- Un brouillon ne prend jamais la place d'une filiation officielle, et ne change le numéro de personne.

**À vérifier par toi**
- Demande à Claude, dans Claude Code, de proposer un père puis un grand-père. Ouvre la vue famille : ils sont à leur place, en pointillés violets.
- Touche le père, puis « Voir la proposition ». Valide toute la lignée : les pointillés disparaissent.
- Le bouton « Propositions », au-dessus de l'arbre, masque tout. Regarde aussi l'ascendance, la roue et la descendance.
- Sur la fiche de l'enfant, l'encadré en pointillés liste ce que Claude propose.

**Choix par défaut, faciles à changer**
- Les propositions sont visibles au départ. Le bouton vaut pour tous les arbres et toutes les fiches, sur cet appareil.
- Une date, un nom ou une note proposés ne remplacent rien sur la carte : une pastille violette donne leur nombre.
- Dans la descendance, un enfant proposé porte une lettre (1.A) : les autres gardent leur numéro.
- Une personne proposée n'a ni fiche, ni recherche, ni page à elle. On ne centre pas l'arbre sur elle.
- Quand deux propositions veulent la même place, la plus ancienne est dessinée.

## Lot 22. Connexion depuis claude.ai

**Contenu**
- La même connexion depuis claude.ai et son application mobile, sans terminal. claude.ai demande une vraie page d'autorisation (OAuth) : le jeton du lot 19 ne suffit pas.
- La page « Connecter Claude » donne une adresse à coller dans claude.ai. Au retour, une page de l'appli demande quels arbres ouvrir, et on accepte ou on refuse.
- Mêmes garanties : arbres choisis, personnes vivantes masquées, coupure immédiate.

**Critères de fin**
- Rien n'est ouvert sans un clic du propriétaire, connecté à l'appli. Un invité ne peut pas accepter.
- La réponse ne part que vers claude.ai. Un code sert une fois, pendant cinq minutes, et seulement à qui l'a demandé.
- Un jeton n'ouvre que la porte de Claude. Une copie d'un jeton déjà renouvelé coupe toute la connexion.
- Le client officiel du protocole va de la seule adresse aux réponses, en test. **Pas encore essayé avec le vrai claude.ai** : il faut le compte du propriétaire.

**À vérifier par toi**
- Ouvre « Connecter Claude », copie l'adresse, puis sur claude.ai : Personnaliser, Connecteurs, ajouter un connecteur personnalisé. Colle l'adresse et connecte-toi.
- Choisis un arbre et autorise. Demande ensuite à Claude « Quels sont mes arbres ? », sur l'ordinateur puis sur le téléphone.
- Demande-lui une personne vivante : il ne doit pas la trouver.
- Coupe la connexion « claude.ai » dans l'appli, puis repose une question : Claude ne doit plus avoir accès.

**Choix par défaut, faciles à changer**
- Seul claude.ai peut demander l'accès ainsi, avec son application mobile et Claude Desktop, qui passent par la même adresse. Claude Code garde sa commande du lot 19.
- La connexion dure un an, comme au lot 19, et compte dans la limite de dix.
- S'il n'y a qu'un arbre, il est coché d'avance. Les personnes vivantes restent masquées.

D'après l'aide d'Anthropic, lue le 23 décembre 2026, les connecteurs personnalisés marchent avec tous les abonnements. Un compte gratuit en accepte un seul.

Les pistes et les dossiers d'énigme restent en phase 6, les contributeurs en phase 5.

## Lot 23. Téléchargement de l'arbre par les invités

Premier de la phase 5, car il complète le partage et l'export déjà en ligne.

**Contenu**
- Un invité télécharge l'arbre en GDZ, GEDCOM 7 ou 5.5.1, en entier ou par branche, si le propriétaire l'autorise.
- Page « Partager » : un interrupteur par invité, et la liste des fichiers téléchargés, avec qui, quand et quoi.
- Le fichier contient ce que l'invité voit dans l'appli. Sans le droit de voir les personnes vivantes, elles deviennent des fiches anonymes qui gardent les filiations.

**Critères de fin**
- Dans les trois formats, aucun mot du fichier ne parle d'une personne masquée. Le même contrôle trouve bien ces mots dans celui du propriétaire.
- Le fichier relu redonne l'arbre que l'invité avait à l'écran.
- Couper le téléchargement, masquer les personnes vivantes ou retirer l'accès ferme aussitôt un fichier déjà prêt.

**À vérifier par toi**
- Dans « Partager », le téléchargement est coupé pour les invitations déjà faites. Autorise-le pour un invité que tu contrôles.
- Avec ce compte, ouvre l'arbre, « Télécharger l'arbre », et prends un GDZ.
- Masque les personnes vivantes pour lui, recommence, et cherche dans le fichier le nom d'une personne vivante : il n'y est pas.
- Reviens sur « Partager » : les téléchargements sont listés.

## Lot 24. Proches qui contribuent

Le droit « Contribution », entre lecture et modification. Les changements d'un proche attendent dans la même file que les propositions de Claude (lot 20).

**Contenu**
- Page « Partager » : « Contribution » s'ajoute à « Lecture » et « Modification », à l'invitation ou plus tard.
- Depuis une fiche ou la vue famille, le proche propose un nom, un événement, une correction, une note ou une personne de la famille. Il peut dire comment il le sait et citer un acte de l'arbre. Depuis « Actes et sources », il propose une source.
- Ses propositions se voient en pointillés dans les arbres, pour lui, le propriétaire et les éditeurs qui voient les personnes vivantes. Il peut proposer le père d'une personne seulement proposée.
- Page « Tes propositions » : il modifie ou retire ce qui attend, et lit ce qui a été validé ou refusé, avec le motif.
- Le propriétaire ou un éditeur valide, corrige ou refuse dans la file. L'historique dit « proposé par… ».

**Critères de fin**
- Une proposition ne change rien dans l'arbre avant sa validation.
- Un proche n'atteint ni les propositions des autres, ni celles de Claude, ni une écriture directe. Claude n'atteint pas celles des proches.
- Un proche qui ne voit pas les personnes vivantes ne propose rien, et le serveur le refuse aussi.
- Retirer son accès le prive aussitôt de tout. Ce qu'il a proposé reste, sans son adresse.
- Les invitations déjà faites gardent exactement leurs droits.

**À vérifier par toi**
- Dans « Partager », invite en « Contribution » un compte Google que tu contrôles.
- Avec ce compte, ouvre une fiche, « Proposer un proche », et ajoute un père fictif : il apparaît en pointillés.
- Avec le tien, ouvre « Voir les propositions » sur l'accueil de l'arbre, puis valide-le ou refuse-le avec un motif.
- Reviens sur l'autre compte, « Tes propositions », « Déjà tranchées » : la réponse y est. Si tu as validé, annule ensuite dans « Historique ».

## Lot 25. PDF : socle, fiche et liste d'ascendance

**Contenu**
- Essai de Typst sur un vrai arbre de 79 personnes, sans rien en garder : toutes les fiches passent, chacune en 0,3 seconde environ. Typst est retenu.
- Page « Imprimer », ouverte depuis une fiche, l'ascendance ou l'accueil de l'arbre : fiche individuelle, fiche familiale ou liste d'ascendance.
- A4 ou A3, texte normal ou grand, et des cases pour choisir le contenu : dates, lieux, métiers, photos, numéros Sosa, notes, sources.
- L'aperçu dessine le PDF lui-même. Il donne le nombre de pages et la taille du texte sur le papier. « Taille réelle » le montre à l'échelle du papier.
- Premier thème, sobre.

**Critères de fin**
- Le texte du PDF est du vrai texte, que l'on peut chercher et copier. Aucun ne descend sous 8 points, et rien ne sort de la page.
- Le PDF d'un invité ne dit rien d'une personne qui lui est masquée. Sans droit de téléchargement, il n'obtient aucun PDF.
- Un texte de l'arbre n'est jamais lu comme une commande par Typst.
- Une seule impression à la fois sur le serveur, dans un processus à part, arrêté au bout de deux minutes.

**À vérifier par toi**
- Ouvre une fiche, « Imprimer » : l'aperçu apparaît. Télécharge le PDF.
- Décoche « Notes » ou « Sources » : l'aperçu se refait.
- Essaie la fiche familiale, puis la liste d'ascendance en A3.
- Imprime une page sans mise à l'échelle et compare-la à « Taille réelle ».

## Lot 26. PDF : arbres dessinés, de l'A4 à l'affiche

**Contenu**
- Trois documents de plus dans la page « Imprimer » : arbre d'ascendance, arbre de descendance et roue. Les écrans « Ascendance », « Roue » et « Descendance » y mènent, avec le même dessin.
- A4 et A3 à la maison, A2, A1 et A0 pour une affiche.
- Un arbre qui ne tient pas passe sur plusieurs pages : cinq générations au plus par page en A4 et A3, « Suite page 7 » et « Suite de la page 2 » que l'on peut toucher, sommaire en tête.
- Un petit arbre grandit pour remplir sa feuille. La page donne la taille obtenue.
- Trois styles, pour les fiches aussi : sobre, décoratif, noir et blanc économe en encre.
- Retouché le 23 décembre 2026 après essai sur un arbre inégalement rempli : frères et sœurs dans l'ascendance, à cocher ou non ; roue d'un seul tenant dès que possible, sans secteur vide ; petites branches rangées à côté des grandes ; noms jamais coupés si une case plus large suffit.
- Couleurs des quatre branches, avec légende, à cocher ou non. Côté, générations, contenu, et ancêtres directs seulement pour une descendance.

**Critères de fin**
- Aucun texte sous 8 points, aucun nom coupé, aucune case qui en touche une autre, rien hors de la page.
- Chaque renvoi mène à la bonne page, et personne ne manque.
- Le texte d'une roue penche mais reste d'un seul tenant : on peut le chercher et le copier.
- Le PDF d'un invité ne dit rien d'une personne masquée, dans les trois dessins.

**À vérifier par toi**
- Depuis « Ascendance », touche l'imprimante : ton arbre apparaît. Passe du A4 au A0.
- Essaie « Décoratif », puis « Noir et blanc ».
- Dans un arbre de plusieurs pages, touche « Suite page… » dans le PDF ouvert.
- Imprime une page A4 sans mise à l'échelle : tout se lit sans effort.

## Lot 27. PDF : lien de parenté, statistiques et lacunes

**Contenu**
- Trois documents de plus dans la page « Imprimer ». Les écrans « Lien de parenté », « Statistiques » et « Lacunes » y mènent par un bouton.
- Lien de parenté : la phrase, les degrés et le schéma de l'écran, de l'A4 à l'affiche. S'il y a plusieurs liens, l'un d'eux est dessiné et les autres sont nommés, ou tous sont dessinés, un par un.
- Statistiques : les graphiques des thèmes cochés, avec la sélection de l'écran. Une comparaison donne le tableau des chiffres clés.
- Informations manquantes : le tableau de l'écran, avec ses filtres, son ordre et ses colonnes, des cases à cocher et la période où chercher. « Ignoré » y est écrit et ne compte pas comme à chercher.
- Correction : le cadre du style décoratif suit maintenant la feuille couchée. Il gardait la forme d'une feuille debout pour les fiches en A3 depuis le lot 26.

**Critères de fin**
- Les nombres imprimés sont ceux de l'écran : le même code les calcule.
- Aucun texte sous 8 points, rien hors de la page, dans les trois styles.
- Le PDF d'un invité ne nomme ni ne compte une personne qui lui est masquée.
- Une proposition pas encore validée n'est jamais imprimée.

**À vérifier par toi**
- Ouvre un lien de parenté, « Imprimer » : le schéma apparaît. S'il y a plusieurs liens, essaie « Tous, un par un ».
- Dans « Statistiques », choisis un siècle, puis « Imprimer » : le document le dit en tête. Coche d'autres thèmes.
- Dans « Lacunes », filtre une commune, puis « Imprimer » : emporterais-tu cette feuille aux archives ?

Le livre de branche et le partage d'une seule branche restent en phase 7.

## Lot 28. Front de recherche

**Contenu**
- Accueil d'un arbre : « Prochains actes à trouver ». Les ancêtres directs dont un parent manque, par numéro Sosa, avec l'acte à chercher d'abord, sa date ou sa période probable, et son lieu.
- Sans lieu connu, l'appli propose par où commencer, et dit pourquoi : la commune où est né un enfant, celle du mariage, une résidence.
- Page complète : filtre par nom ou commune et par branche, actes à essayer ensuite, indices de chaque période.
- « Saisir l'acte » ouvre la saisie avec la bonne sorte d'acte et les bonnes personnes.
- « Ne plus chercher ses parents » écarte un ancêtre dont l'origine restera inconnue. Il reste en bas de la page, et se reprend.

**Critères de fin**
- Chaque règle a ses tests : acte déjà cité, date approchée, union sans mariage, personne vivante ou masquée, adoption, parent sans nom, implexe.
- Ce qui est « Ignoré » dans les lacunes n'est jamais réclamé ici.
- La liste suit les mêmes ancêtres que le filtre « Ancêtres directs », avec son côté et ses générations quand il est allumé.
- Un lieu suggéré est toujours présenté comme une piste.

**À vérifier par toi**
- Ouvre l'accueil de ton arbre : les premiers actes proposés sont-ils ceux que tu chercherais ?
- « Voir toute la liste », puis filtre une commune où tu comptes chercher.
- Écarte un ancêtre avec la cloche barrée : il passe en bas de la page. Remets-le.
- Touche « Saisir l'acte » sur un mariage : les deux époux sont déjà choisis.

### Suite : la même liste pour Claude

Demandée par le propriétaire le 23 décembre 2026. L'outil `list_next_acts` donne à Claude la liste de la page, avec la même règle (`core/research/research.ts`), les droits de sa connexion et les personnes vivantes masquées. Il ne fait que lire. Les consignes du connecteur lui disent d'en partir pour choisir quoi chercher.

**À vérifier par toi**
- Dans une nouvelle conversation, demande à Claude « quels sont les prochains actes à trouver dans mon arbre ? » : il doit donner les mêmes ancêtres que la page.

## Lot 29. Actes manquants et journal de recherche

**Contenu**
- « Actes manquants », depuis l'accueil ou « Prochains actes » : chaque naissance, mariage et décès sans acte, pour tout l'arbre, frères et sœurs compris. Filtres par nom ou commune, sorte d'acte, branche et années. Classement par personne, par commune ou par période de dix ans.
- « Journal » : les registres lus, avec la commune, les années, les vues, la cote, le dépôt, le lien, le résultat, les personnes cherchées et une note. Recherche, filtre par résultat, modification, suppression annulable.
- Le carnet à côté d'un acte à trouver ouvre une saisie déjà remplie : sorte, commune, personnes, et années quand elles sont assez précises.
- Un registre lu sans rien trouver ferme la recherche : les prochains actes passent au lieu ou à l'acte suivant. S'il ne couvre qu'une partie des années possibles, l'appli dit lesquelles restent à lire.
- Un registre déjà lu pour quelqu'un d'autre est rappelé, sans être compté comme lu pour cette personne.
- Statistiques, thème « Recherche » : « Actes trouvés par mois », sur douze mois.
- Le journal est privé : ni un invité, ni son fichier téléchargé (`guestCopy`) ne le reçoivent.

**Critères de fin**
- Chaque règle a ses tests : années couvertes en partie, commune homonyme, registre absent, à finir, trouvé, toute la famille, lieu suggéré.
- Un invité n'a ni onglet, ni bouton, ni page, et son navigateur ne demande rien au serveur. Un test vérifie que son fichier ne contient rien du journal.
- Un réimport ou un retour en arrière garde le journal.
- Sur 50 000 individus, en local : liste ouverte en moins de 3 s, filtre sous 1 s.

**Choix par défaut, à confirmer par le propriétaire**
- Le journal n'appartient qu'au propriétaire de l'arbre. Un proche avec le droit de modification ne le voit pas non plus.
- Seuls « Rien trouvé » et « Absent ou illisible » ferment une recherche, et seulement avec des années. « Absent ou illisible » vaut pour toutes les personnes.
- Sans personne citée, une lecture vaut pour toute la famille.
- Les actes ignorés dans les lacunes, les personnes sans nom et les enfants vivants de moins de 15 ans ne sont pas réclamés.
- Un acte sans lieu connu est rangé dans la commune à essayer d'abord, avec la mention « Lieu inconnu ».
- « Actes trouvés » compte les actes saisis ou validés dans l'appli, pas ceux d'un fichier importé, qui n'ont pas de date de découverte. Ce cadre n'est pas dans le PDF.
- Le journal n'est pas dans l'export GEDCOM. Il est dans les sauvegardes.
- Claude, connecté par le propriétaire, ne lit pas le journal. Sa liste des prochains actes en tient compte, comme la page : il sait quels lieux sont déjà cherchés et quelles années restent à lire, sans les notes ni les cotes.

**À vérifier par toi**
- Dans « Prochains actes à trouver », touche le carnet à côté d'un acte et enregistre « Rien trouvé » : l'appli ne propose plus ce registre.
- Dans « Journal », supprime cette lecture, puis « Annuler ».
- Dans « Actes manquants », classe par commune : est-ce la liste que tu emporterais aux archives ?
- Avec le compte d'un invité : aucun journal nulle part.

## Lot 30. Dossiers d'énigme

**Contenu**
- « Énigmes », dans la recherche en archives : une question, les personnes concernées, « Où j'en suis », et un état, en cours, en pause ou résolue.
- Des hypothèses, à l'étude, retenues ou écartées, avec les indices pour et contre. Un même indice peut appuyer une hypothèse et en contredire une autre. Il peut citer une référence, un lien et un acte de l'arbre. Sans effet sur une hypothèse, il reste « à classer ».
- Les registres déjà vus viennent du journal, d'après les personnes du dossier et de ses hypothèses.
- « Contourner le blocage » : les témoins et parrains qui reviennent, puis les frères, sœurs, enfants et conjoints dont un acte reste à trouver.
- « Ouvrir une énigme » depuis un ancêtre à remonter ou une fiche. Si la personne en a déjà une, elle est montrée.
- Claude lit les énigmes ouvertes et propose une hypothèse ou un indice. Tout passe par la page « Propositions ».
- Les énigmes sont privées : ni un invité, ni son fichier téléchargé ne les reçoivent.

**Critères de fin**
- Chaque règle a ses tests : indice pour et contre, hypothèse supprimée, témoin cité par son nom ou sa fiche, homonymes, proche déjà connu.
- Un invité, même avec le droit de modification, n'a ni onglet, ni bouton, ni page, ne voit pas les pistes de Claude, et son navigateur ne demande rien au serveur.
- Un réimport ou un retour en arrière garde les énigmes.
- Une énigme changée dans une autre fenêtre n'est jamais écrasée.
- Sur 50 000 individus, en local : énigme ouverte en moins de 3 s.

**Choix par défaut, à confirmer par le propriétaire**
- Les énigmes n'appartiennent qu'au propriétaire de l'arbre.
- Retenir une hypothèse ne change pas l'arbre : la filiation se saisit sur la fiche.
- Supprimer une énigme est définitif, après confirmation. Les pistes de Claude en attente pour elle sont refusées.
- Une piste de Claude validée n'est pas dans l'historique : elle se corrige ou se supprime dans l'énigme.
- Un témoin « revient » à partir de deux actes, dont un au moins dans la famille proche. Témoins, parrains, amis et voisins comptent ; prêtres et officiers, non.
- Un registre lu pour toute la famille n'est rattaché à aucune énigme.
- Claude reçoit les registres déjà vus, leur lieu et leur résultat, sans les notes ni les cotes. Il ne voit pas les énigmes en pause ou résolues, ni celles qui citent une personne vivante cachée à sa connexion.
- Les énigmes ne sont pas dans l'export GEDCOM. Elles sont dans les sauvegardes.

**À vérifier par toi**
- Dans « Prochains actes à trouver », touche la pièce de puzzle à côté d'un ancêtre : la question est déjà écrite. Enregistre.
- Ajoute deux hypothèses, puis un indice pour l'une et contre l'autre.
- Mets l'énigme en pause, puis reprends-la.
- Regarde « Contourner le blocage » : les témoins n'apparaissent que si tes actes en citent.
- Demande à Claude une piste pour cette énigme, puis valide-la dans « Propositions ».
- Avec le compte d'un invité : aucune énigme nulle part.

## Lot 31. Chercher en ligne, site par site

Le cahier des charges prévoyait une feuille de route par dépôt, à emporter. Le propriétaire ne va jamais aux archives (23 décembre 2026) : la liste donne donc les sites où chercher sans se déplacer. Le PDF à cocher, déjà écrit, a été retiré avant la mise en ligne (commit 6fd3abe).

**Contenu**
- « Chercher en ligne », depuis l'accueil de l'appli, ou « Sites en ligne » dans la recherche en archives d'un arbre : les actes à trouver sur chaque site d'archives, puis dans chaque commune, tous arbres réunis. Chaque ligne dit de quel arbre elle vient.
- Un lien vers le site officiel de chaque département, de l'outre-mer (ANOM), de l'Algérie, de la Belgique, de l'Italie et du Luxembourg.
- Le site vient du département de la commune : « Rouen (76) » et « Rouen, Seine-Inférieure » sont au même endroit.
- L'appli dit quand un site est coupé, quand elle n'en connaît pas pour un pays, et quand un acte de moins de 75 ans se demande à la mairie. À part aussi : les communes dont le département reste à préciser, et les actes sans aucun lieu.
- Choix des arbres, filtre par nom ou commune, sorte d'acte, ancêtres directs seulement.
- « Saisir l'acte » et « Noter un registre lu » depuis chaque ligne. Un registre lu sans rien trouver sort de la liste.
- Claude lit la même liste avec `list_acts_by_site`, arbre par arbre et en lecture seule. Il ne reçoit ni notes ni cotes du journal, et les personnes masquées n'y sont pas.

**Critères de fin**
- Entre deux départements possibles, l'appli ne choisit pas. Sans site connu, elle n'invente pas d'adresse.
- Le journal d'un arbre n'agit que sur cet arbre, et seul son propriétaire a la page.
- L'écran et Claude partent du même calcul.
- Sur 50 000 individus, en local : filtre sous 1 s.

**Choix par défaut, à confirmer par le propriétaire**
- Tous ses arbres, sauf ceux archivés. Les arbres partagés par quelqu'un d'autre n'y sont pas.
- Tout l'arbre, frères et sœurs compris. Une case réduit aux ancêtres directs, sans suivre le filtre de chaque arbre.
- Toujours le site du département, jamais celui d'une ville : la page rappelle que quelques grandes villes ont le leur.
- Un décès de moins de 75 ans est rangé avec les mairies, comme une naissance.
- Le lien ouvre l'accueil du site, pas la recherche d'une commune : ces adresses profondes changent trop souvent.
- Un acte sans lieu connu est rangé dans la commune à essayer d'abord, et la ligne le dit.

**Adresses, vérifiées le 23 décembre 2026**
- Recoupées entre deux annuaires (aupresdenosracines.com, archiveenligne.fr) et FranceArchives. En cas de désaccord : page officielle, article récent ou Geneawiki.
- Beaucoup de ces sites refusent les lecteurs automatiques. L'ouverture de leurs registres n'a donc pas été essayée une par une.
- Coupés ce jour-là : Dordogne (24), Pas-de-Calais (62), Pyrénées-Orientales (66, retour annoncé en janvier 2027). À revoir dans `core/research/archive-sites.ts`.

**À vérifier par toi**
- Accueil, « Chercher en ligne » : ouvre deux ou trois sites, est-ce le bon endroit ?
- Regarde « Département à préciser » : place une de ces communes sur la carte de son arbre, elle rejoint son site.
- Note un registre lu sans résultat : l'acte sort de la liste.
- Demande à Claude « sur quels sites chercher pour cet arbre ? ».

## Lot 32. Contrôles de cohérence

**Contenu**
- « Incohérences », sur l'accueil d'un arbre : le nombre de points impossibles et de cas rares, puis « Vérifier un par un ». Un seul point à la fois, sans défiler, avec les dates qui se contredisent.
- Impossible : décès avant la naissance, fait avant la naissance ou après le décès, enfant né trop longtemps après le décès d'un parent, baptême ou inhumation dans le mauvais ordre, date future, personne qui est son propre ancêtre, dates qui ne laissent plus aucune place à un événement.
- Rare, selon des seuils : marié ou parent très jeune, parent très âgé, naissances trop proches, vie très longue, grand écart d'âge dans un couple. Et deux dates différentes pour un même événement.
- « Corriger » ouvre la date sur place. « C'est normal » écarte le point pour de bon, avec « Annuler ». Les points écartés restent dans « Jugés normaux ».
- « Seuils » règle les sept limites, arbre par arbre.
- « À vérifier », sur la fiche d'une personne, donne les points qui la concernent. Rien ne s'affiche s'il n'y en a pas.
- Une contradiction que la période probable écartait en silence est maintenant signalée.

**Critères de fin**
- Chaque règle a ses tests, avec ses cas limites. Une date de décès absente n'est jamais une erreur.
- « Après » est une borne basse : il n'est jamais comparé.
- Un cas jugé normal survit à un réimport et à une sauvegarde.
- Une copie de la base est faite avant la migration `0018_coherence`.
- Un invité qui ne voit pas les personnes vivantes, ou qui ne peut pas modifier, n'a rien de tout cela.
- Sur 50 000 individus, l'écran reste libre pendant le calcul.

**Choix par défaut, à confirmer par le propriétaire**
- Seuils de départ : mariage et parent dès 14 ans, mère jusqu'à 50 ans, père jusqu'à 70 ans, 8 mois entre deux naissances, vie de 105 ans, 40 ans d'écart dans un couple.
- Les points impossibles d'abord, puis les ancêtres les plus proches de la racine. Le filtre « Ancêtres directs » s'applique.
- Une date approchée a le bénéfice du doute : elle n'est signalée que si aucune lecture ne la rend possible.
- Les filiations adoptives ou incertaines ne sont pas contrôlées.
- Un point jugé normal revient si l'une de ses dates change.
- Un enfant né avant le mariage de ses parents n'est pas signalé.
- Un proche avec le droit de modification, qui voit les personnes vivantes, peut aussi juger un point normal et régler les seuils.
- Les cas jugés normaux et les seuils ne sont pas dans l'export GEDCOM. Ils sont dans les sauvegardes.

**À vérifier par toi**
- Accueil d'un arbre, « Vérifier un par un » : les points signalés sont-ils de vrais problèmes ?
- Corrige une date avec « Corriger » : le point disparaît.
- Touche « C'est normal », puis « Annuler ».
- Si un cas rare revient trop souvent, change sa limite dans « Seuils ».

## Lot 33. Doublons et fusion

**Contenu**
- « Doublons », sur l'accueil d'un arbre : le nombre de paires de fiches qui parlent peut-être de la même personne, puis « Comparer un par un ». Une seule paire à la fois, sans défiler, avec les parents, les conjoints, les enfants, ce qui les rapproche et ce qui les sépare.
- « Comparer et fusionner » : là où les deux fiches se contredisent, rien n'est choisi d'avance, et le bouton reste fermé tant qu'un choix manque. Le reste est gardé et montré.
- « Deux personnes » écarte une paire pour de bon, avec « Annuler ». Elle reste dans « Personnes différentes ».
- « Fusionner avec… », sur une fiche, compare avec n'importe quelle autre fiche de l'arbre. « En double ? » y signale un doublon probable.
- Une fusion est un seul changement : « Annuler » juste après, ou depuis l'historique, qui dit quelle fiche a rejoint laquelle.

**Critères de fin**
- Un nom commun ne suffit jamais à rapprocher deux fiches : il faut une date précise ou un proche en commun, et rien d'incompatible.
- Rien ne fusionne sans confirmation, ni entre deux arbres. Un couple, ou une personne et son ancêtre, ne se réunissent pas.
- Notes, sources, photos, témoins et tags inconnus des deux fiches restent.
- Tout ce qui citait la fiche retirée cite l'autre : actes, journal, énigmes et leurs hypothèses, propositions, incohérences jugées normales, paires écartées, informations ignorées. Annuler remet tout, sauf ce que l'utilisateur a corrigé entre-temps.
- Réimporter le même fichier ne recrée pas la fiche retirée. Revenir à l'état d'avant un réimport défait aussi les fusions faites depuis.
- Une copie de la base est faite avant la migration `0019_doublons`.
- Un invité qui ne peut pas modifier n'a rien de tout cela.

**Choix par défaut, à confirmer par le propriétaire**
- Les doublons probables d'abord, puis les ancêtres les plus proches de la racine. Les parents passent avant leurs enfants. Le filtre « Ancêtres directs » s'applique.
- La fiche qui reste est celle de la racine, sinon celle qui a le plus de proches, sinon la plus ancienne. Cela ne change rien à ce qui est gardé.
- Deux personnes sans aucune date ni proche en commun ne sont pas proposées, même si elles portent le même nom.
- Une fusion s'annule tant que les fiches qu'elle a touchées n'ont pas été modifiées depuis. Sinon, il faut d'abord annuler ces modifications.
- Un proche avec le droit de modification, qui voit les personnes vivantes, peut aussi fusionner.
- Un point jugé normal dans « Incohérences » peut revenir une fois après une fusion, car il citait l'ancienne fiche.
- Les paires écartées ne sont pas dans l'export GEDCOM. Elles sont dans les sauvegardes.

**À vérifier par toi**
- Accueil d'un arbre, « Doublons » : les paires proposées sont-elles de vrais doublons ? En manque-t-il ?
- Fusionne deux fiches, ouvre la fiche réunie, puis annule depuis l'historique : les deux fiches reviennent.
- Touche « Deux personnes », puis « Annuler ».

## Phase 7. Découpage

- **34. Livre de branche** : un PDF à offrir, qui raconte une branche avec ses photos et ses actes.
- **35. Partage d'une seule branche** : inviter un proche à partir d'un individu, sans ouvrir le reste de l'arbre. Le serveur retire le reste avant d'envoyer, dans tous les écrans, l'export et les PDF.
- **36. Lien « même personne »** : relier deux fiches de deux arbres. L'appli propose, le propriétaire confirme, un refus est retenu. Chacune garde ses données. Le lien n'est visible que par qui a accès aux deux arbres.
- **37. Copie entre arbres** : copier une fiche ou une branche, avec ses sources et ses médias, et relier au passage les personnes déjà présentes. Il suit le lot 36, car une copie crée des liens « même personne ».

## Lot 34. Livre de branche

**Contenu**
- « Livre de famille », premier choix de la page « Imprimer ». Il raconte les ancêtres ou les descendants d'une personne : couverture avec les portraits, un mot du propriétaire, sommaire, quelques chiffres, un dessin de la branche, un chapitre par génération, les actes et les sources, puis l'index des personnes avec leurs pages.
- Chaque vie est écrite en phrases, à partir de ce que l'arbre contient, et rien d'autre. Une date approximative le reste. Les notes, les photos et les témoins suivent.
- Les images des actes et leurs transcriptions sont à la fin, numérotées. Un acte cité plusieurs fois n'est montré qu'une fois.
- Réglages : ancêtres ou descendants, côté, dernière génération, titre, « Un mot pour commencer », contenu, style et taille du texte.
- « Masquer les personnes vivantes » fait un livre à donner hors de la famille, sans changer l'arbre.
- Tous les PDF acceptent maintenant plus d'images, et les photos de côté y sont remises debout.

**Critères de fin**
- Aucune phrase ne dit plus que l'arbre : pas d'âge calculé sur une date approximative, pas de lieu ni de métier inventé.
- Aucun texte sous 8 points, rien hors de la page, dans les trois styles.
- Le livre d'un invité, ou un livre sans les personnes vivantes, ne nomme ni ne compte une personne masquée.
- Une image abîmée ou trop lourde est laissée de côté, et la page le dit.

**Choix par défaut, à confirmer par le propriétaire**
- Style décoratif au départ, et tout est coché. Le livre garde ses propres réglages, à part des autres documents.
- A4 seulement. Le titre et le mot du début sont gardés dans ce navigateur, pas sur le serveur.
- Les personnes vivantes y sont au départ, comme pour le partage.
- Les frères et sœurs des ancêtres sont racontés en court, sous leurs parents.
- 1 000 personnes au plus, et 60 Mo d'images. Les photos passent avant les actes.
- Un acte en PDF est cité, mais ses pages n'y sont pas.

**À vérifier par toi**
- « Imprimer », « Livre de famille », pour toi : la couverture, un chapitre et les actes te plaisent-ils ? Les phrases sonnent-elles juste ?
- Écris un titre et un mot, puis clique ailleurs : l'aperçu se met à jour.
- Essaie « Ses descendants » avec un ancêtre lointain.
- Coche « Masquer les personnes vivantes » : leurs noms disparaissent.

## Lot 35. Partage d'une seule branche

**Contenu**
- Page « Partager » : « Tout l'arbre » ou « Une seule branche ». Une branche part d'une personne et prend ses ancêtres, ses descendants avec leurs conjoints, ou les deux. Le nombre de personnes s'affiche avant d'inviter.
- La liste des invités dit ce que chacun voit, et « Changer » le modifie, avec effet immédiat.
- Pour l'invité, le reste de l'arbre n'existe pas : ni fiche, ni recherche, ni image, ni lieu, ni nombre, ni ligne dans un fichier ou un PDF. L'arbre part de la personne choisie.
- Une note, une source, une image, un métier ou un témoin qui cite quelqu'un du dehors est retiré, et la fiche le dit.
- Le choix sur les personnes vivantes s'applique en plus : masquées, elles gardent leur place dans la branche.

**Critères de fin**
- Aucune réponse du serveur, aucun fichier dans les trois formats et aucun PDF ne nomme quelqu'un du dehors. Le même contrôle trouve bien ces noms chez le propriétaire.
- Une branche dont la personne de départ a disparu est vide : le partage ne s'élargit jamais tout seul. Une fusion la fait suivre, et son annulation aussi.
- Changer de branche ferme aussitôt un fichier déjà prêt.
- Les invitations déjà faites gardent tout l'arbre et leurs droits. La base est copiée avant la migration.

**Choix par défaut, à confirmer par le propriétaire**
- Une branche se partage en lecture seulement : ni modification, ni proposition, ni liste des actes, car un acte entier nomme tout le monde. Les sources restent citées sur les fiches.
- Les frères et sœurs n'y sont pas. Pour un cousin, partir de l'ancêtre commun.
- Dans le doute, l'information est retirée : un document que cite aussi quelqu'un du dehors, ou une légende qui porte le prénom d'un proche du dehors. Essayé sur un vrai fichier, avec des compteurs seulement : presque tous les événements restent, environ quatre notes et quatre images sur dix partent.
- Le nom de l'arbre reste visible. Un texte ou une photo qui montre quelqu'un sans le nommer ne peut pas être reconnu.

**À vérifier par toi**
- « Partager », « Une seule branche » : choisis un grand-parent et regarde le nombre de personnes.
- Invite un compte Google que tu contrôles, puis cherche avec lui quelqu'un du reste de l'arbre : il ne le trouve pas.
- Ouvre quelques fiches avec ce compte : manque-t-il trop de notes ou de photos ?
- Reviens sur « Partager », « Changer », et remets tout l'arbre.

## Lot 36. Lien « même personne » entre arbres

**Contenu**
- Accueil d'un arbre, « Tes autres arbres », ou menu « Autres arbres » : l'appli compare tes arbres et montre une paire de fiches à la fois. « Même personne » relie, « Deux personnes » écarte. Les deux s'annulent.
- Sur une fiche, « Relier à un autre arbre… » permet de choisir soi-même, même si l'appli ne proposait rien.
- Une fiche reliée affiche « Dans d'autres arbres » : un geste pour passer de l'une à l'autre, un autre pour délier.
- Relier ne copie rien : chaque fiche garde ses données.

**Critères de fin**
- Un invité ne voit un lien que si les deux arbres lui sont ouverts et si les deux fiches lui sont visibles. Sinon, rien ne lui dit que l'autre arbre existe. Il ne voit jamais les paires écartées.
- Le lien suit une fusion, son annulation et un réimport. Il part avec un arbre supprimé définitivement.
- Seul le propriétaire des deux arbres relie. Rien ne passe d'un compte Google à un autre.
- La base est copiée avant la migration.

**Choix par défaut, à confirmer par le propriétaire**
- Une personne a une seule fiche reliée par arbre. Deux fiches du même arbre pour une même personne sont un doublon, à fusionner d'abord.
- Relier A à B, puis B à C, relie aussi A à C.
- La règle est celle des doublons : le même nom seul ne suffit jamais, il faut une date précise ou un proche en commun. Des proches déjà reliés renforcent une paire. Le filtre « Ancêtres directs » s'applique.
- Les arbres archivés sont comparés aussi.
- Les liens ne sont ni dans l'export GEDCOM, ni dans l'historique, ni donnés à Claude. Ils sont dans les sauvegardes.

**À vérifier par toi**
- Accueil d'un arbre, « Tes autres arbres », « Comparer mes arbres » : les premières paires sont-elles justes ?
- Relie une paire, ouvre la fiche, et passe à l'autre arbre par « Dans d'autres arbres ».
- Écarte une paire, puis retrouve-la sous « Différentes ».
- Sur une fiche, « Relier à un autre arbre… » : choisis une personne à la main.

## Lot 37. Copie entre arbres

**Contenu**
- Sur une fiche, « Copier vers un autre arbre… » : la personne seule, avec ses ancêtres, avec ses descendants et leurs conjoints, ou les deux.
- Les sources, les images, les portraits, les notes partagées et les dépôts cités suivent.
- « Déjà dans… ? » : l'appli montre les personnes qui semblent y être déjà. Une ressemblance presque sûre est cochée d'avance, une ressemblance possible attend une réponse. Une même personne n'est pas copiée : la copie se rattache à sa fiche.
- Un aperçu dit ce qui sera copié avant de le faire : personnes, familles, sources, images, et ce qui ne peut pas suivre.
- Chaque copie est reliée à sa fiche de départ, comme au lot 36.
- Toute la copie s'annule d'un coup, dans l'historique de l'arbre d'arrivée, et se rétablit de même.

**Critères de fin**
- L'arbre de départ est identique avant et après, liens « même personne » mis à part.
- Une seconde copie ne crée ni personne, ni source, ni image en double.
- Une personne déjà là garde ses informations. Elle ne reçoit que des liens de famille qui lui manquaient.
- Un invité ne copie rien, même avec les deux arbres en modification. L'historique ne lui dit pas de quel arbre vient une copie.
- La base est copiée avant la migration.

**Choix par défaut, à confirmer par le propriétaire**
- Une personne déjà là qui a d'autres parents les garde. L'aperçu le dit, et les parents copiés ne lui sont pas rattachés.
- Un couple déjà là garde ses informations. S'il n'en avait aucune, celles de la copie arrivent.
- Un témoin ou un parrain resté dans l'autre arbre garde son nom en toutes lettres.
- Les frères et sœurs ne font pas partie d'une branche, comme pour le partage.
- Journal, énigmes, propositions, informations ignorées, exceptions et lieux placés à la main ne sont pas copiés.
- Une source déjà copiée est reprise telle qu'elle est là-bas, même si elle a changé ici depuis.
- 2 000 personnes au plus par copie. Les images comptent dans la limite de 500 Mo de photos de l'arbre d'arrivée.
- Une copie ne s'annule plus si une des fiches copiées a changé depuis : il faut d'abord annuler ce changement, comme pour tout l'historique. Une source reprise par une autre copie reste en place.

**À vérifier par toi**
- Sur une fiche, « Copier vers un autre arbre… », « Avec ses ancêtres » : l'aperçu est-il juste ?
- Copie, puis regarde la fiche là-bas : famille, sources, images.
- Refais la même copie : l'appli doit dire qu'il n'y a rien à copier.
- Dans l'historique de l'arbre d'arrivée, annule la copie.

## Phase 8. Nouveau design et PWA

Demande du propriétaire, 23 décembre 2026, après un audit visuel : un seul design, sobre, partout. Les fiches de la vue famille servent de modèle, et l'ascendance reprend les mêmes, de gauche à droite. Il a validé les maquettes et le découpage (lots 38 à 42), avec une mise en ligne lot par lot. Aucune fonction ne disparaît, et le mode sombre reste.

## Lot 38. Appli sur l'écran d'accueil (PWA)

**Contenu**
- L'appli s'installe sur l'écran d'accueil, avec son icône, et s'ouvre sans les barres du navigateur.
- Le menu du bas, les panneaux et les messages laissent sa place à la barre de l'iPhone. À l'horizontale, rien ne passe sous l'encoche.
- Sans réseau, une page le dit et propose de réessayer.

**Critères de fin**
- Le manifeste et les quatre icônes sont servis avec le bon type et la bonne taille.
- Une nouvelle version s'affiche dès l'ouverture : la page est revérifiée à chaque fois.
- Seule la page « Pas de connexion » est gardée sur l'appareil, jamais une donnée d'arbre. Un test le vérifie.

**Choix par défaut, à confirmer par le propriétaire**
- Pas de consultation hors ligne, pour ne pas garder les données de la famille sur le téléphone. Annoncé au propriétaire le 23 décembre 2026.

**À vérifier par toi, sur iPhone**
- Dans Safari, Partager, puis « Sur l'écran d'accueil ». Ouvre l'icône et connecte-toi.
- Le menu du bas n'est pas couvert par la barre de l'iPhone.
- Télécharge un PDF, et ouvre une image d'acte « dans un nouvel onglet » : reviens-tu facilement à l'appli ?

## Lot 39. Famille et Ascendance

**Contenu**
- Un seul dessin de fiche dans la vue famille, l'ascendance et la descendance : photo ou initiales, prénom, nom, années.
- L'ascendance se lit de gauche à droite. Elle ouvre 4 générations sur ordinateur et 3 sur téléphone, réglables. Au-delà, « +2 » dit combien de parents restent à voir.
- Sur téléphone, l'arbre prend tout l'écran. Un seul bouton « Affichage » range le filtre, les branches, les générations, ce qui manque, le zoom et « Tout voir ».
- Vue famille sur téléphone : les oncles et tantes sont repliés derrière un « + » qui les ouvre.
- « Revenir à… » ramène au Sosa 1 et porte le nom de la personne.

**Critères de fin**
- Toutes les fonctions d'avant restent accessibles : filtre, couleurs, propositions, impression, liste, roue, zoom.
- Les fiches ne se chevauchent pas, repliées ou non, et aucun texte ne déborde.

**Choix par défaut, à confirmer par le propriétaire**
- Les pastilles « ce qui manque » et les numéros Sosa sont éteints au départ, dans « Affichage ».
- L'arbre et la roue gardent chacun leur nombre de générations.
- La légende des couleurs est dans « Affichage », à côté du choix des branches.

**À vérifier par toi**
- Sur iPhone, ouvre « Famille » : ouvre puis replie les oncles et tantes, et déplace l'arbre au doigt.
- Dans « Ascendance », touche un « +2 », puis « Revenir à… ».
- Dans « Affichage », allume ce qui manque et une couleur de branche. Le choix reste après avoir fermé l'appli.
- Regarde les mêmes écrans sur ordinateur, et en mode sombre.

## Lot 40. Fiche d'une personne

**Contenu**
- La fiche s'ouvre sur la vie de la personne : une ligne du temps, l'année à gauche, avec la naissance de ses enfants à sa place.
- Trois boutons : « Sa famille », « Ajouter » (un proche, un événement, une photo, un acte, une note) et « … », qui range tout le reste en Voir, Compléter et Gérer. L'appareil photo est sur le portrait.
- Sur téléphone, des raccourcis restent en haut : Vie, Famille, Photos, Actes, À chercher. Sur ordinateur, la vie est à gauche et les proches à droite.
- « Actes et notes » réunit les actes cités par la fiche, chacun une seule fois, avec ce qu'il prouve.

**Critères de fin**
- Toutes les actions d'avant restent accessibles, avec les mêmes droits pour un invité.
- La naissance d'un enfant suit la date écrite. Un enfant sans date reste dans la famille, et n'est jamais placé au hasard.
- Une date approchée reste dite approchée : « v. 1810 », « av. 1780 ».

**Choix par défaut, à confirmer par le propriétaire**
- Les raccourcis mènent à la partie voulue sur une même page, au lieu de cacher les autres.
- Le lien avec la racine ne dit plus « l'individu racine » : « Père de Jean Témoin, Sosa 2 ».

**À vérifier par toi**
- Ouvre une fiche : sa vie se lit sans défiler longtemps.
- Touche « Ajouter », puis « Photo » : le choix de l'image s'ouvre sur iPhone.
- Touche « … » et retrouve ce que tu utilises : imprimer, historique, carte, énigme.
- Les raccourcis suivent quand tu fais défiler.

## Lot 41. Accueil d'un arbre et Personnes

**Contenu**
- L'accueil d'un arbre tient en moins de trois écrans de téléphone : l'avancée des ancêtres, la racine, « À faire », le prochain acte à trouver, puis l'arbre lui-même.
- « Gérer l'arbre » range tout ce qui se fait sur l'arbre entier, en Donner, Compléter et Gérer.
- « À faire » réunit les propositions, les incohérences, les doublons et les ancêtres à remonter. Comparer ses arbres reste dans le menu, « Autres arbres ». Une ligne sans rien à faire ne s'affiche pas.
- Personnes : la liste est rangée par lettre, avec un alphabet à toucher sur téléphone, le nom en gras et la commune.

**Critères de fin**
- Toutes les actions d'avant restent accessibles, avec les mêmes droits pour un invité.
- L'avancée ne compte un ancêtre qu'à sa place dans l'arbre, jamais par estimation.
- La liste reste fluide avec 50 000 personnes.

**Choix par défaut, à confirmer par le propriétaire**
- La fiche entière de la racine n'est plus recopiée sur l'accueil : une carte y mène.
- Un seul acte à trouver sur l'accueil. « Voir toute la liste » mène aux autres.
- Le rapport d'import est replié une fois la racine choisie.

**À vérifier par toi**
- Ouvre un arbre : tu vois d'abord où tu en es, puis quoi faire.
- Touche « Gérer l'arbre » et retrouve partager, exporter, imprimer, historique.
- Dans Personnes, touche une lettre de l'alphabet, à droite.

## Lot 42. Autres écrans et ordinateur

**Contenu**
- Sur grand écran, l'arbre, les onglets et les boutons tiennent sur une seule rangée. Entre la tablette et 1280 pixels, les onglets passent dessous.
- Sur ordinateur, le fond est un peu gris et chaque partie est un cadre blanc : fiche, liste des personnes, actes, historique, impression.
- Sur téléphone, les boutons font au moins 40 pixels de haut et les champs 44.
- Dans une énigme, un geste fait juste après un autre attend son tour. Avant, il était perdu sans rien dire.

**Critères de fin**
- Aucun écran ne déborde, du téléphone de 320 pixels à l'ordinateur, en clair et en sombre.
- « Ancêtres directs » et « Rechercher » gardent leurs touches, A et Ctrl K.

**Choix par défaut, à confirmer par le propriétaire**
- « Ancêtres directs » et « Rechercher » sont des icônes, avec leur nom au survol.
- Sur téléphone, le fond reste blanc, comme sur les maquettes.

**À vérifier par toi**
- Sur ordinateur, ouvre une fiche, puis Personnes et Statistiques.
- Sur iPhone, les boutons se touchent sans viser.
- Repasse en mode sombre.

## Lot 43. Plus de contexte pour Claude

Demandé par le propriétaire le 23 décembre 2026.

**Contenu**
- Claude lit trois listes de plus : les incohérences (`list_issues`), les doublons probables (`list_duplicates`), et les témoins et parrains qui reviennent (`list_recurring_witnesses`), autour d'une personne ou dans tout l'arbre.
- Quand il ouvre une fiche, il voit aussi ce qui est à vérifier sur elle : dates qui se contredisent, fiche en double.
- Ses consignes lui demandent d'en tenir compte avant de proposer, et de ne jamais prendre une paire ou un témoin pour une preuve.

**Critères de fin**
- Les règles sont celles des pages « Incohérences », « Doublons » et « Énigmes », avec les seuils de l'arbre. Ce qui a été jugé normal ou différent n'est pas donné, seulement compté.
- Claude ne fait que lire : aucun outil ne fusionne ni ne corrige.
- Rien ne sort d'une personne vivante masquée, même citée comme témoin, par sa fiche ou par son nom. Un test le vérifie.
- Un changement dans l'arbre, un seuil ou un point jugé normal compte dès la question suivante.
- Sur 50 000 individus, en local, la première question prend quelques secondes, puis le résultat est gardé.

**Choix par défaut, à confirmer par le propriétaire**
- Un point sur une personne masquée n'est pas donné : ses dates manquent à Claude, la contradiction ne voudrait rien dire.
- Un point déjà jugé normal, mais dont les dates ont changé, est donné avec un rappel : Claude demande avant d'y revenir.
- Claude ne propose pas de fusion : il renvoie à la page « Doublons ».

**À vérifier par toi**
- Dans une nouvelle conversation, demande à Claude « quelles incohérences et quels doublons vois-tu dans mon arbre ? » : il doit donner les mêmes que les pages.
- Demande-lui « quels témoins reviennent autour de » suivi du nom d'un ancêtre bloqué.
- S'il dit ne pas avoir ces outils, déconnecte puis reconnecte l'appli dans les réglages de claude.ai.

## Lot 44. Lien direct vers les registres d'une commune

Demandé par le propriétaire le 23 décembre 2026.

**Contenu**
- Dans « Chercher en ligne », « Ouvrir les registres » à côté d'une commune ouvre le site d'archives sur ses registres, sans rien saisir : Seine-Maritime, Eure, Haut-Rhin, La Réunion, Algérie et Madagascar.
- Pour 71 autres départements, « Ouvrir le site » mène à la page des registres au lieu de l'accueil, qui reste proposé à côté.
- Chaque site dit ses années en ligne, ou que l'appli ne les connaît pas.
- Madagascar a maintenant un site. L'outre-mer passe sur la nouvelle base des Archives nationales d'outre-mer. L'Orne est marquée coupée jusqu'en mars 2027.
- Claude reçoit les mêmes adresses et les mêmes années avec `list_acts_by_site`.

**Critères de fin**
- Aucune adresse devinée : une commune absente de la liste du site n'a pas de lien, et la page le dit.
- La règle est dans `core/research/commune-links.ts`, une seule fois pour l'écran et pour Claude. Les noms de communes de chaque site sont dans `core/research/archive-communes.ts`.

**Ce qui a été vérifié, et comment**
- Eure, Haut-Rhin, outre-mer : liens ouverts, avec des résultats pour des communes à article, à trait d'union et à accent. Listes de noms et années prises sur les sites.
- Seine-Maritime : le site refuse les robots. La forme vient de quatre adresses obtenues par le propriétaire dans son navigateur. L'article à la fin, « Havre (Le) », est vérifié pour Le Havre et supposé pour les autres communes.
- Autres pages de registres : adresses de l'annuaire officiel FranceArchives, tenu à jour en août 2026, pas ouvertes une par une. Ses adresses en http, souvent anciennes, n'ont pas été reprises.
- Vosges, Calvados, Manche, Deux-Sèvres, Haute-Garonne, Seine-Saint-Denis et Creuse refusent aussi les robots : pas de lien par commune.
- Ille-et-Vilaine : le site ne permet pas d'arriver directement sur une commune.

**Choix par défaut, à confirmer par le propriétaire**
- Le lien ne filtre ni l'année ni le type d'acte : un registre à cheval sur deux périodes pourrait disparaître des résultats.
- Une commune fusionnée, comme Mesnils-sur-Iton, n'a pas de lien : les sites gardent les anciens noms.

**À vérifier par toi**
- Accueil, « Chercher en ligne » : ouvre les registres du Havre, d'une commune en « La » ou « Les » de Seine-Maritime, et d'une commune de l'Eure.
- Ouvre deux ou trois sites d'autres départements : est-ce bien la page des registres ?

## Lot 45. « Ce jour-là »

Demandé par le propriétaire le 23 décembre 2026.

**Contenu**
- L'accueil d'un arbre montre la naissance, le mariage ou le décès d'un ancêtre à la date du jour, avec l'année et le nombre d'années écoulées. Toucher la ligne ouvre sa fiche.
- La règle est dans `core/views/on-this-day.ts`. Aucune donnée de plus n'est demandée au serveur.

**Critères de fin**
- Seule une date sûre au jour près compte. Une date républicaine compte pour son jour grégorien.
- Un invité ne voit rien d'une personne vivante masquée : la règle lit l'arbre déjà masqué par le serveur.
- L'appli laissée ouverte change de jour en revenant à l'écran.

**Choix par défaut, à confirmer par le propriétaire**
- Seulement les ancêtres directs de la racine, vivants compris, sans la racine ni les oncles et cousins.
- Un jour sans événement, rien ne s'affiche : l'accueil reste court. Au-delà de trois événements, un bouton montre les autres.
- Sans date de naissance ou de décès, un baptême ou une inhumation est montré sous son vrai nom.
- Un 29 février est montré le 28, les années qui n'en ont pas.

**À vérifier par toi**
- Ouvre un arbre le jour anniversaire d'un ancêtre : « Ce jour-là » est sous l'individu racine.
- Le lendemain, la ligne a disparu ou changé.

## Lot 46. Claude propose de retirer une note

Demandé par le propriétaire le 24 décembre 2026 : « le mcp doit pouvoir retirer des notes ».

**Contenu**
- `get_person` donne un `noteId` à chaque note d'une fiche, d'un événement ou d'une union. `propose_note_removal` propose de la retirer.
- Rien ne part sans validation. Une validation s'annule dans l'historique.

**Critères de fin**
- Une seule note est visée, même si une autre porte le même texte.
- Une note changée ou déjà partie périme la proposition.
- Une note qui parle d'une personne masquée n'a pas de numéro et ne peut pas être visée.

**Choix par défaut, à confirmer par le propriétaire**
- Claude ne le propose que si on le lui demande, ou si la note est fausse, en double ou reprise ailleurs.
- Une note partagée ne quitte que la fiche visée. Quand plus rien ne la cite, elle quitte aussi l'arbre.
- Les notes d'un nom et d'une source ne sont pas concernées.

**À vérifier par toi**
- Dans une nouvelle conversation, demande à Claude de retirer une note d'une fiche, puis valide sur la page « Propositions ».

## Lot 47. Précision d'une date dans une liste

Demandé par le propriétaire le 24 décembre 2026 : écrire « vers 1903 » est « bien accepté mais pas pratique. Je préfère un select ».

**Contenu**
- Dans tous les champs de date, une liste précède la date : Exacte, Vers, Avant, Après, Entre, De … à …, Depuis, Jusqu'à. « Entre » et « De … à … » ouvrent un second champ.
- Écrire « vers 1903 » en entier marche toujours : le mot passe dans la liste.

**Critères de fin**
- Une date déjà enregistrée garde son sens quand la fiche s'ouvre, dans tous les calendriers.
- Une date qui manque n'est pas devinée, et l'appli le dit.

**À vérifier par toi**
- Ajoute une naissance, choisis « Vers », écris 1903, puis enregistre : la fiche montre « Vers 1903 ».
- Choisis « Entre » : un second champ apparaît.

## Lot 48. Adoption et noms multiples

Demandé par le propriétaire le 24 décembre 2026, après un état des lieux : un enfant garde ses parents de naissance, est adopté par le mari de sa mère et change de nom.

**Contenu**
- Noms : « Nom d'adoption » dans la liste, une sorte aussi pour le nom principal, et « En faire le nom principal ».
- Événement « Adoption » : simple ou plénière, et qui adopte. Date, lieu et source sont facultatifs.
- Fiche, vue famille, livre et fiches imprimées : seul celui qui adopte est dit adoptif. Il apparaît en pointillé dans la vue famille, avec « par adoption ».
- Claude peut proposer un autre nom avec sa sorte, et une adoption avec qui adopte. Rien ne part sans validation.

**Critères de fin**
- Ajouter un nom d'adoption ne change jamais le nom principal.
- Les ancêtres et les numéros Sosa suivent les parents de naissance.
- Une famille fictive exportée puis réimportée est identique.
- Un arbre sans adoption donne les mêmes fiches, les mêmes vues et le même export qu'avant.

**Choix par défaut, à confirmer par le propriétaire**
- Sans événement « Adoption », un parent déjà connu par le sang n'est pas dit adoptif.
- Pour dire qui adopte, le parent adoptif doit déjà être relié à l'enfant. Claude, lui, propose les deux ensemble.

**À vérifier par toi**
- Ajoute un nom d'adoption : le titre de la fiche ne change pas.
- Relie le parent adoptif avec la filiation « Adoption », puis ajoute l'événement « Adoption ».
- Ouvre la vue famille de l'enfant, puis celle de l'adoptant.

## Menu, 23 décembre 2026

Demande du propriétaire : « Il faut revoir le menu ». Huit onglets se touchaient sur téléphone, sous deux rangées d'en-tête.

- Téléphone (moins de 768 px) : une seule rangée en haut, et une barre en bas avec Accueil, Famille, Ascendance, Personnes et Menu. « Menu » ouvre les autres écrans, rangés en trois groupes : Explorer, À compléter, Chercher.
- Propositions et Incohérences n'ont pas la barre : leurs boutons de décision prennent sa place, et la flèche ramène à l'arbre. La saisie d'un acte non plus, car l'image de l'acte occupe déjà la moitié de l'écran. Une page de ce genre se déclare avec `isTask` dans `web/src/router.ts`.
- Ordinateur et tablette : sept onglets, puis « Enquêter », qui réunit les écrans de recherche. Lacunes y est rangé.
- Le nombre de propositions à valider se voit dans le menu.
- Le bouton « Ancêtres directs » est dans la rangée du haut, à la même place partout.
- Un nouvel écran d'arbre s'ajoute une seule fois, dans `web/src/ui/tree-screens.ts`.

À vérifier à l'écran :
- Sur iPhone, passe d'un écran à l'autre avec la barre du bas, puis ouvre « Menu ».
- Ouvre une proposition : la barre disparaît, les boutons Valider et Refuser restent en bas.
- Sur ordinateur, ouvre « Enquêter ».

## Constats sur les fichiers du propriétaire

- Deux GDZ essayés le 21 décembre 2026 : un export Filae et un fichier d'une autre origine. Les deux sont en GEDCOM 7.0 et UTF-8, sans tag inconnu, date non comprise, lien cassé ni image absente.
- Ces fichiers servent seulement à tester. Ils ne sont ni dans le dépôt, ni dans les jeux de test.
- Ils utilisent des sources avec image sur chaque événement, des notes qui citent une source et une même image citée plusieurs fois. Couvert au lot 4. L'un contient aussi des PDF. Aucun ne contient de témoin (`ASSO`) : ce cas n'est testé que sur des arbres fictifs.
