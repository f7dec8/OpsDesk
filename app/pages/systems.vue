<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

type Row = System & { ended: boolean, vendor?: Vendor }

const toast = useToast()
const { data: systems, status: systemsStatus, error: systemsError, refresh: refreshSystems } = useFetch<System[]>('/api/systems')
const { data: vendors, status: vendorsStatus, error: vendorsError, refresh: refreshVendors } = useFetch<Vendor[]>('/api/vendors')

const error = computed(() => systemsError.value ?? vendorsError.value)
const pending = computed(() => systemsStatus.value === 'pending' || vendorsStatus.value === 'pending')
// 업체를 읽기 전에 표시하면 지정한 업체가 없는 것처럼 보이므로 둘 다 읽을 때까지 기다린다.
const ready = computed(() => !error.value && systems.value !== undefined && vendors.value !== undefined)

const showEnded = ref(false)
// 목록을 새로 읽을 때마다 오늘 날짜로 다시 계산한다.
const allRows = computed<Row[]>(() => {
  if (!ready.value) return []
  const today = localDate()
  const vendorById = new Map(vendors.value!.map(vendor => [vendor.id, vendor]))
  return systems.value!.map(system => ({
    ...system,
    ended: isEnded(system.endDate, today),
    vendor: system.vendorId === null ? undefined : vendorById.get(system.vendorId),
  }))
})
const rows = computed(() => allRows.value.filter(system => showEnded.value || !system.ended))

const multiline = { class: { td: 'whitespace-pre-wrap break-words min-w-40' } }
const columns: TableColumn<Row>[] = [
  { accessorKey: 'name', header: '시스템명' },
  { accessorKey: 'description', header: '설명', meta: multiline },
  { id: 'urls', header: 'URL', meta: { class: { td: 'whitespace-normal min-w-64' } } },
  { id: 'vendor', header: '담당 업체', meta: { class: { td: 'whitespace-normal break-words min-w-64' } } },
  { accessorKey: 'endDate', header: '종료일' },
  { accessorKey: 'note', header: '비고', meta: multiline },
]

function urls(system: System) {
  return [
    { label: '로컬', url: system.localUrl },
    { label: '개발', url: system.devUrl },
    { label: '운영', url: system.prodUrl },
  ].filter(({ url }) => url)
}

const formOpen = ref(false)
const removeOpen = ref(false)
const selected = ref<System>()

function openForm(system?: System) {
  selected.value = system
  formOpen.value = true
}

function refresh() {
  return Promise.all([refreshSystems(), refreshVendors()])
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
  <UDashboardPanel id="systems">
    <template #header>
      <UDashboardNavbar title="시스템 관리">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UColorModeSelect />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="flex items-center justify-between">
        <UCheckbox v-model="showEnded" label="종료 시스템 포함" />
        <UButton icon="i-lucide-plus" label="등록" :disabled="!ready" @click="openForm()" />
      </div>

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="목록을 불러오지 못했습니다."
        :description="errorMessage(error)"
        :actions="[{ label: '다시 시도', color: 'neutral', variant: 'outline', loading: pending, onClick: () => { refresh() } }]"
      />
      <UTable v-else :data="rows" :columns="columns" :loading="pending" :ui="{ th: 'whitespace-nowrap', td: 'align-top' }">
        <template #name-cell="{ row }">
          <div class="flex items-center gap-2">
            <UButton :label="row.original.name" variant="link" class="p-0" @click="openForm(row.original)" />
            <UBadge v-if="row.original.ended" label="종료" color="neutral" variant="subtle" size="sm" />
          </div>
        </template>
        <template #urls-cell="{ row }">
          <ul class="space-y-1">
            <li v-for="{ label, url } in urls(row.original)" :key="label" class="flex gap-2">
              <span class="shrink-0 text-dimmed">{{ label }}</span>
              <ULink :to="url" target="_blank" class="break-all text-primary hover:underline">{{ url }}</ULink>
            </li>
          </ul>
        </template>
        <template #vendor-cell="{ row }">
          <div v-if="row.original.vendor" class="space-y-1">
            <p>
              <span class="font-medium text-default">{{ row.original.vendor.name }}</span>
              <span v-if="row.original.vendor.phone" class="ms-2 inline-block">{{ row.original.vendor.phone }}</span>
            </p>
            <ContactList v-if="row.original.vendor.contacts.length" :contacts="row.original.vendor.contacts" class="border-s border-default ps-3" />
          </div>
        </template>
        <template #empty>
          <UEmpty
            v-if="allRows.length"
            variant="naked"
            icon="i-lucide-app-window"
            title="운영 중인 시스템이 없습니다"
            description="종료된 시스템을 보려면 '종료 시스템 포함'을 선택하세요."
          />
          <UEmpty
            v-else-if="ready"
            variant="naked"
            icon="i-lucide-app-window"
            title="등록된 시스템이 없습니다"
            description="'등록'을 눌러 시스템을 추가하세요."
          />
        </template>
      </UTable>

      <SystemForm v-model:open="formOpen" :system="selected" :vendors="vendors ?? []" @saved="onSaved" @remove="removeOpen = true" />
      <DeleteModal
        v-model:open="removeOpen"
        title="시스템 삭제"
        :description="`'${selected?.name}'을(를) 삭제할까요? 되돌릴 수 없습니다.`"
        hint="운영이 끝난 시스템은 삭제하는 대신 종료일을 입력하세요."
        :url="`/api/systems/${selected?.id}`"
        @deleted="onDeleted"
      />
    </template>
  </UDashboardPanel>
</template>
