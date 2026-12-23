import { computed, shallowRef } from 'vue'
import type { SessionInfo } from '../../../core/sharing/account.ts'
import { api } from '../api.ts'

const session = shallowRef<SessionInfo>()
const isLoaded = shallowRef(false)

/** Demande au serveur si cet appareil est connecté. S'il ne répond pas, les écrans le signalent eux-mêmes. */
async function load(): Promise<void> {
  session.value = await api.readSession().catch(() => undefined)
  isLoaded.value = true
}

export const useSession = () => ({
  isLoaded,
  load,
  mustSignIn: computed(() => session.value?.isSignedIn === false),
  /** Seul le propriétaire crée, importe et partage des arbres. */
  isOwner: computed(() => session.value?.isOwner === true),
  /** Faux sur l'ordinateur du propriétaire, où il n'y a pas de connexion. */
  hasAccount: computed(() => session.value?.mode === 'google' && session.value.isSignedIn),
})

/** Recharge la page : rien de l'arbre ne reste en mémoire. */
export async function signOut(): Promise<void> {
  await api.signOut()
  location.assign('/')
}
