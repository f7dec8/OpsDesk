<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

const toast = useToast()
const { data, status, error, refresh } = useFetch<Vendor[]>('/api/vendors', { default: () => [] })
// 삭제 안내에만 사용하므로 읽지 못해도 업체 목록은 그대로 표시한다.
const { data: systems } = useFetch<System[]>('/api/systems')

const multiline = { class: { td: 'whitespace-pre-wrap break-words min-w-48' } }
const columns: TableColumn<Vendor>[] = [
  { accessorKey: 'name', header: '업체명' },
  { accessorKey: 'duties', header: '담당 업무' },
  { accessorKey: 'phone', header: '대표 연락처' },
  { accessorKey: 'contacts', header: '담당자', meta: multiline },
  { accessorKey: 'note', header: '비고', meta: multiline },
]

const formOpen = ref(false)
const removeOpen = ref(false)
const selected = ref<Vendor>()

const removeDescription = computed(() => {
  const count = selected.value?.contacts.length
  return `'${selected.value?.name}'${count ? `과(와) 담당자 ${count}명` : ''}을(를) 삭제할까요? 되돌릴 수 없습니다.`
})

const removeHint = computed(() => {
  if (!systems.value) return '이 업체를 지정한 시스템이 있으면 담당 업체가 비워집니다.'
  const count = systems.value.filter(system => system.vendorId === selected.value?.id).length
  return count ? `이 업체를 지정한 시스템 ${count}개의 담당 업체가 비워집니다. 시스템은 삭제되지 않습니다.` : undefined
})

function openForm(vendor?: Vendor) {
  selected.value = vendor
  formOpen.value = true
}

async function onSaved() {
  toast.add({ title: '저장했습니다.', color: 'success' })
  await refresh()
}

async function onDeleted() {
  formOpen.value = false
  await refresh()
}
</script>

<template>
  <UDashboardPanel id="vendors">
    <template #header>
      <UDashboardNavbar title="업체 관리">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UColorModeSelect />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="flex justify-end">
        <UButton icon="i-lucide-plus" label="등록" @click="openForm()" />
      </div>

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="목록을 불러오지 못했습니다."
        :description="errorMessage(error)"
        :actions="[{ label: '다시 시도', color: 'neutral', variant: 'outline', loading: status === 'pending', onClick: () => refresh() }]"
      />
      <UTable v-else :data="data" :columns="columns" :loading="status === 'pending'" :ui="{ td: 'align-top' }">
        <template #name-cell="{ row }">
          <UButton :label="row.original.name" variant="link" class="p-0" @click="openForm(row.original)" />
        </template>
        <template #contacts-cell="{ row }">
          <ContactList :contacts="row.original.contacts" />
        </template>
        <template #empty>
          <UEmpty
            v-if="status === 'success'"
            variant="naked"
            icon="i-lucide-building-2"
            title="등록된 업체가 없습니다"
            description="'등록'을 눌러 업체와 담당자를 추가하세요."
          />
        </template>
      </UTable>

      <VendorForm v-model:open="formOpen" :vendor="selected" @saved="onSaved" @remove="removeOpen = true" />
      <DeleteModal
        v-model:open="removeOpen"
        title="업체 삭제"
        :description="removeDescription"
        :hint="removeHint"
        :url="`/api/vendors/${selected?.id}`"
        @deleted="onDeleted"
      />
    </template>
  </UDashboardPanel>
</template>
