import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite'
import { APP_NAME } from './core/app.ts'
import { PRESENTATION } from './web/src/ui/presentation.ts'

/**
 * Écrit la présentation dans la page elle-même : un robot, celui de Google par exemple, la lit sans JavaScript.
 * Un navigateur la cache, puis Vue la remplace au démarrage.
 */
function presentation(): Plugin {
  const { title, intro, sections, account, privacy, signIn } = PRESENTATION
  const html = [
    '<style>@media (scripting: enabled) { #presentation { display: none } }</style>',
    '<main id="presentation">',
    `<p>${APP_NAME}</p><h1>${title}</h1><p>${intro}</p>`,
    ...[...sections, account].map((section) => `<h2>${section.title}</h2><p>${section.text}</p>`),
    ...[privacy, signIn].map(({ path, label }) => `<p><a href="${path}">${label}</a></p>`),
    '</main>',
  ].join('\n')
  return {
    name: 'presentation',
    transformIndexHtml: (page) => page.replace('<!-- présentation -->', () => html).replace('%PRESENTATION_INTRO%', () => intro),
  }
}

/** Formats d'image que les PDF des sites d'archives emploient, et que le navigateur ne lit pas seul. Lus par PdfPreview.vue. */
function pdfDecoders(): Plugin {
  const names = ['jbig2_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js']
  return {
    name: 'pdf-decoders',
    apply: 'build',
    generateBundle() {
      for (const name of names) this.emitFile({ type: 'asset', fileName: `assets/pdf/${name}`, source: readFileSync(join(import.meta.dirname, 'node_modules/pdfjs-dist/wasm', name)) })
    },
  }
}

export default defineConfig({
  root: join(import.meta.dirname, 'web'),
  plugins: [
    vue(),
    presentation(),
    pdfDecoders(),
    ui({
      autoImport: false,
      ui: {
        colors: { primary: 'teal', neutral: 'zinc' },
        // Sur téléphone, un bouton ou un champ se touche du pouce sans viser.
        button: { slots: { base: 'max-md:min-h-10 max-md:min-w-10 max-md:justify-center' }, compoundVariants: [{ variant: 'link', class: 'max-md:min-h-0 max-md:min-w-0' }] },
        input: { slots: { base: 'max-md:min-h-11' } },
        select: { slots: { base: 'max-md:min-h-11' } },
        radioGroup: { variants: { variant: { card: { item: 'bg-default' } } } },
        // Le bas d'un panneau reste au-dessus de la barre de l'iPhone.
        slideover: { slots: { content: 'pb-[env(safe-area-inset-bottom)]' } },
      },
      // Les icônes sont dans la page générée : aucun appel à un service extérieur.
      // Certaines sont nommées dans un fichier .ts, que la recherche ignore par défaut.
      icon: { clientBundle: { scan: { globInclude: ['**/*.{vue,ts}'] } } },
    }),
  ],
  build: { outDir: join(import.meta.dirname, 'dist/web'), emptyOutDir: true },
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.PORT || '3000'}` } },
})
