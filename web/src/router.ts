import { createRouter, createWebHistory } from 'vue-router'
import { AUTHORIZE_PAGE } from '../../core/proposals/claude-authorization.ts'
import AccountPage from './pages/AccountPage.vue'
import ActEntryPage from './pages/ActEntryPage.vue'
import ActPage from './pages/ActPage.vue'
import ActsPage from './pages/ActsPage.vue'
import AscentPage from './pages/AscentPage.vue'
import ClaudeAuthorizePage from './pages/ClaudeAuthorizePage.vue'
import ClaudePage from './pages/ClaudePage.vue'
import CasePage from './pages/CasePage.vue'
import CasesPage from './pages/CasesPage.vue'
import ChecksPage from './pages/ChecksPage.vue'
import CopyPage from './pages/CopyPage.vue'
import DescentPage from './pages/DescentPage.vue'
import DuplicatesPage from './pages/DuplicatesPage.vue'
import EmergencyPage from './pages/EmergencyPage.vue'
import ExportPage from './pages/ExportPage.vue'
import FamilyPage from './pages/FamilyPage.vue'
import HistoryPage from './pages/HistoryPage.vue'
import HomePage from './pages/HomePage.vue'
import ImportPage from './pages/ImportPage.vue'
import JournalPage from './pages/JournalPage.vue'
import LinkPage from './pages/LinkPage.vue'
import MissingActsPage from './pages/MissingActsPage.vue'
import MergePage from './pages/MergePage.vue'
import MissingPage from './pages/MissingPage.vue'
import PeoplePage from './pages/PeoplePage.vue'
import PersonPage from './pages/PersonPage.vue'
import PrivacyPage from './pages/PrivacyPage.vue'
import ProposalsPage from './pages/ProposalsPage.vue'
import ResearchPage from './pages/ResearchPage.vue'
import RoadmapPage from './pages/RoadmapPage.vue'
import SamePersonPage from './pages/SamePersonPage.vue'
import SharePage from './pages/SharePage.vue'
import SignInPage from './pages/SignInPage.vue'
import TreePage from './pages/TreePage.vue'

export const router = createRouter({
  history: createWebHistory(),
  // Un changement de filtre, sur la même page, ne bouge pas la vue.
  scrollBehavior: (to, from, saved) => saved ?? (to.path === from.path ? false : { top: 0 }),
  routes: [
    { path: '/', name: 'home', component: HomePage },
    { path: '/arbres/:treeId(\\d+)', name: 'tree', component: TreePage },
    { path: '/arbres/:treeId(\\d+)/import', name: 'import', component: ImportPage },
    { path: '/arbres/:treeId(\\d+)/export', name: 'export', component: ExportPage },
    // Chargée à part : l'aperçu lit de vrais PDF.
    { path: '/arbres/:treeId(\\d+)/imprimer', name: 'print', component: () => import('./pages/PrintPage.vue') },
    { path: '/arbres/:treeId(\\d+)/partage', name: 'share', component: SharePage },
    { path: '/arbres/:treeId(\\d+)/historique', name: 'history', component: HistoryPage },
    // Point par point : les boutons de décision remplacent le menu du téléphone.
    { path: '/arbres/:treeId(\\d+)/propositions', name: 'proposals', component: ProposalsPage, meta: { isCanvas: true, isTask: true } },
    { path: '/arbres/:treeId(\\d+)/incoherences', name: 'checks', component: ChecksPage, meta: { isCanvas: true, isTask: true } },
    { path: '/arbres/:treeId(\\d+)/doublons', name: 'duplicates', component: DuplicatesPage, meta: { isCanvas: true, isTask: true } },
    { path: '/arbres/:treeId(\\d+)/meme-personne', name: 'same-person', component: SamePersonPage, meta: { isCanvas: true, isTask: true } },
    { path: '/arbres/:treeId(\\d+)/fusion/:keptId(\\d+)/:otherId(\\d+)', name: 'merge', component: MergePage, meta: { isCanvas: true, isTask: true } },
    // Un arbre dessiné ou un grand tableau occupe tout l'écran, sans défilement.
    { path: '/arbres/:treeId(\\d+)/famille/:personId(\\d+)?', name: 'family', component: FamilyPage, meta: { isCanvas: true } },
    { path: '/arbres/:treeId(\\d+)/ascendance', name: 'ascent', component: AscentPage, meta: { isCanvas: true } },
    // Même écran que l'ascendance, dessinée autrement.
    { path: '/arbres/:treeId(\\d+)/roue', name: 'wheel', component: AscentPage, meta: { isCanvas: true } },
    { path: '/arbres/:treeId(\\d+)/descendance/:personId(\\d+)?', name: 'descent', component: DescentPage, meta: { isCanvas: true } },
    { path: '/arbres/:treeId(\\d+)/lien/:personId(\\d+)?/:otherId(\\d+)?', name: 'link', component: LinkPage, meta: { isCanvas: true } },
    { path: '/arbres/:treeId(\\d+)/informations-manquantes', name: 'missing', component: MissingPage, meta: { isCanvas: true } },
    // Chargé à part : les graphiques pèsent plus lourd que le reste de l'appli.
    { path: '/arbres/:treeId(\\d+)/statistiques', name: 'statistics', component: () => import('./pages/StatisticsPage.vue') },
    // Chargée à part, pour la même raison.
    { path: '/arbres/:treeId(\\d+)/carte', name: 'map', component: () => import('./pages/MapPage.vue'), meta: { isCanvas: true } },
    { path: '/arbres/:treeId(\\d+)/personnes', name: 'people', component: PeoplePage },
    { path: '/arbres/:treeId(\\d+)/personnes/:personId(\\d+)', name: 'person', component: PersonPage },
    { path: '/arbres/:treeId(\\d+)/personnes/:personId(\\d+)/copie', name: 'copy', component: CopyPage },
    { path: '/arbres/:treeId(\\d+)/prochains-actes', name: 'research', component: ResearchPage },
    { path: '/arbres/:treeId(\\d+)/actes-manquants', name: 'missing-acts', component: MissingActsPage },
    { path: '/arbres/:treeId(\\d+)/journal', name: 'journal', component: JournalPage },
    { path: '/arbres/:treeId(\\d+)/enigmes', name: 'cases', component: CasesPage },
    { path: '/arbres/:treeId(\\d+)/enigmes/:caseId(\\d+)', name: 'case', component: CasePage },
    { path: '/arbres/:treeId(\\d+)/actes', name: 'acts', component: ActsPage },
    // La saisie partage déjà l'écran du téléphone avec l'image de l'acte : pas de menu en bas non plus.
    { path: '/arbres/:treeId(\\d+)/actes/saisie', name: 'act-entry', component: ActEntryPage, meta: { isTask: true } },
    { path: '/arbres/:treeId(\\d+)/actes/:actId(\\d+)', name: 'act', component: ActPage },
    // Tous les arbres à la fois : elle n'est sous aucun d'eux.
    { path: '/archives-en-ligne', name: 'roadmap', component: RoadmapPage },
    { path: '/compte', name: 'account', component: AccountPage },
    { path: '/claude', name: 'claude', component: ClaudePage },
    // claude.ai y envoie le navigateur. Sans connexion, la page se retrouve après Google.
    { path: AUTHORIZE_PAGE, name: 'claude-authorize', component: ClaudeAuthorizePage },
    // Une fois connecté, elle ramène à l'accueil : voir App.vue.
    { path: '/connexion', name: 'sign-in', component: SignInPage },
    // Lisible par tous, connecté ou non.
    { path: '/confidentialite', name: 'privacy', component: PrivacyPage },
    // Le lien de secours s'ouvre sans être connecté.
    { path: '/secours', name: 'emergency', component: EmergencyPage },
    { path: '/:other(.*)*', redirect: { name: 'home' } },
  ],
})

// Une page restée ouverte pendant une mise à jour du site demande un fichier qui n'existe plus : un vrai chargement la remet à jour.
router.onError((_error, to, from) => {
  if (from.matched.length > 0) location.assign(to.fullPath)
})
