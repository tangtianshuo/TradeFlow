<!--
 * 作者: Void
 * 创建: 2026-12-11
 *
 * 描述: 独立站询盘清单抽屉组件：展示跨页面已选多 SKU 并支持直接提交询盘
-->
<script setup lang="ts">
import InquiryForm from '~/components/InquiryForm.vue'
import { useInquiryCart } from '~/composables/useInquiryCart'
import { useStorefrontContext } from '~/composables/useStorefrontContext'
import { getUiText } from '~/utils/i18n'

const { locale, resolveLink } = useStorefrontContext()
const { items, drawerOpen, closeDrawer, clearCart } = useInquiryCart()
</script>

<template>
  <Teleport to="body">
    <div v-if="drawerOpen" class="n1-drawer-backdrop" @click.self="closeDrawer">
      <aside class="n1-drawer" aria-label="Inquiry List">
        <div class="n1-drawer__head">
          <h2 class="n1-drawer__title">
            {{ getUiText(locale, 'inquiryCart') }}
          </h2>
          <div class="n1-drawer__head-actions">
            <button
              v-if="items.length > 0"
              type="button"
              class="n1-drawer__clear"
              @click="clearCart"
            >
              {{ getUiText(locale, 'clearList') }}
            </button>
            <button type="button" class="n1-drawer__close" @click="closeDrawer">
              &times;
            </button>
          </div>
        </div>

        <div class="n1-drawer__body">
          <div v-if="items.length === 0" class="n1-drawer__empty">
            <p>{{ getUiText(locale, 'emptyCart') }}</p>
            <NuxtLink
              :to="resolveLink('/products')"
              class="n1-btn n1-btn--primary"
              @click="closeDrawer"
            >
              {{ getUiText(locale, 'browseProducts') }}
            </NuxtLink>
          </div>

          <InquiryForm v-else compact />
        </div>
      </aside>
    </div>
  </Teleport>
</template>

<style scoped>
.n1-drawer-backdrop {
  position: fixed;
  inset: 0;
  background-color: rgba(15, 23, 42, 0.45);
  z-index: 60;
  display: flex;
  justify-content: flex-end;
}

.n1-drawer {
  width: min(560px, 100vw);
  height: 100%;
  background-color: var(--n1-color-bg);
  box-shadow: var(--n1-shadow-md);
  display: flex;
  flex-direction: column;
}

.n1-drawer__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  background-color: var(--n1-color-surface);
  border-bottom: 1px solid var(--n1-color-border);
}

.n1-drawer__title {
  margin: 0;
  font-size: 18px;
}

.n1-drawer__head-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.n1-drawer__clear {
  border: none;
  background: transparent;
  color: var(--n1-color-text-muted);
  font-size: 13px;
  cursor: pointer;
}

.n1-drawer__close {
  border: none;
  background: transparent;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
  color: var(--n1-color-text);
}

.n1-drawer__body {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}

.n1-drawer__empty {
  text-align: center;
  padding: 40px 20px;
  color: var(--n1-color-text-muted);
}
</style>
