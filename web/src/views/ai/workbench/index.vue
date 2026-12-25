<!--
  作者: Void
  创建: 2026-12-25

  描述: AI 智能对话工作台独立全屏路由页（/ai/workbench）：与全局右侧浮层共享 useAssistantStore 实时流状态
-->
<template>
  <div class="ai-workbench-page">
    <div class="workbench-card">
      <AiChatWorkspace mode="fullscreen" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted } from 'vue'

import AiChatWorkspace from '@/components/AiAssistant/AiChatWorkspace.vue'
import { useAssistantStore } from '@/stores/assistant'

defineOptions({ name: 'AiWorkbench' })

const store = useAssistantStore()

async function activateWorkbench(): Promise<void> {
  store.setWorkbenchActive(true)
  store.closePanel()
  await store.loadConversations()
  if (!store.activeConversationId && store.conversations.length > 0) {
    const first = store.conversations[0]
    if (first)
      await store.loadMessages(first.id)
  }
  else if (store.activeConversationId && store.messages.length === 0 && !store.streamingState?.active) {
    await store.loadMessages(store.activeConversationId)
  }
}

function deactivateWorkbench(): void {
  store.setWorkbenchActive(false)
}

onMounted(() => {
  void activateWorkbench()
})

onActivated(() => {
  void activateWorkbench()
})

onDeactivated(deactivateWorkbench)
onBeforeUnmount(deactivateWorkbench)
</script>

<style scoped>
.ai-workbench-page {
  padding: 12px;
  height: calc(100vh - var(--n1-header-height) - var(--n1-tags-bar-height) - 28px);
  min-height: 540px;
  display: flex;
  flex-direction: column;
}

.workbench-card {
  flex: 1;
  min-height: 0;
  display: flex;
  border: 1px solid var(--n1-card-border);
  border-radius: var(--n1-radius);
  overflow: hidden;
  background: var(--n1-card-bg);
  box-shadow: var(--n1-card-shadow);
}
</style>
