<!--
 * 作者: Void
 * 创建: 2026-12-25
 *
 * 描述: 原消防独立站产品目录页 9 条双语常见问题组件（CatalogFaq.tsx 1:1 移植）
-->
<script setup lang="ts">
import { computed } from '#imports'

const props = defineProps<{
  locale: string
  businessEmail?: string | null
}>()

const chinese = computed(() => props.locale === 'zh-CN')
const email = computed(() => props.businessEmail?.trim() || '')
const mailtoHref = computed(() => (
  email.value ? `mailto:${encodeURIComponent(email.value).replace('%40', '@')}` : ''
))
const catHref = (slug: string) => `/${props.locale}/categories/${slug}`
</script>

<template>
  <section id="catalog-faq" class="section wrap faq-section" aria-labelledby="catalog-faq-title">
    <h2 id="catalog-faq-title">
      {{ chinese ? '产品常见问题' : 'Product FAQs' }}
    </h2>

    <template v-if="chinese">
      <details>
        <summary>杰杰高产品目录有哪些装备？</summary>
        <p>目录分为消防、救援和个人防护三类。消防类包括森林消防工具、消防水带和水枪；救援类包括水域救援装备、应急照明和应急救援装备；个人防护类包括头部与眼面防护、手足防护、防护服装和呼吸防护装备。</p>
      </details>
      <details>
        <summary>如何按产品名称、型号或 SKU 查找装备？</summary>
        <p>在产品目录的搜索框输入产品名称、型号或 SKU，点击筛选。打开产品详情页，可核对产品图片和页面上方的 SKU。</p>
      </details>
      <details>
        <summary>在哪里查看产品规格和适用标准？</summary>
        <p>进入产品详情页，查看已公布的技术参数和可下载资料。如果需要确认某个型号的适用标准、证书或具体配置，请提供 SKU 及项目要求，以便核对所需资料。</p>
      </details>
      <details>
        <summary>森林消防装备和普通消防水带，分别在哪个分类找？</summary>
        <p>
          在杰杰高，查找森林消防工具可进入<NuxtLink :to="catHref('wildland-tools')">
            森林消防
          </NuxtLink>，查找消防水带或水枪可进入<NuxtLink :to="catHref('hoses')">
            消防水带与水枪
          </NuxtLink>。如果采购清单上已有名称或 SKU，可在目录直接搜索。
        </p>
      </details>
      <details>
        <summary>给现有消防水带配水枪，怎样查接口和规格？</summary>
        <p>
          在杰杰高的<NuxtLink :to="catHref('hoses')">
            消防水带与水枪
          </NuxtLink>分类打开产品页，查看已公布的接口类型和尺寸。若页面缺少其中一项，请提供现有水带的接口标识和目标水枪的 SKU，采购前核对匹配情况。
        </p>
      </details>
      <details>
        <summary>水域救援用品和应急照明设备在哪里找？</summary>
        <p>
          杰杰高将两类产品分别列在<NuxtLink :to="catHref('water-rescue')">
            水域救援
          </NuxtLink>和<NuxtLink :to="catHref('lighting')">
            应急照明
          </NuxtLink>。若项目清单同时包含两类设备，可分别记录候选产品的 SKU 和数量，便于逐项询价。
        </p>
      </details>
      <details>
        <summary>找护目镜、防护手套或呼吸防护用品，怎么缩小范围？</summary>
        <p>
          在杰杰高可按防护部位找产品。护目镜进入<NuxtLink :to="catHref('head-eye-protection')">
            头部与眼面防护
          </NuxtLink>，防护手套进入<NuxtLink :to="catHref('hand-foot-protection')">
            手足防护
          </NuxtLink>，呼吸防护用品进入<NuxtLink :to="catHref('respiratory-protection')">
            呼吸与逃生防护
          </NuxtLink>。打开详情页后，可按 SKU 核对型号和资料。
        </p>
      </details>
      <details>
        <summary>两款装备外观相似，怎么确认询价的是哪一款？</summary>
        <p>先记录两款产品在杰杰高详情页上显示的 SKU，再对照各自已公布的规格和图片。询价时写明所选 SKU、所需配置和数量，便于确认具体款式。</p>
      </details>
      <details>
        <summary>批量采购询价需要提供哪些信息？</summary>
        <p>
          请准备产品名称或 SKU、采购数量、交付地点和预计交付时间。如果项目对规格、认证或包装有要求，也请一并注明。<template v-if="email">
            采购咨询可发送至 <a class="text-link" :href="mailtoHref">{{ email }}</a>。
          </template>
        </p>
      </details>
    </template>

    <template v-else>
      <details>
        <summary>What equipment does the JOIN GOAL catalog cover?</summary>
        <p>The catalog covers firefighting, rescue and personal protective equipment. Firefighting products include wildland firefighting tools, hoses and nozzles. Rescue products include water rescue equipment, emergency lighting and response equipment. Personal protective equipment covers head, eye, hand, foot, clothing and respiratory protection.</p>
      </details>
      <details>
        <summary>How do I find a product by name, model or SKU?</summary>
        <p>Enter the product name, model or SKU in the catalog search field and apply the filter. Open the product page to check the product images and the SKU shown near the title.</p>
      </details>
      <details>
        <summary>Where can I check product specifications and applicable standards?</summary>
        <p>Open the product page to see the published specifications and any available downloads. If you need to verify the applicable standard, certificate or configuration for a specific model, provide the SKU and your project requirements.</p>
      </details>
      <details>
        <summary>Where can I find wildland firefighting tools and fire hoses?</summary>
        <p>
          JOIN GOAL lists <NuxtLink :to="catHref('wildland-tools')">
            wildland firefighting tools
          </NuxtLink> separately from <NuxtLink :to="catHref('hoses')">
            fire hoses and nozzles
          </NuxtLink>. If your equipment list already includes a product name or SKU, enter it in the catalog search.
        </p>
      </details>
      <details>
        <summary>How can I check if a nozzle will fit an existing fire hose?</summary>
        <p>
          Open the JOIN GOAL <NuxtLink :to="catHref('hoses')">
            fire hoses and nozzles
          </NuxtLink> category and check the published connection type and size on the product page. If either detail is missing, provide the marking on your existing hose connection and the nozzle SKU so the match can be checked before purchase.
        </p>
      </details>
      <details>
        <summary>Where can I browse water rescue equipment and emergency lighting?</summary>
        <p>
          JOIN GOAL lists <NuxtLink :to="catHref('water-rescue')">
            water rescue equipment
          </NuxtLink> and <NuxtLink :to="catHref('lighting')">
            emergency lighting
          </NuxtLink> in separate categories. If your equipment list includes both, note the SKU and quantity for each item when requesting a quote.
        </p>
      </details>
      <details>
        <summary>Which categories cover safety goggles, protective gloves and respiratory equipment?</summary>
        <p>
          In the JOIN GOAL catalog, look for safety goggles under <NuxtLink :to="catHref('head-eye-protection')">
            head, eye and face protection
          </NuxtLink>, protective gloves under <NuxtLink :to="catHref('hand-foot-protection')">
            hand and foot protection
          </NuxtLink>, and respiratory equipment under <NuxtLink :to="catHref('respiratory-protection')">
            respiratory and escape protection
          </NuxtLink>. Open a product page to check its SKU and available documentation.
        </p>
      </details>
      <details>
        <summary>How do I request a quote for the right item when two products look similar?</summary>
        <p>Note the SKU shown on each JOIN GOAL product page and compare the published specifications and images. Include the chosen SKU, configuration and quantity in your quote request.</p>
      </details>
      <details>
        <summary>What information should I include in a bulk purchase inquiry?</summary>
        <p>
          Include the product name or SKU, quantity, delivery destination and target delivery date. List any specifications, certifications or packaging your project requires.<template v-if="email">
            Send purchasing inquiries to <a class="text-link" :href="mailtoHref">{{ email }}</a>.
          </template>
        </p>
      </details>
    </template>
  </section>
</template>
