import { effectScope, ref, watch, type Ref } from 'vue'

/** Réglage gardé dans ce navigateur. Une valeur illisible ou d'une ancienne version revient au réglage de départ. */
export function stored<T>(key: string, initial: T, isValid: (value: unknown) => value is T): Ref<T> {
  const name = `genealogie.${key}`
  const read = (): T => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(name) ?? 'null')
      return isValid(value) ? value : initial
    } catch {
      return initial
    }
  }
  const value = ref(read()) as Ref<T>
  // Survit à l'écran qui l'a demandé le premier.
  effectScope(true).run(() => watch(value, (next) => localStorage.setItem(name, JSON.stringify(next)), { deep: true }))
  return value
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
