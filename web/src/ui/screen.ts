import { readonly, ref } from 'vue'

/** Largeur où l'appli passe à la barre du bas. Même seuil que « md: » dans les classes. */
const query = window.matchMedia('(width < 48rem)')
const phone = ref(query.matches)
query.addEventListener('change', ({ matches }) => (phone.value = matches))
export const isPhone = readonly(phone)
