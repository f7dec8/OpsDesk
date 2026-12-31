<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

const toast = useToast()
const { data, status, error, refresh } = useFetch<Member[]>('/api/members', { default: () => [] })

const showRetired = ref(false)
// 목록을 새로 읽을 때마다 오늘 날짜로 다시 계산한다.
const members = computed(() => {
  const today = localDate()
  return data.value.map(member => ({ ...member, retired: isRetired(member.endDate, today) }))
})
const rows = computed(() => members.value.filter(member => showRetired.value || !member.retired))

const columns: TableColumn<Member & { retired: boolean }>[] = [
  { accessorKey: 'name', header: '이름' },
  { accessorKey: 'phone', header: '연락처' },
  { accessorKey: 'endDate', header: '철수일' },
  { accessorKey: 'note', header: '비고', meta: { class: { td: 'whitespace-pre-wrap break-words min-w-64' } } },
]

const formOpen = ref(false)
const selected = ref<Member>()

function openForm(member?: Member) {
  selected.value = member
  formOpen.value = true
}

async function onSaved() {
  toast.add({ title: '저장했습니다.', color: 'success' })
  await refresh()
}

const removeOpen = ref(false)
const removing = ref(false)
const removeFailure = ref('')

function confirmRemove() {
  removeFailure.value = ''
  removeOpen.value = true
}

async function remove() {
  if (removing.value || !selected.value) return
  removing.value = true
  removeFailure.value = ''
  try {
    await $fetch(`/api/members/${selected.value.id}`, { method: 'DELETE' })
    removeOpen.value = false
    formOpen.value = false
    toast.add({ title: '삭제했습니다.', color: 'success' })
    await refresh()
  }
  catch (error) {
    removeFailure.value = errorMessage(error)
  }
  finally {
    removing.value = false
  }
}
</script>

<template>
  <UDashboardPanel id="members">
    <template #header>
      <UDashboardNavbar title="인력 관리">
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
        <UCheckbox v-model="showRetired" label="철수 인력 포함" />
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
      <UTable v-else :data="rows" :columns="columns" :loading="status === 'pending'">
        <template #name-cell="{ row }">
          <div class="flex items-center gap-2">
            <UButton :label="row.original.name" variant="link" class="p-0" @click="openForm(row.original)" />
            <UBadge v-if="row.original.retired" label="철수" color="neutral" variant="subtle" size="sm" />
          </div>
        </template>
        <template #empty>
          <UEmpty
            v-if="members.length"
            variant="naked"
            icon="i-lucide-users"
            title="근무 중인 인력이 없습니다"
            description="철수한 인력을 보려면 '철수 인력 포함'을 선택하세요."
          />
          <UEmpty
            v-else-if="status === 'success'"
            variant="naked"
            icon="i-lucide-users"
            title="등록된 인력이 없습니다"
            description="'등록'을 눌러 SM 인력을 추가하세요."
          />
        </template>
      </UTable>

      <MemberForm v-model:open="formOpen" :member="selected" @saved="onSaved" @remove="confirmRemove" />

      <UModal
        v-model:open="removeOpen"
        title="인력 삭제"
        :description="`'${selected?.name}'을(를) 삭제할까요? 되돌릴 수 없습니다.`"
        :dismissible="!removing"
        :close="{ disabled: removing }"
        :ui="{ footer: 'justify-end' }"
      >
        <template #body>
          <p class="text-sm">
            업무에서 빠진 인력은 삭제하는 대신 철수일을 입력하세요.
          </p>
          <UAlert v-if="removeFailure" color="error" variant="subtle" icon="i-lucide-circle-alert" class="mt-4" :title="removeFailure" />
        </template>
        <template #footer>
          <UButton label="취소" color="neutral" variant="outline" :disabled="removing" @click="removeOpen = false" />
          <UButton label="삭제" color="error" :loading="removing" @click="remove" />
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
