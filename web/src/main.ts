import './main.css'
import ui from '@nuxt/ui/vue-plugin'
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router.ts'

createApp(App).use(router).use(ui).mount('#app')

// Une page claire quand le réseau manque. Sans elle, l'appli marche de même : un refus du navigateur n'est pas une erreur.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined)
