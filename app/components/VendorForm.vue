<script setup lang="ts">
import type { FormErrorEvent, FormSubmitEvent } from '@nuxt/ui'

const props = defineProps<{ vendor?: Vendor }>()
const emit = defineEmits<{ saved: [], remove: [] }>()
const open = defineModel<boolean>('open', { required: true })

const form = useTemplateRef('form')
const state = ref<VendorInput>(createState())
const saving = ref(false)
const failure = ref('')

// 취소했을 때 목록이 바뀌지 않게 담당자까지 복사한다.
function createState(vendor?: Vendor): VendorInput {
  return {
    name: '', duties: '', phone: '', note: '', ...vendor,
    contacts: (vendor?.contacts ?? []).map(contact => ({ ...contact })),
  }
}

watch(open, (value) => {
  if (!value) return
  state.value = createState(props.vendor)
  failure.value = ''
})

function removeContact(index: number) {
  state.value.contacts.splice(index, 1)
  // 오류는 순번으로 표시되므로 지우지 않으면 다른 담당자에게 옮겨 붙는다. 저장할 때 다시 검사한다.
  form.value?.clear(/^contacts\./)
}

// 입력 창이 길어 오류가 화면 밖에 있으면 저장이 반응하지 않는 것처럼 보인다.
function showError({ errors }: FormErrorEvent) {
  const input = document.getElementById(errors[0]?.id ?? '')
  input?.focus()
  input?.scrollIntoView({ block: 'center' })
}

async function save({ data }: FormSubmitEvent<VendorInput>) {
  if (saving.value) return
  saving.value = true
  failure.value = ''
  try {
    if (props.vendor) await $fetch(`/api/vendors/${props.vendor.id}`, { method: 'PUT', body: data })
    else await $fetch('/api/vendors', { method: 'POST', body: data })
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
    :title="vendor ? '업체 수정' : '업체 등록'"
    :dismissible="false"
    :close="{ disabled: saving }"
    :ui="{ footer: 'flex-wrap justify-between' }"
  >
    <template #body>
      <UForm id="vendor-form" ref="form" :schema="vendorSchema" :state="state" class="space-y-4" @submit="save" @error="showError">
        <UFormField label="업체명" name="name" required>
          <UInput v-model="state.name" class="w-full" autofocus />
        </UFormField>
        <UFormField label="담당 업무" name="duties">
          <UInput v-model="state.duties" class="w-full" placeholder="예: 그룹웨어" />
        </UFormField>
        <UFormField label="대표 연락처" name="phone">
          <UInput v-model="state.phone" class="w-full" />
        </UFormField>
        <UFormField label="비고" name="note" help="비밀번호나 주민등록번호 같은 민감한 정보는 적지 마세요.">
          <UTextarea v-model="state.note" :rows="3" class="w-full" />
        </UFormField>

        <USeparator />

        <fieldset
          v-for="(contact, index) in state.contacts"
          :key="index"
          class="space-y-4 rounded-md border border-default p-4"
        >
          <div class="flex items-center justify-between">
            <span class="text-sm font-medium">담당자 {{ index + 1 }}</span>
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              size="xs"
              :aria-label="`담당자 ${index + 1} 빼기`"
              :disabled="saving"
              @click="removeContact(index)"
            />
          </div>
          <UFormField label="이름" :name="`contacts.${index}.name`" required>
            <UInput v-model="contact.name" class="w-full" />
          </UFormField>
          <UFormField label="연락처" :name="`contacts.${index}.phone`">
            <UInput v-model="contact.phone" class="w-full" />
          </UFormField>
          <UFormField label="이메일" :name="`contacts.${index}.email`">
            <UInput v-model="contact.email" class="w-full" />
          </UFormField>
          <UFormField label="비고" :name="`contacts.${index}.note`">
            <UTextarea v-model="contact.note" :rows="2" class="w-full" />
          </UFormField>
        </fieldset>
        <UButton
          icon="i-lucide-plus"
          label="담당자 추가"
          color="neutral"
          variant="outline"
          block
          :disabled="saving"
          @click="state.contacts.push({ name: '', phone: '', email: '', note: '' })"
        />
      </UForm>
    </template>

    <template #footer>
      <UAlert v-if="failure" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="failure" />
      <UButton v-if="vendor" label="삭제" color="error" variant="ghost" :disabled="saving" @click="emit('remove')" />
      <div class="ms-auto flex gap-2">
        <UButton label="취소" color="neutral" variant="outline" :disabled="saving" @click="open = false" />
        <UButton type="submit" form="vendor-form" label="저장" :loading="saving" />
      </div>
    </template>
  </USlideover>
</template>
