import { join } from 'node:path'
import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  root: join(import.meta.dirname, 'web'),
  plugins: [
    vue(),
    ui({
      autoImport: false,
      ui: { colors: { primary: 'teal', neutral: 'zinc' } },
      // Les icônes sont dans la page générée : aucun appel à un service extérieur.
      // Certaines sont nommées dans un fichier .ts, que la recherche ignore par défaut.
      icon: { clientBundle: { scan: { globInclude: ['**/*.{vue,ts}'] } } },
    }),
  ],
  build: { outDir: join(import.meta.dirname, 'dist/web'), emptyOutDir: true },
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.PORT || '3000'}` } },
})
