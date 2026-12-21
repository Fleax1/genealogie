import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Plusieurs tests lancent de vrais imports, plus lents quand la machine est chargée.
  test: { include: ['{core,server,web,tests}/**/*.test.ts'], testTimeout: 30_000 },
})
