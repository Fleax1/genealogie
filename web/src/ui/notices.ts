import { messageOf } from '../api.ts'

/** Messages courts, en bas de l'écran. */

export const errorNotice = (cause: unknown) => ({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' }) as const
/** Bouton « Annuler » d'un message. */
export const undoAction = (undo: () => unknown) => ({ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void undo() }) as const
/** Changement fait, que l'on peut annuler pendant dix secondes. */
export const undoableNotice = (title: string, undo: () => unknown) => ({ title, color: 'success', icon: 'i-lucide-check', duration: 10_000, actions: [undoAction(undo)] })
