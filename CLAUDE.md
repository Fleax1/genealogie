# Règles du projet

Appli web de généalogie multi-arbres. La référence fonctionnelle est
`docs/cahier-des-charges.md`. L'avancement est dans `docs/avancement.md`.

## Contexte

- Le propriétaire est développeur, mais il ne relira pas le code.
  Les tests et ses vérifications à l'écran sont les seuls contrôles.
- Réponds en français. Interface en français. Code et noms techniques en anglais.

## Méthode

1. Au début de chaque session, lis `docs/avancement.md`, puis les sections du
   cahier des charges qui concernent le lot en cours. Cherche dans
   `docs/choix-techniques.md` le sujet que tu vas modifier. `docs/historique.md`
   garde le détail des anciens lots : ouvre-le seulement si tu en as besoin.
   Note un nouveau choix technique dans le premier, un nouveau lot dans le second.
2. Travaille sur un seul lot. Ne commence pas le suivant.
3. Propose un plan et attends la validation avant de coder.
4. Écris les tests de la logique métier avant son code.
5. Termine un lot par : tests, typage et lint au vert, mise à jour de
   `docs/avancement.md`, un commit.
6. Conclus avec une liste courte de choses à vérifier à l'écran.
7. Pour une petite correction qui n'ajoute aucune fonction, termine le message
   de commit par la ligne `Retouche: oui`, à côté de `Co-Authored-By`. GitHub
   Actions ne lance alors que les contrôles rapides et les indispensables. Dans
   le doute, ne la mets pas : la série complète est lancée. Règle détaillée dans
   `docs/avancement.md`, « Contrôles ».

Ne fais rien qui soit hors du lot. Note l'idée dans `docs/avancement.md`.
Si le cahier des charges se contredit ou ne dit rien, demande.

## Architecture

- Un seul projet, un conteneur, une instance.
- `core/` : logique métier en TypeScript pur (GEDCOM, dates, Sosa, parenté,
  informations manquantes). Aucun import de Vue, Hono ou Drizzle, règle
  imposée par le lint. Ce code tourne dans le navigateur et sur le serveur.
- `server/` : Hono, base SQLite, droits, import.
- `web/` : Vue 3 et Vite. Il charge l'arbre actif et calcule sur place.
- Une règle métier existe à un seul endroit. Le filtre « Ancêtres directs »
  est une fonction unique de `core/`.
- Versions stables uniquement : ni alpha, ni bêta, ni RC. Vérifie la version
  actuelle avant d'installer. Justifie toute nouvelle dépendance.

## Données

- Toute donnée d'arbre porte l'identifiant de son arbre. Aucune requête sans lui.
- Toute écriture passe par un service unique qui enregistre l'auteur,
  l'origine et le statut (officiel ou brouillon).
- Dates, lieux et métiers gardent leur texte brut et une forme normalisée.
- Un tag GEDCOM inconnu est conservé et signalé, jamais perdu en silence.
- `AFT` est une borne basse, jamais une date exacte.
- Pour GEDCOM, vérifie sur la spécification officielle (gedcom.io), pas de mémoire.
- Toute migration de base est précédée d'une sauvegarde.

## Sécurité et vie privée

- Le serveur applique les droits avant d'envoyer des données. Masquer dans
  l'interface ne suffit pas.
- `data/private/` contient les vrais GEDCOM. Ce dossier est ignoré par Git.
- N'affiche pas et ne lis pas en entier un fichier de `data/private/`. Passe par
  un script qui renvoie des compteurs ou des extraits anonymisés.
- Aucune donnée réelle dans les tests, les commits ou les journaux.
- Aucun secret dans le dépôt : variables d'environnement et `.env.example`.

## Interdits

- Modifier ou supprimer un test juste pour le faire passer.
- Annoncer qu'un lot est fini si une commande échoue ou n'a pas été lancée.
- Supprimer des données ou réécrire l'historique Git sans accord explicite.
