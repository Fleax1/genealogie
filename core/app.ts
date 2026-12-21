export const APP_NAME = 'Généalogie'

/** Réponse de `/api/health`, partagée par le serveur et la page. */
export interface HealthReport {
  status: 'ok' | 'error'
  storage: 'ok' | 'error'
}
