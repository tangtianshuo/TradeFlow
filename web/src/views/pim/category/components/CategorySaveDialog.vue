<!--
  作者: Void
  创建: 2026-12-11

  描述: 商品类目新增 / 编辑弹窗：支持上级类目树选择、双语名称、编码、排序与启停状态
-->
<template>
  <el-dialog
    v-model="visible"
    :title="form.id ? '编辑类目' : '新增类目'"
    width="520px"
    :close-on-click-modal="false"
    @closed="resetForm"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="100px"
    >
      <el-form-item label="上级类目" prop="parentId">
        <el-tree-select
          v-model="form.parentId"
          :data="parentTreeOptions"
          :props="{ label: 'label', value: 'id', children: 'children' }"
          check-strictly
          clearable
          placeholder="留空则为根类目"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item label="类目编码" prop="code">
        <el-input
          v-model="form.code"
          placeholder="如 cnc-machines"
          maxlength="64"
          :disabled="!!form.id"
        />
      </el-form-item>
      <el-form-item label="中文名称" prop="nameZh">
        <el-input v-model="form.nameZh" placeholder="如 数控机床" maxlength="100" />
      </el-form-item>
      <el-form-item label="英文名称" prop="nameEn">
        <el-input v-model="form.nameEn" placeholder="e.g. CNC Machines" maxlength="100" />
      </el-form-item>
      <el-form-item label="排序" prop="sort">
        <el-input-number
          v-model="form.sort"
          :min="0"
          :step="1"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item label="状态" prop="status">
        <el-radio-group v-model="form.status">
          <el-radio :value="1">
            启用
          </el-radio>
          <el-radio :value="0">
            停用
          </el-radio>
        </el-radio-group>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">
        取消
      </el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">
        确定
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { PimCategoryVO } from '@/api/pim/category'
import { createCategoryApi, formatI18nText, updateCategoryApi } from '@/api/pim/category'

interface CategoryOptionNode {
  id: string
  label: string
  disabled?: boolean
  children: CategoryOptionNode[]
}

const props = defineProps<{
  categories: PimCategoryVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const visible = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  id: undefined as string | undefined,
  parentId: null as string | null,
  code: '',
  nameZh: '',
  nameEn: '',
  sort: 0,
  status: 1,
})

const rules: FormRules = {
  code: [{ required: true, message: '请输入类目编码', trigger: 'blur' }],
  nameZh: [{ required: true, message: '请输入中文名称', trigger: 'blur' }],
  nameEn: [{ required: true, message: '请输入英文名称', trigger: 'blur' }],
}

/** 构造上级类目树（编辑态禁止选择自身作为上级防成环） */
const parentTreeOptions = computed<CategoryOptionNode[]>(() => {
  const mapNodes = (nodes: PimCategoryVO[], ancestorDisabled = false): CategoryOptionNode[] =>
    nodes.map((node) => {
      const isSelf = form.id !== undefined && node.id === form.id
      const disabled = ancestorDisabled || isSelf
      return {
        id: node.id,
        label: `${formatI18nText(node.nameI18n)} (${node.code})`,
        disabled,
        children: node.children ? mapNodes(node.children, disabled) : [],
      }
    })
  return mapNodes(props.categories)
})

function open(category?: PimCategoryVO, defaultParentId?: string | null): void {
  visible.value = true
  if (category) {
    form.id = category.id
    form.parentId = category.parentId
    form.code = category.code
    form.nameZh = category.nameI18n['zh-CN'] ?? ''
    form.nameEn = category.nameI18n.en ?? ''
    form.sort = category.sort
    form.status = category.status
  }
  else {
    form.parentId = defaultParentId ?? null
  }
}

function resetForm(): void {
  formRef.value?.resetFields()
  form.id = undefined
  form.parentId = null
  form.code = ''
  form.nameZh = ''
  form.nameEn = ''
  form.sort = 0
  form.status = 1
}

async function handleSubmit(): Promise<void> {
  const valid = await formRef.value?.validate().then(() => true).catch(() => false)
  if (!valid) {
    return
  }
  submitting.value = true
  try {
    const nameI18n = {
      'zh-CN': form.nameZh.trim(),
      en: form.nameEn.trim(),
    }
    if (form.id) {
      await updateCategoryApi(form.id, {
        parentId: form.parentId || null,
        code: form.code.trim(),
        nameI18n,
        sort: form.sort,
        status: form.status,
      })
      ElMessage.success('类目修改成功')
    }
    else {
      await createCategoryApi({
        parentId: form.parentId || null,
        code: form.code.trim(),
        nameI18n,
        sort: form.sort,
        status: form.status,
      })
      ElMessage.success('类目新增成功')
    }
    visible.value = false
    emit('saved')
  }
  finally {
    submitting.value = false
  }
}

defineExpose({ open })
</script>
