<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import type { Contact } from '../../../core/sharing/account.ts'
import { APP_NAME } from '../../../core/app.ts'
import { INVITATION_DAYS } from '../../../core/sharing/sharing.ts'
import { api } from '../api.ts'

/** Chaque phrase décrit ce que fait le code. À relire quand la connexion, le partage ou les sauvegardes changent. */
const UPDATED = '23 décembre 2026'

const contact = shallowRef<Contact>()
onMounted(async () => {
  document.title = `Politique de confidentialité · ${APP_NAME}`
  contact.value = await api.readContact().catch(() => undefined)
})
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <header class="border-b border-default bg-default">
      <UContainer class="flex h-16 items-center">
        <RouterLink :to="{ name: 'home' }" class="flex items-center gap-3 rounded-md">
          <img src="/favicon.svg" alt="" class="size-7">
          <span class="font-semibold tracking-tight text-highlighted">{{ APP_NAME }}</span>
        </RouterLink>
      </UContainer>
    </header>
    <UContainer as="main" class="max-w-3xl flex-1 py-10 text-default [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-highlighted [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
      <h1 class="text-3xl font-semibold tracking-tight text-highlighted">Politique de confidentialité</h1>
      <p class="text-muted">Mise à jour le {{ UPDATED }}.</p>
      <p>
        {{ APP_NAME }} est une application privée et non commerciale, qui sert à consulter des arbres généalogiques en famille.
        Elle n’est ouverte qu’aux personnes invitées. Elle ne contient ni publicité, ni mesure d’audience.
      </p>

      <h2>Qui est responsable</h2>
      <p v-if="contact?.name || contact?.email">
        {{ contact.name || 'Le propriétaire de l’application' }}<template v-if="contact.email">, que tu peux joindre à <a :href="`mailto:${contact.email}`" class="text-primary underline underline-offset-4">{{ contact.email }}</a></template>.
      </p>
      <p v-else>Le propriétaire de l’application, qui invite lui-même chaque personne. Pour le joindre, réponds au message qui t’a donné l’adresse de l’application.</p>

      <h2>Si tu te connectes</h2>
      <p>La connexion passe par ton compte Google. Google transmet ton adresse, ton nom, ta photo et un identifiant. L’application n’en garde que ceci :</p>
      <ul>
        <li>ton adresse et l’identifiant de ton compte Google, pour reconnaître ton invitation et t’ouvrir les bons arbres ;</li>
        <li>la date de tes connexions et le type de navigateur, pour que tu puisses déconnecter un appareil ;</li>
        <li>l’arbre qu’on partage avec toi, ton droit, les changements que tu y fais ou que tu proposes, et la date de chaque fichier que tu en télécharges. Le propriétaire de l’arbre voit cette liste.</li>
      </ul>
      <p>Ton nom, ta photo, ton mot de passe et ton adresse IP ne sont pas enregistrés dans l’application. Elle n’accède ni à tes messages, ni à tes contacts, ni à tes fichiers Google.</p>
      <p>Les données reçues de Google ne servent qu’à la connexion. Elles ne sont ni vendues, ni transmises à d’autres, ni utilisées pour de la publicité.</p>

      <h2>Si tu figures dans un arbre</h2>
      <p>
        Un arbre peut contenir des noms, des dates, des lieux, des métiers, des liens de famille, des notes, des sources et des photos. Ils viennent d’un fichier importé, ou d’une saisie dans l’application, pour l’histoire de sa famille.
        Seules les personnes qu’il invite peuvent les voir, après connexion, et Claude s’il le connecte, comme expliqué plus bas.
      </p>
      <p>Pour chaque invité, le propriétaire choisit si les informations des personnes vivantes sont visibles ou masquées. Tu peux lui demander de masquer, corriger ou retirer ce qui te concerne, même si tu n’as pas de compte.</p>
      <p>Il choisit aussi si un invité peut télécharger l’arbre. Le fichier ne contient que ce que cet invité voit dans l’application. Une fois téléchargé, il n’est plus sous le contrôle de l’application.</p>

      <h2>Si Claude est connecté à un arbre</h2>
      <p>
        Le propriétaire d’un arbre peut laisser Claude, un assistant fourni par Anthropic, lire cet arbre pour l’aider dans ses recherches.
        Ce que Claude lit pour répondre est alors envoyé à Anthropic. Rien ne part si le propriétaire n’a pas ouvert cette connexion.
      </p>
      <p>Les personnes vivantes sont masquées pour Claude, sauf si le propriétaire choisit de les montrer pour un arbre. Claude peut proposer des changements, mais rien n’entre dans l’arbre sans l’accord du propriétaire ou d’une personne qui peut le modifier. Il peut joindre l’image d’un acte à ce qu’il propose : l’application la télécharge alors depuis le site d’archives, sans rien envoyer de l’arbre. La connexion peut être coupée à tout moment.</p>

      <h2>Où sont les données, et combien de temps</h2>
      <ul>
        <li>Les données sont sur un serveur loué par le propriétaire. La liaison avec ton navigateur est chiffrée.</li>
        <li>Une invitation sans réponse est effacée après {{ INVITATION_DAYS }} jours. Une connexion se termine au bout de 30 jours, celle de Claude au bout d’un an.</li>
        <li>Ton compte est effacé dès que plus aucun arbre n’est partagé avec toi, ou quand tu choisis « Supprimer mon accès » dans « Mon compte ».</li>
        <li>Si le propriétaire t’a autorisé à créer tes propres arbres, ton compte et ces arbres restent enregistrés jusqu’à ce que tu les supprimes ou que tu lui demandes de les effacer.</li>
        <li>La liste des téléchargements reste jusqu’à la suppression de l’arbre. Quand ton compte est effacé, ton adresse en disparaît.</li>
        <li>Quand une fiche est modifiée, sa version précédente et l’auteur du changement restent dans l’historique de l’arbre. Seuls le propriétaire et les personnes qui peuvent modifier l’arbre le lisent. Il est effacé avec l’arbre.</li>
        <li>Ce que tu proposes reste dans la liste des propositions, avec tes explications, jusqu’à la suppression de l’arbre. Quand ton compte est effacé, ton adresse en disparaît.</li>
        <li>Des copies de secours sont faites pour réparer une panne. Elles sont remplacées par les suivantes : une donnée effacée peut donc y rester quelque temps. Les sauvegardes de chaque nuit sont chiffrées.</li>
      </ul>

      <h2>Cookies</h2>
      <p>Des cookies servent uniquement à la connexion : l’un la garde ouverte, un autre, de courte durée, protège le passage par Google. Tes réglages d’affichage restent dans ton navigateur.</p>

      <h2>Tes droits</h2>
      <p>
        Tu peux demander à voir tes données, à les corriger, à les effacer, ou t’opposer à leur utilisation, en t’adressant au responsable indiqué plus haut.
        Si sa réponse ne te convient pas, tu peux saisir la <a href="https://www.cnil.fr/fr/plaintes" rel="noreferrer" class="text-primary underline underline-offset-4">CNIL</a>.
      </p>
    </UContainer>
  </div>
</template>
