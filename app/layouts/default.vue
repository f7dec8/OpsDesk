<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { version } = useRuntimeConfig().public

const items: NavigationMenuItem[] = [
  { label: '대시보드', icon: 'i-lucide-layout-dashboard', to: '/' },
  { label: '인력 관리', icon: 'i-lucide-users', to: '/members' },
  { label: '업체 관리', icon: 'i-lucide-building-2', to: '/vendors' },
  { label: '시스템 관리', icon: 'i-lucide-app-window', to: '/systems' },
]
</script>

<template>
  <!-- 쿠키는 같은 PC의 다른 로컬 서버와 공유되므로 localStorage에 저장한다. -->
  <UDashboardGroup storage="local" storage-key="ops-desk">
    <UDashboardSidebar id="main" collapsible :resizable="false">
      <template #header="{ collapsed }">
        <UIcon name="i-lucide-monitor-cog" class="size-5 shrink-0 text-primary" />
        <span v-if="!collapsed" class="font-semibold">Ops Desk</span>
      </template>

      <template #default="{ collapsed }">
        <UNavigationMenu :items="items" :collapsed="collapsed" orientation="vertical" tooltip />
      </template>

      <template #footer="{ collapsed }">
        <span v-if="!collapsed" class="text-xs text-muted">v{{ version }}</span>
      </template>
    </UDashboardSidebar>

    <slot />
  </UDashboardGroup>
</template>
