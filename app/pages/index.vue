<template>
  <UDashboardPanel id="dashboard">
    <template #header>
      <UDashboardNavbar title="대시보드">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UColorModeSelect />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UEmpty
        icon="i-lucide-inbox"
        title="표시할 정보가 없습니다"
        description="업무 기능을 추가하면 여기에 표시됩니다."
      />
    </template>
  </UDashboardPanel>
</template>
