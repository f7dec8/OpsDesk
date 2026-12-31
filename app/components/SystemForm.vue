<script setup lang="ts">
import type { FormErrorEvent, FormSubmitEvent } from '@nuxt/ui'

const props = defineProps<{ system?: System, vendors: Vendor[] }>()
const emit = defineEmits<{ saved: [], remove: [] }>()
const open = defineModel<boolean>('open', { required: true })

const state = ref<SystemInput>(createState())
const saving = ref(false)
const failure = ref('')

function createState(system?: System): SystemInput {
  return { name: '', description: '', localUrl: '', devUrl: '', prodUrl: '', vendorId: null, endDate: '', note: '', ...system }
}

watch(open, (value) => {
  if (!value) return
  state.value = createState(props.system)
  failure.value = ''
})

// 입력 창이 길어 오류가 화면 밖에 있으면 저장이 반응하지 않는 것처럼 보인다.
function showError({ errors }: FormErrorEvent) {
  const input = document.getElementById(errors[0]?.id ?? '')
  input?.focus()
  input?.scrollIntoView({ block: 'center' })
}

async function save({ data }: FormSubmitEvent<SystemInput>) {
  if (saving.value) return
  saving.value = true
  failure.value = ''
  try {
    if (props.system) await $fetch(`/api/systems/${props.system.id}`, { method: 'PUT', body: data })
    else await $fetch('/api/systems', { method: 'POST', body: data })
    open.value = false
    emit('saved')
  }
  catch (error) {
    failure.value = errorMessage(error)
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <!-- 입력 중인 내용을 잃지 않게 바깥 클릭과 Esc로는 닫지 않는다. -->
  <USlideover
    v-model:open="open"
    :title="system ? '시스템 수정' : '시스템 등록'"
    :dismissible="false"
    :close="{ disabled: saving }"
    :ui="{ footer: 'flex-wrap justify-between' }"
  >
    <template #body>
      <!-- 날짜를 일부만 입력하면 값이 빈 문자열이 되지만, 브라우저의 폼 검사가 저장을 막는다. -->
      <UForm id="system-form" :schema="systemSchema" :state="state" class="space-y-4" @submit="save" @error="showError">
        <UFormField label="시스템명" name="name" required>
          <UInput v-model="state.name" class="w-full" autofocus />
        </UFormField>
        <UFormField label="설명" name="description">
          <UTextarea v-model="state.description" :rows="2" class="w-full" />
        </UFormField>
        <UFormField label="로컬 URL" name="localUrl">
          <UInput v-model="state.localUrl" class="w-full" placeholder="예: http://localhost:8080" />
        </UFormField>
        <UFormField label="개발 URL" name="devUrl">
          <UInput v-model="state.devUrl" class="w-full" placeholder="예: https://dev.example.com" />
        </UFormField>
        <UFormField label="운영 URL" name="prodUrl">
          <UInput v-model="state.prodUrl" class="w-full" placeholder="예: https://www.example.com" />
        </UFormField>
        <UFormField
          label="담당 업체"
          name="vendorId"
          :help="vendors.length ? undefined : '등록된 업체가 없습니다. 업체 관리에서 먼저 등록하세요.'"
        >
          <USelectMenu
            v-model="state.vendorId"
            :items="vendors"
            value-key="id"
            label-key="name"
            placeholder="선택 안 함"
            clear
            class="w-full"
          />
        </UFormField>
        <UFormField label="종료일" name="endDate" help="마지막 운영일입니다. 다음 날부터 기본 목록에서 숨겨집니다.">
          <UInput v-model="state.endDate" type="date" max="9999-12-31" class="w-full" />
        </UFormField>
        <UFormField label="비고" name="note" help="접속 계정이나 비밀번호 같은 민감한 정보는 적지 마세요.">
          <UTextarea v-model="state.note" :rows="4" class="w-full" />
        </UFormField>
      </UForm>
    </template>

    <template #footer>
      <UAlert v-if="failure" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="failure" />
      <UButton v-if="system" label="삭제" color="error" variant="ghost" :disabled="saving" @click="emit('remove')" />
      <div class="ms-auto flex gap-2">
        <UButton label="취소" color="neutral" variant="outline" :disabled="saving" @click="open = false" />
        <UButton type="submit" form="system-form" label="저장" :loading="saving" />
      </div>
    </template>
  </USlideover>
</template>
