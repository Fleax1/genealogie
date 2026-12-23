import { APP_NAME } from '../../../core/app.ts'

/** Texte de l'accueil public. vite.config.ts le recopie dans la page, pour qui la lit sans JavaScript. */
export const PRESENTATION = {
  title: 'Les arbres de la famille, réunis au même endroit',
  intro: `${APP_NAME} est une application privée pour consulter des arbres généalogiques en famille, sur ordinateur et sur téléphone.`,
  sections: [
    { icon: 'i-lucide-network', title: 'Voir la famille en arbre', text: 'Ascendance, descendance, roue et liens de parenté se parcourent à la souris ou au doigt.' },
    { icon: 'i-lucide-scroll-text', title: 'Lire chaque fiche', text: 'Dates, lieux, métiers, notes, sources et photos viennent d’un fichier GEDCOM, le format commun des logiciels de généalogie.' },
    { icon: 'i-lucide-users-round', title: 'Partager avec ses proches', text: 'Le propriétaire invite chaque personne, arbre par arbre, et choisit si les personnes vivantes sont visibles.' },
  ],
  account: {
    title: 'Pourquoi un compte Google ?',
    text: 'Les arbres ne sont visibles que sur invitation. Le compte Google sert seulement à reconnaître la personne invitée : de ce compte, l’application ne garde que l’adresse et l’identifiant.',
  },
  privacy: { path: '/confidentialite', label: 'Politique de confidentialité' },
  signIn: { path: '/connexion', label: 'Se connecter' },
}
