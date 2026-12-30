<script setup lang="ts">
import { ko } from '@nuxt/ui/locale'

useHead({
  title: 'Ops Desk',
  htmlAttrs: { lang: 'ko' },
})
</script>

<template>
  <UApp :locale="ko">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
