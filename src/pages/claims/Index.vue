<template>
  <v-container max-width="1000">
    <PageTitle title="Auslagen" />
    <ClaimsList mine />
  </v-container>
</template>

<script lang="ts" setup>
  // "Auslagen": hand in money spent for the Stamm and follow the claim; open to everyone who may hand in claims (leaders, roles with the right).
  import ClaimsList from '@/components/ledger/ClaimsList.vue'
  import PageTitle from '@/components/PageTitle.vue'
</script>
