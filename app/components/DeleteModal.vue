<script setup lang="ts">
const props = defineProps<{ title: string, description: string, hint?: string, url: string }>()
const emit = defineEmits<{ deleted: [] }>()
const open = defineModel<boolean>('open', { required: true })

const toast = useToast()
const deleting = ref(false)
const failure = ref('')

watch(open, () => failure.value = '')

async function remove() {
  if (deleting.value) return
  deleting.value = true
  failure.value = ''
  try {
    await $fetch(props.url, { method: 'DELETE' })
    open.value = false
    toast.add({ title: '삭제했습니다.', color: 'success' })
    emit('deleted')
  }
  catch (error) {
    failure.value = errorMessage(error)
  }
  finally {
    deleting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :description="description"
    :dismissible="!deleting"
    :close="{ disabled: deleting }"
    :ui="{ footer: 'justify-end' }"
  >
    <template v-if="hint || failure" #body>
      <div class="space-y-4">
        <p v-if="hint" class="text-sm">
          {{ hint }}
        </p>
        <UAlert v-if="failure" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="failure" />
      </div>
    </template>
    <template #footer>
      <UButton label="취소" color="neutral" variant="outline" :disabled="deleting" @click="open = false" />
      <UButton label="삭제" color="error" :loading="deleting" @click="remove" />
    </template>
  </UModal>
</template>
