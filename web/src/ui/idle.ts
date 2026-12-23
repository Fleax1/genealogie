/** Temps de calcul avant de rendre la main à l'écran, en millisecondes. Un arbre ordinaire tient dans le premier. */
const SLICE = 12
/** La suite attend que l'écran n'ait rien à faire, sinon ouvrir une fiche d'un grand arbre ralentit. Safari n'a pas toujours cette fonction. */
const whenIdle = (run: (end: number) => void) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback((idle) => run(performance.now() + (idle.didTimeout ? SLICE : Math.min(SLICE, idle.timeRemaining()))), { timeout: 500 })
  else setTimeout(() => run(performance.now() + SLICE))
}

/** Mène un long calcul en arrière-plan, par petites tranches. S'arrête sans rien rendre dès qu'il n'est plus `isWanted`. */
export function runInSlices<Result>(steps: Iterator<unknown, Result>, isWanted: () => boolean, onDone: (result: Result) => void): void {
  const run = (end: number) => {
    if (!isWanted()) return
    while (performance.now() < end) {
      const { done, value } = steps.next()
      if (done) return onDone(value)
    }
    whenIdle(run)
  }
  run(performance.now() + SLICE)
}
