<script setup lang="ts">
/** Une première personne est choisie dans l'arbre : la prochaine carte touchée donne le lien entre les deux. */
defineProps<{ treeId: number; personId: number; name: string }>()
defineEmits<{ cancel: [] }>()
</script>

<template>
  <aside class="tree-float absolute inset-x-3 bottom-3 z-[1] p-4 sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:w-88" aria-label="Lien de parenté" aria-live="polite">
    <p class="pr-9 font-semibold break-words text-highlighted">Lien entre {{ name }} et…</p>
    <p class="mt-1 text-sm text-muted">Choisis une autre personne dans l’arbre.</p>
    <UButton class="mt-4 w-full justify-center" size="lg" color="neutral" variant="subtle" icon="i-lucide-search" :to="{ name: 'link', params: { treeId, personId } }">Chercher par son nom</UButton>
    <UButton class="absolute top-2 right-2" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Annuler" @click="$emit('cancel')" />
  </aside>
</template>
