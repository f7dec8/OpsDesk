<script setup lang="ts">
import { ko } from '@nuxt/ui/locale'
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()

useHead({
  title: windowTitle(),
  htmlAttrs: { lang: 'ko' },
})

const notFound = computed(() => props.error.statusCode === 404)
</script>

<template>
  <UApp :locale="ko">
    <div class="flex min-h-screen items-center justify-center p-6">
      <UEmpty
        :icon="notFound ? 'i-lucide-file-question' : 'i-lucide-triangle-alert'"
        :title="notFound ? '페이지를 찾을 수 없습니다' : '오류가 발생했습니다'"
        :description="notFound ? '주소가 바뀌었거나 없는 페이지입니다.' : '잠시 후 다시 시도하세요. 계속되면 프로그램을 다시 실행하세요.'"
        :actions="[{ label: '대시보드로 이동', icon: 'i-lucide-arrow-left', onClick: () => clearError({ redirect: '/' }) }]"
      />
    </div>
  </UApp>
</template>
