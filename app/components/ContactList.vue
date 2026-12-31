<script setup lang="ts">
defineProps<{ contacts: Vendor['contacts'] }>()
</script>

<template>
  <ul class="space-y-1">
    <li v-for="(contact, index) in contacts" :key="index">
      <span class="font-medium text-default">{{ contact.name }}</span>
      <span v-if="contact.phone" class="ms-2 inline-block">{{ contact.phone }}</span>
      <p v-if="contact.email">{{ contact.email }}</p>
      <p v-if="contact.note" class="whitespace-pre-wrap text-xs text-dimmed">{{ contact.note }}</p>
    </li>
  </ul>
</template>
