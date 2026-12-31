<script setup lang="ts">
import { ko } from '@nuxt/ui/locale'

useHead({
  title: windowTitle(),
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
