<!--
  作者: Void
  创建: 2026-12-26

  描述: 悬浮助手的固定猫耳形象，按输出状态切换表情并跟随鼠标视线。
-->
<template>
  <svg
    ref="avatar"
    class="orb-avatar"
    :data-face="state"
    viewBox="0 0 240 240"
    aria-hidden="true"
  >
    <defs>
      <linearGradient
        id="tf-orb-porcelain"
        x1=".33"
        y1=".04"
        x2=".68"
        y2="1"
      >
        <stop stop-color="#fff" />
        <stop offset=".44" stop-color="#f7fdfd" />
        <stop offset=".76" stop-color="#e1eff1" />
        <stop offset=".93" stop-color="#bfd6db" />
        <stop offset="1" stop-color="#e8f7f7" />
      </linearGradient>
      <linearGradient id="tf-orb-rim" x2=".42" y2="1">
        <stop stop-color="#e0f3f3" />
        <stop offset=".43" stop-color="#bdd6db" />
        <stop offset=".88" stop-color="#91acb4" />
        <stop offset="1" stop-color="#b4ced0" />
      </linearGradient>
      <linearGradient
        id="tf-orb-teal"
        x1=".18"
        y1=".1"
        x2=".75"
        y2=".92"
      >
        <stop stop-color="#75f2dc" />
        <stop offset=".3" stop-color="#2cd6bb" />
        <stop offset=".7" stop-color="#0d9488" />
        <stop offset="1" stop-color="#11635f" />
      </linearGradient>
      <linearGradient id="tf-orb-inside" x2=".28" y2="1">
        <stop stop-color="#0e817c" />
        <stop offset=".58" stop-color="#24cbb6" />
        <stop offset="1" stop-color="#85f7df" />
      </linearGradient>
      <linearGradient id="tf-orb-edge" x2="0" y2="1">
        <stop stop-color="#66808c" />
        <stop offset=".25" stop-color="#aec6cc" />
        <stop offset=".92" stop-color="#fff" />
      </linearGradient>
      <radialGradient id="tf-orb-glass" cx=".55" cy=".45" r=".63">
        <stop stop-color="#0a1724" />
        <stop offset=".72" stop-color="#112632" />
        <stop offset=".92" stop-color="#21404b" />
        <stop offset="1" stop-color="#315864" />
      </radialGradient>
      <linearGradient
        id="tf-orb-shine"
        x1=".35"
        y1=".04"
        x2=".47"
        y2="1"
      >
        <stop stop-color="#d2ffff" stop-opacity=".21" />
        <stop offset=".8" stop-color="#bde5f0" stop-opacity="0" />
      </linearGradient>
      <linearGradient id="tf-orb-light" x2=".1" y2="1">
        <stop stop-color="#dbfff9" />
        <stop offset=".44" stop-color="#5af9df" />
        <stop offset="1" stop-color="#20d7c1" />
      </linearGradient>
      <filter
        id="tf-orb-led"
        x="-90%"
        y="-90%"
        width="280%"
        height="280%"
      >
        <feGaussianBlur stdDeviation="4" />
      </filter>
      <g id="tf-orb-ear">
        <path d="M30 98C26 77 24 31 38 23Q50 16 93 53L74 93Z" fill="url(#tf-orb-porcelain)" stroke="url(#tf-orb-rim)" stroke-width="1.6" />
        <path d="M41 76Q37 36 45 36C50 35 65 47 74 56Z" fill="url(#tf-orb-inside)" />
        <path
          d="M32 58Q33 26 43 26"
          fill="none"
          stroke="white"
          stroke-width="3"
          stroke-linecap="round"
        />
      </g>
      <g id="tf-orb-pod">
        <rect
          x="3"
          y="104"
          width="39"
          height="61"
          rx="17"
          fill="url(#tf-orb-teal)"
          stroke="#228a84"
          stroke-width="1.2"
        />
        <path
          d="M8 137v-15q0-11 11-13"
          fill="none"
          stroke="#c6fff7"
          stroke-opacity=".7"
          stroke-linecap="round"
          stroke-width="2"
        />
        <rect
          x="14"
          y="97"
          width="29"
          height="75"
          rx="14"
          fill="url(#tf-orb-porcelain)"
          stroke="url(#tf-orb-rim)"
        />
      </g>
      <path id="tf-orb-visor" d="M120 73C174 73 200 86 200 132S169 189 120 189 40 178 40 132 66 73 120 73Z" />
      <g id="tf-orb-pixel">
        <rect
          x="-10"
          y="-19"
          width="20"
          height="38"
          rx="10"
          fill="#2cfddd"
          opacity=".42"
          filter="url(#tf-orb-led)"
        />
        <rect
          x="-9.5"
          y="-18.5"
          width="19"
          height="37"
          rx="9.5"
          fill="url(#tf-orb-light)"
        />
        <ellipse
          cx="-2"
          cy="-11"
          rx="4.4"
          ry="3.6"
          fill="white"
          opacity=".72"
        />
      </g>
      <path id="tf-orb-star-eye" d="M0-21C4-7 7-5 20 0 7 4 5 7 0 21-5 7-7 4-20 0-7-5-4-7 0-21Z" />
      <g id="tf-orb-spark-eye" class="orb-star">
        <use
          href="#tf-orb-star-eye"
          fill="#19fbd3"
          stroke="#20e5ce"
          stroke-width="6"
          stroke-linejoin="round"
          filter="url(#tf-orb-led)"
        />
        <use
          href="#tf-orb-star-eye"
          fill="#ecfffa"
          stroke="#4dfce0"
          stroke-width="4"
          stroke-linejoin="round"
        />
      </g>
    </defs>
    <g class="orb-head" :style="{ transform: headTransform }">
      <use href="#tf-orb-ear" />
      <use href="#tf-orb-ear" transform="translate(240 0) scale(-1 1)" />
      <use href="#tf-orb-pod" />
      <use href="#tf-orb-pod" transform="translate(240 0) scale(-1 1)" />
      <path d="M120 42C191 42 221 73 221 132 221 194 183 214 120 214S19 194 19 132C19 73 49 42 120 42Z" fill="url(#tf-orb-porcelain)" stroke="url(#tf-orb-rim)" stroke-width="1.6" />
      <path
        d="M32 94Q46 47 119 46T208 94"
        fill="none"
        stroke="white"
        stroke-opacity=".92"
        stroke-width="3"
      />
      <path
        d="M72 202Q120 216 168 202"
        stroke="#fff"
        stroke-opacity=".65"
        stroke-width="2"
        fill="none"
        stroke-linecap="round"
      />
      <rect
        x="109"
        y="54"
        width="22"
        height="6"
        rx="3"
        fill="#c6dcdf"
      />
      <rect
        x="110"
        y="55"
        width="20"
        height="4.5"
        rx="2.25"
        fill="url(#tf-orb-teal)"
      />
      <use href="#tf-orb-visor" fill="url(#tf-orb-glass)" stroke="url(#tf-orb-edge)" stroke-width="6" />
      <use href="#tf-orb-visor" fill="none" stroke="#102f39" stroke-width="2.5" />
      <path d="M48 125Q48 78 120 78T192 114Q103 88 48 148Z" fill="url(#tf-orb-shine)" />
      <path
        d="M59 99Q71 84 99 83"
        fill="none"
        stroke="#e2ffff"
        stroke-width="2.5"
        stroke-opacity=".2"
        stroke-linecap="round"
      />
      <g ref="gaze" class="orb-gaze">
        <g ref="eyes" class="orb-eyes">
          <g v-if="state === 'curious'">
            <g transform="translate(87 124) scale(1.08 .92)"><use class="orb-blink" href="#tf-orb-pixel" /></g>
            <g transform="translate(153 129) scale(1.15 .56)"><use class="orb-blink" href="#tf-orb-pixel" /></g>
          </g>
          <g
            v-else-if="state === 'deep'"
            stroke="url(#tf-orb-light)"
            stroke-width="7"
            stroke-linecap="round"
            fill="none"
          >
            <path d="M70 127C75 141 96 141 101 127M139 127C144 141 165 141 170 127" />
          </g>
          <g v-else-if="state === 'inspect'">
            <rect
              x="64"
              y="124"
              width="39"
              height="10"
              rx="5"
              fill="url(#tf-orb-light)"
            />
            <circle
              cx="150"
              cy="127"
              r="29"
              fill="none"
              stroke="#3ce6cf"
              stroke-width="2.5"
            />
            <circle
              cx="150"
              cy="127"
              r="22"
              fill="#0d323f"
              stroke="#5dfbe1"
              stroke-width="2.6"
            />
            <path
              class="orb-lens"
              d="M121 127a29 29 0 0 1 29-29"
              fill="none"
              stroke="#d5fff8"
              stroke-width="3.6"
              stroke-linecap="round"
            />
            <circle
              cx="155"
              cy="125"
              r="12"
              fill="#2ff7cf"
              opacity=".5"
              filter="url(#tf-orb-led)"
            />
            <circle cx="155" cy="125" r="11" fill="url(#tf-orb-light)" />
            <circle cx="161" cy="118" r="4.5" fill="white" />
          </g>
          <g v-else-if="state === 'done'">
            <use href="#tf-orb-spark-eye" x="87" y="125" />
            <use href="#tf-orb-spark-eye" x="153" y="125" />
          </g>
          <g v-else>
            <g transform="translate(85 127)"><use class="orb-blink" href="#tf-orb-pixel" /></g>
            <g transform="translate(155 127)"><use class="orb-blink" href="#tf-orb-pixel" /></g>
          </g>
        </g>
        <g
          v-if="state === 'curious'"
          fill="none"
          stroke="url(#tf-orb-light)"
          stroke-linecap="round"
          stroke-width="5.8"
        >
          <path class="orb-lift" d="M71 103Q84 89 98 94" />
          <path d="M114 145C124 139 131 148 121 152C131 155 125 164 115 160" />
        </g>
        <g v-else-if="state === 'deep'">
          <g fill="none" stroke="#62f6dc" stroke-width="6" stroke-linecap="round">
            <path d="M87 104L104 111M136 111L153 104" />
            <path d="M111 156C118 146 124 159 132 147" />
          </g>
          <g fill="url(#tf-orb-light)">
            <circle class="orb-dot" cx="157" cy="98" r="2.65" />
            <circle class="orb-dot" cx="165" cy="93.5" r="3.5" />
            <circle class="orb-dot" cx="174" cy="89" r="4.2" />
          </g>
        </g>
        <g
          v-else-if="state === 'inspect'"
          fill="none"
          stroke="#64f9e0"
          stroke-width="5.2"
          stroke-linecap="round"
        >
          <path class="orb-lift" d="M76 103Q87 111 101 113" />
          <path d="M101 163q6-7 12-3t12-3" />
        </g>
        <g v-else-if="state === 'done'">
          <path d="M110 146Q120 149 130 146Q128 161 120 161T110 146Z" fill="url(#tf-orb-light)" />
          <path
            d="M70 99Q83 89 96 94"
            fill="none"
            stroke="url(#tf-orb-light)"
            stroke-width="5"
            stroke-linecap="round"
          />
        </g>
        <g v-else-if="state === 'attention'">
          <ellipse
            cx="120"
            cy="152"
            rx="6"
            ry="7"
            fill="url(#tf-orb-light)"
          />
          <path
            d="M72 101Q79 95 92 96M148 96Q161 95 168 101"
            stroke="#6cfbe3"
            stroke-width="5"
            stroke-linecap="round"
            fill="none"
          />
        </g>
        <g v-else>
          <path
            d="M110 149Q120 161 130 149"
            stroke="#64f9e0"
            stroke-width="5.2"
            stroke-linecap="round"
            fill="none"
          />
        </g>
        <path
          :d="state === 'inspect' ? 'M65 151h10m96 7h9' : 'M65 151h10m90 0h10'"
          stroke="#4bdcc9"
          opacity=".56"
          stroke-linecap="round"
          stroke-width="4.2"
        />
      </g>
    </g>
    <g v-if="state === 'curious'" stroke="#17bda5" stroke-width="3.4" fill="var(--n1-card-bg)">
      <circle class="orb-thought" cx="57" cy="7" r="6" />
      <circle class="orb-thought" cx="39" cy="-8" r="10.5" />
    </g>
    <g v-else-if="state === 'done'" class="orb-bulb">
      <g
        transform="translate(213 21) rotate(18)"
        fill="none"
        stroke="#ffbf17"
        stroke-width="4.3"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle
          r="15"
          fill="#ffda4e"
          opacity=".34"
          stroke="none"
          filter="url(#tf-orb-led)"
        />
        <path d="M-5 10C-5 4-12 4-12-4A12 12 0 1 1 12-4C12 4 5 4 5 10Z" fill="#fff9d1" />
        <path d="M-4 16H4M0-24V-31M-18-17L-23-22M18-17L23-22M19 1L26 3M-19 1L-26 3" />
      </g>
    </g>
  </svg>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'

import type { OrbExpression } from '@/stores/assistant'

const props = defineProps<{ state: OrbExpression }>()
const angles: Partial<Record<OrbExpression, number>> = { curious: 9, inspect: -3, done: -7 }
const angle = computed(() => angles[props.state] ?? 0)
const headTransform = computed(() => props.state === 'deep' ? 'translateY(4px)' : `rotate(${angle.value}deg)`)

const avatar = useTemplateRef<SVGSVGElement>('avatar')
const gaze = useTemplateRef<SVGGElement>('gaze')
const eyes = useTemplateRef<SVGGElement>('eyes')
let frame = 0
let cursor: { x: number, y: number } | null = null

// 按帧读取最新位置，直接移动面屏内的两层 SVG，避免触发工作台重渲染。
function follow(event: PointerEvent) {
  if (event.pointerType === 'touch')
    return
  cursor = { x: event.clientX, y: event.clientY }
  updateGaze()
}

function updateGaze() {
  if (props.state === 'deep') {
    resetGaze()
    return
  }
  if (!cursor || frame)
    return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (!cursor || !avatar.value || !eyes.value || !gaze.value)
      return
    const rect = avatar.value.getBoundingClientRect()
    // 将指针换算到旋转后的面屏坐标，镜片和星星眼的活动范围更小。
    const x = cursor.x - rect.left - rect.width / 2
    const y = cursor.y - rect.top - rect.height * 127 / 240
    const radians = angle.value * Math.PI / 180
    const dx = x * Math.cos(radians) + y * Math.sin(radians)
    const dy = y * Math.cos(radians) - x * Math.sin(radians)
    const distance = Math.hypot(dx, dy, 48)
    const range = props.state === 'inspect' ? 0.36 : props.state === 'done' ? 0.55 : 1
    eyes.value.style.transform = `translate(${9.5 * range * dx / distance}px, ${8 * range * dy / distance}px)`
    gaze.value.style.transform = `translate(${5 * dx / distance}px, ${4 * dy / distance}px)`
  })
}

watch(() => props.state, updateGaze, { flush: 'post' })

function leave() {
  cursor = null
  resetGaze()
}

function resetGaze() {
  cancelAnimationFrame(frame)
  frame = 0
  eyes.value?.style.removeProperty('transform')
  gaze.value?.style.removeProperty('transform')
}

onMounted(() => {
  window.addEventListener('pointermove', follow, { passive: true, capture: true })
  window.addEventListener('blur', leave)
  document.documentElement.addEventListener('pointerleave', leave)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', follow, true)
  window.removeEventListener('blur', leave)
  document.documentElement.removeEventListener('pointerleave', leave)
  resetGaze()
})
</script>

<style scoped>
.orb-avatar {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  filter: drop-shadow(0 3px 4px rgb(18 52 66 / 22%));
}

.orb-gaze {
  transition: transform 0.14s ease-out;
}

.orb-eyes {
  transition: transform 0.075s ease-out;
}

.orb-head {
  transform-origin: 120px 126px;
  transition: transform 0.42s cubic-bezier(0.22, 0.88, 0.27, 1.18);
}

.orb-lift {
  animation: orb-raise-brow 2.6s ease-in-out infinite;
}
@keyframes orb-raise-brow {
  0%,
  65%,
  100% {
    transform: translateY(0);
  }
  80% {
    transform: translateY(-5px);
  }
}
.orb-thought {
  animation: orb-drift 2.4s ease-in-out infinite;
}
.orb-thought + .orb-thought {
  animation-delay: -0.5s;
}
@keyframes orb-drift {
  50% {
    transform: translateY(-4px);
  }
}
.orb-dot {
  animation: orb-dot 1.6s ease-in-out infinite;
  transform-box: fill-box;
  transform-origin: center;
}
.orb-dot:nth-child(2) {
  animation-delay: 0.2s;
}
.orb-dot:nth-child(3) {
  animation-delay: 0.4s;
}
@keyframes orb-dot {
  0%,
  68%,
  100% {
    opacity: 0.62;
    transform: scale(0.86);
  }
  32% {
    opacity: 1;
    transform: scale(1.1);
  }
}
.orb-lens {
  transform-origin: 150px 127px;
  animation: orb-scan 2.2s linear infinite;
}
@keyframes orb-scan {
  to {
    transform: rotate(1turn);
  }
}
.orb-bulb {
  transform-origin: 212px 22px;
  animation: orb-light-up 0.5s ease-out;
}
@keyframes orb-light-up {
  0% {
    transform: scale(0.1);
  }
  70% {
    transform: scale(1.14);
  }
  100% {
    transform: scale(1);
  }
}
.orb-star {
  transform-box: fill-box;
  transform-origin: center;
  animation: orb-twinkle 2s ease-in-out infinite;
}
@keyframes orb-twinkle {
  50% {
    transform: scale(0.9);
  }
}

.orb-blink {
  transform-box: fill-box;
  transform-origin: center;
  animation: orb-blink 5.6s linear infinite;
}

@keyframes orb-blink {
  0%,
  53%,
  57%,
  100% {
    transform: scaleY(1);
  }
  55% {
    transform: scaleY(0.095);
  }
}

@media (prefers-reduced-motion: reduce) {
  .orb-avatar * {
    animation: none;
  }

  .orb-head,
  .orb-gaze,
  .orb-eyes {
    transition: none;
  }
}
</style>
