import { computed } from 'vue'
import { BRANCHES, type Branch } from '../../../core/tree/ancestors.ts'
import { isRecord, stored } from '../data/stored.ts'

interface BranchColors {
  isOn: boolean
  /** Branches éteintes une à une. */
  hidden: Branch[]
}

const isBranchColors = (value: unknown): value is BranchColors =>
  isRecord(value) && typeof value.isOn === 'boolean' && Array.isArray(value.hidden) && value.hidden.every((one) => BRANCHES.includes(one))

const settings = stored<BranchColors>('couleurs-de-branche', { isOn: true, hidden: [] }, isBranchColors)

/** Couleurs de branche, communes à la vue famille et à l'ascendance. */
export function useBranchColors() {
  const isShown = (branch: Branch) => settings.value.isOn && !settings.value.hidden.includes(branch)
  return {
    isOn: computed({ get: () => settings.value.isOn, set: (isOn) => (settings.value = { isOn, hidden: isOn ? [] : settings.value.hidden }) }),
    isShown,
    toggle(branch: Branch) {
      const { hidden } = settings.value
      settings.value = { isOn: true, hidden: hidden.includes(branch) ? hidden.filter((one) => one !== branch) : [...hidden, branch] }
    },
    /** undefined quand la branche n'est pas colorée. */
    colorOf: (branch: Branch | undefined) => (branch && isShown(branch) ? `var(--branch-${branch})` : undefined),
  }
}
