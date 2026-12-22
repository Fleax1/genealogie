import { createRouter, createWebHistory } from 'vue-router'
import HomePage from './pages/HomePage.vue'
import ImportPage from './pages/ImportPage.vue'
import PersonPage from './pages/PersonPage.vue'
import TreePage from './pages/TreePage.vue'

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    { path: '/', name: 'home', component: HomePage },
    { path: '/arbres/:treeId(\\d+)', name: 'tree', component: TreePage },
    { path: '/arbres/:treeId(\\d+)/import', name: 'import', component: ImportPage },
    { path: '/arbres/:treeId(\\d+)/personnes/:personId(\\d+)', name: 'person', component: PersonPage },
    { path: '/:other(.*)*', redirect: { name: 'home' } },
  ],
})
