<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'

const props = defineProps<{ member?: Member }>()
const emit = defineEmits<{ saved: [], remove: [] }>()
const open = defineModel<boolean>('open', { required: true })

const state = ref<MemberInput>({ name: '', phone: '', endDate: '', note: '' })
const saving = ref(false)
const failure = ref('')

watch(open, (value) => {
  if (!value) return
  state.value = { name: '', phone: '', endDate: '', note: '', ...props.member }
  failure.value = ''
})

async function save({ data }: FormSubmitEvent<MemberInput>) {
  if (saving.value) return
  saving.value = true
  failure.value = ''
  try {
    if (props.member) await $fetch(`/api/members/${props.member.id}`, { method: 'PUT', body: data })
    else await $fetch('/api/members', { method: 'POST', body: data })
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
    :title="member ? '인력 수정' : '인력 등록'"
    :dismissible="false"
    :close="{ disabled: saving }"
    :ui="{ footer: 'justify-between' }"
  >
    <template #body>
      <!-- 날짜를 일부만 입력하면 값이 빈 문자열이 되지만, 브라우저의 폼 검사가 저장을 막는다. -->
      <UForm id="member-form" :schema="memberSchema" :state="state" class="space-y-4" @submit="save">
        <UAlert v-if="failure" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="failure" />
        <UFormField label="이름" name="name" required>
          <UInput v-model="state.name" class="w-full" autofocus />
        </UFormField>
        <UFormField label="연락처" name="phone">
          <UInput v-model="state.phone" class="w-full" />
        </UFormField>
        <UFormField label="철수일" name="endDate" help="마지막 근무일입니다. 다음 날부터 기본 목록에서 숨겨집니다.">
          <UInput v-model="state.endDate" type="date" max="9999-12-31" class="w-full" />
        </UFormField>
        <UFormField label="비고" name="note" help="비밀번호나 주민등록번호 같은 민감한 정보는 적지 마세요.">
          <UTextarea v-model="state.note" :rows="6" class="w-full" />
        </UFormField>
      </UForm>
    </template>

    <template #footer>
      <UButton v-if="member" label="삭제" color="error" variant="ghost" :disabled="saving" @click="emit('remove')" />
      <div class="ms-auto flex gap-2">
        <UButton label="취소" color="neutral" variant="outline" :disabled="saving" @click="open = false" />
        <UButton type="submit" form="member-form" label="저장" :loading="saving" />
      </div>
    </template>
  </USlideover>
</template>
