<!--
  作者: Void
  创建: 2026-12-19

  描述: 全站获客服务密钥轮换与回复分析授权
-->
<template>
  <el-drawer
    :model-value="true"
    title="获客服务配置"
    size="min(570px, 100vw)"
    append-to-body
    :before-close="close"
    @closed="emit('close')"
  >
    <div v-loading="busy" class="settings">
      <div class="line">
        <span>所有站点共享 · 保存后下次调用生效</span>
        <el-button link type="primary" :disabled="busy" @click="load">
          刷新状态
        </el-button>
      </div>
      <el-alert
        v-if="!secure"
        type="warning"
        show-icon
        :closable="false"
        title="当前连接未加密"
        description="请通过 HTTPS 或本机 SSH 隧道登录后录入密钥。"
      />
      <template v-if="state">
        <section v-for="service in state.services" :key="service.name" :aria-label="info[service.name].title">
          <div class="line">
            <h3>{{ info[service.name].title }}</h3>
            <el-tag :type="service.enabled ? 'success' : 'info'" size="small">
              {{ statusLabel(service) }}
            </el-tag>
          </div>
          <p>{{ info[service.name].usage }} · 每日上限 {{ service.daily }} 点</p>
          <div class="line">
            <small>{{ sourceLabel(service) }}</small>
            <a :href="info[service.name].url" target="_blank" rel="noopener noreferrer">获取 API Key ↗</a>
          </div>
          <div v-if="editing === service.name" class="edit">
            <el-input
              v-model="secret"
              type="password"
              :aria-label="info[service.name].title + ' API Key'"
              autocomplete="new-password"
              placeholder="粘贴新的 API Key"
              @keyup.enter="save(service)"
            />
            <p v-if="secret && !valid" class="warning">
              请输入 8 至 512 位有效密钥，不能包含空格、换行或测试占位值。
            </p>
            <div class="actions">
              <el-button type="primary" :disabled="!valid || busy" @click="save(service)">
                保存密钥
              </el-button>
              <el-button :disabled="busy" @click="reset()">
                取消
              </el-button>
            </div>
          </div>
          <div v-else class="actions">
            <el-button type="primary" plain :disabled="!secure || busy" @click="reset(service.name)">
              {{ service.configured ? '替换密钥' : '配置密钥' }}
            </el-button>
            <el-button v-if="service.configured || service.mode === 'custom'" link type="danger" @click="changeMode(service, 'off')">
              {{ service.mode === 'custom' ? '清除并停用' : '停用' }}
            </el-button>
            <el-button v-if="service.mode !== 'inherit'" link @click="changeMode(service, 'inherit')">
              恢复环境配置
            </el-button>
          </div>
        </section>
        <section aria-label="AI 回复分析">
          <div class="line">
            <h3>AI 回复分析</h3>
            <el-switch
              :model-value="state.replyAi.enabled"
              aria-label="AI 回复分析"
              :disabled="busy"
              @change="toggleAi($event ? 'on' : 'off')"
            />
          </div>
          <p>开启后，系统将裁剪和脱敏后的客户回复发送给增长模型，辅助识别意向和询价需求。关闭后仍保留本地规则分析。</p>
          <p v-if="!state.replyAi.modelReady" class="warning">
            当前没有启用的增长模型，仅使用本地规则。可在「增长运营 → AI 文案草稿」配置模型。
          </p>
          <div class="line">
            <small>环境默认{{ state.replyAi.environment ? '开启' : '关闭' }} · {{ state.replyAi.mode === 'inherit' ? '跟随环境' : '后台指定' }}</small>
            <el-button v-if="state.replyAi.mode !== 'inherit'" link @click="toggleAi('inherit')">
              恢复环境配置
            </el-button>
          </div>
        </section>
        <p>密钥加密保存后无法查看。保存不会请求供应商或消耗点数，请以实际调用结果为准。</p>
      </template>
      <el-empty v-else-if="!busy" description="读取失败，请刷新状态" />
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, ref } from 'vue'

import { settings, type Change, type Provider, type ServiceStatus, type Settings } from '@/api/growth/settings'

const emit = defineEmits<{ changed: []; close: [] }>()
const info = {
  hunter: { title: 'Hunter', usage: '采购联系人与邮箱验证', url: 'https://hunter.io/api-keys' },
  tavily: { title: 'Tavily', usage: '企业官网与渠道搜索', url: 'https://app.tavily.com/' },
  importyeti: { title: 'ImportYeti', usage: '美国进口商与海运记录', url: 'https://docs.importyeti.com/docs/getting-started' },
}
const secure = window.isSecureContext
const busy = ref(false)
const state = ref<Settings>()
const secret = ref('')
const editing = ref<Provider>()
const valid = computed(() => /^[!-~]{8,512}$/.test(secret.value.trim()) && secret.value.trim() !== 'test-api-key')

function statusLabel(service: ServiceStatus) {
  if (service.enabled) return '已配置'
  if (service.mode === 'off') return '已停用'
  if (service.configured) return '额度已关闭'
  return service.mode === 'custom' ? '请重新配置' : '未配置'
}

function sourceLabel(service: ServiceStatus) {
  if (service.mode === 'custom') return '使用后台密钥'
  if (service.mode === 'off') return '已禁止调用'
  return service.environment ? '使用环境密钥' : '环境未提供密钥'
}

function reset(name?: Provider) {
  secret.value = ''
  editing.value = name
}

function close(done: () => void) {
  if (busy.value) return
  reset()
  done()
}

async function load() {
  reset()
  busy.value = true
  try {
    state.value = await settings.read()
  } catch {
    state.value = undefined
  } finally {
    busy.value = false
  }
}

async function update(name: Provider | 'replyAi', change: Change) {
  if (busy.value) return
  busy.value = true
  reset()
  try {
    state.value = await settings.update(name, change)
    ElMessage.success('已更新全站获客配置')
    emit('changed')
  } catch {
    // 请求层展示错误，刷新服务状态以避免继续使用过期版本。
    await load()
  } finally {
    busy.value = false
  }
}

async function save(service: ServiceStatus) {
  if (!secure || !valid.value || editing.value !== service.name) return
  await update(service.name, { mode: 'custom', apiKey: secret.value.trim(), revision: service.revision })
}

async function confirmChange(message: string) {
  return ElMessageBox.confirm(message, '确认全站变更', {
    type: 'warning', confirmButtonText: '确认变更', cancelButtonText: '取消',
  }).then(() => true, () => false)
}

async function changeMode(service: ServiceStatus, mode: 'inherit' | 'off') {
  const action = mode === 'off' ? '停用服务' : service.environment ? '改用服务器环境密钥' : '恢复未配置状态'
  if (await confirmChange(info[service.name].title + ' 将' + action + '。已保存的后台密钥将被清除。'))
    await update(service.name, { mode, revision: service.revision })
}

async function toggleAi(mode: 'inherit' | 'on' | 'off') {
  const ai = state.value?.replyAi
  if (!ai) return
  const enable = mode === 'inherit' ? ai.environment : mode === 'on'
  if (enable && !await confirmChange('所有站点的脱敏客户回复可能发送至增长模型。请确认有权进行此类数据处理。')) return
  await update('replyAi', { mode, revision: ai.revision })
}

onMounted(load)
</script>

<style scoped>
.settings {
  min-height: 200px;
  font-size: 14px;
  color: var(--el-text-color-regular);
}
section {
  border-bottom: 1px solid var(--el-border-color-lighter);
  padding: 18px 0;
}
.line, .actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.line {
  justify-content: space-between;
}
.actions, .edit, .el-alert {
  margin-top: 12px;
}
.actions :deep(.el-button) {
  margin-left: 0;
}
h3 {
  font-size: 16px;
  margin: 0;
  color: var(--el-text-color-primary);
}
small, p, a {
  font-size: 13px;
  line-height: 1.65;
}
p {
  margin: 6px 0;
}
a {
  color: var(--el-color-primary);
}
.warning {
  color: var(--el-color-warning-dark-2);
}
</style>
