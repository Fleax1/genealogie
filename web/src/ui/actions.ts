import type { RouteLocationRaw } from 'vue-router'
import type { RelativeTarget } from '../../../core/edit/relative-choices.ts'

/** Une action d'un menu : une adresse à ouvrir, ou un geste. */
export interface MenuAction {
  label: string
  icon: string
  to?: RouteLocationRaw
  onSelect?: () => void
  isDanger?: boolean
  /** Sans attendre la fermeture du panneau : le téléphone n'ouvre le choix d'un fichier que dans le geste même. */
  isImmediate?: boolean
}
export interface ActionGroup {
  title: string
  actions: MenuAction[]
}

/** Les proches qu'on peut ajouter à une personne. */
export const relativeActions = (of: number, pick: (target: RelativeTarget) => void): MenuAction[] => {
  const action = (label: string, icon: string, target: Omit<RelativeTarget, 'of'>): MenuAction => ({ label, icon, onSelect: () => pick({ ...target, of }) })
  return [
    action('Père', 'i-lucide-user-round', { kind: 'parent', sex: 'M' }),
    action('Mère', 'i-lucide-user-round', { kind: 'parent', sex: 'F' }),
    action('Conjoint', 'i-lucide-heart', { kind: 'partner' }),
    action('Enfant', 'i-lucide-baby', { kind: 'child' }),
    action('Frère ou sœur', 'i-lucide-users-round', { kind: 'sibling' }),
  ]
}
