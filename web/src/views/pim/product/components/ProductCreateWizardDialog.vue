<!--
  作者: Void
  创建: 2026-12-25

  描述: 五步全链路向导式新增独立站产品弹窗（品类与基础图文 -> 动态参数与卖点 -> 图集与 PDF -> SKU 变体规格 -> 站点上架、草稿预览与一键发布）
-->
<template>
  <el-dialog
    v-model="visible"
    title="向导式新增独立站产品（5 步全链路防呆引导）"
    width="1020px"
    top="3vh"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :before-close="handleBeforeClose"
    @closed="handleClosed"
  >
    <el-steps
      :active="currentStep"
      finish-status="success"
      align-center
      class="wizard-steps"
    >
      <el-step title="1. 品类与基础图文" description="编码/材质/双语标题" />
      <el-step title="2. 动态规格与卖点" description="卡片与详情参数表" />
      <el-step title="3. 图集与规格书" description="上传封面/多图/PDF" />
      <el-step title="4. SKU 与变体" description="编码/起订量/颜色材质" />
      <el-step title="5. 站点上架与预览" description="绑分类/草稿预览/发布" />
    </el-steps>

    <div class="wizard-body">
      <!-- ==================== 第 1 步：品类倾向与基础图文 ==================== -->
      <div v-show="currentStep === 0">
        <div class="preset-bar">
          <span class="preset-bar__label">选择产品品类倾向（自动为您准备常用规格模板）：</span>
          <el-radio-group v-model="selectedPreset" @change="handlePresetChange">
            <el-radio-button value="firefighting">
              消防与应急救援装备
            </el-radio-button>
            <el-radio-button value="drinkware">
              保温杯与日用器皿
            </el-radio-button>
            <el-radio-button value="custom">
              通用自定义品类
            </el-radio-button>
          </el-radio-group>
        </div>

        <el-form
          ref="step1FormRef"
          :model="spuForm"
          :rules="step1Rules"
          label-width="112px"
        >
          <el-row :gutter="14">
            <el-col :span="9">
              <el-form-item label="SPU 编码" prop="spuCode">
                <el-input
                  v-model="spuForm.spuCode"
                  placeholder="如 SPU-FIRE-18L"
                  maxlength="64"
                  :disabled="!!createdProductId"
                >
                  <template v-if="!createdProductId" #append>
                    <el-button @click="fillSuggestedSpuCode">
                      自动生成
                    </el-button>
                  </template>
                </el-input>
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="内部类目">
                <el-tree-select
                  v-model="spuForm.categoryId"
                  :data="categoryTreeOptions"
                  :props="{ label: 'label', value: 'id', children: 'children' }"
                  check-strictly
                  clearable
                  placeholder="可选：内部归档类目"
                  style="width: 100%"
                />
              </el-form-item>
            </el-col>
            <el-col :span="7">
              <el-form-item label="品牌 / 系列">
                <el-input v-model="spuForm.brandName" placeholder="如 Poenyhome" maxlength="80" />
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="14">
            <el-col :span="8">
              <el-form-item label="产品型号">
                <el-input v-model="spuForm.model" placeholder="如 SB-18L / POE-450" maxlength="120" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="厂商型号/编码">
                <el-input
                  v-model="spuForm.manufacturerModel"
                  placeholder="保温杯卡片角标优先展示"
                  maxlength="120"
                />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="主材质">
                <el-select
                  v-model="spuForm.material"
                  filterable
                  allow-create
                  default-first-option
                  clearable
                  placeholder="下拉选或输入新材质（联动筛选）"
                  style="width: 100%"
                >
                  <el-option
                    v-for="mat in PIM_MATERIAL_PRESETS"
                    :key="mat"
                    :label="mat"
                    :value="mat"
                  />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item label="应用场景标签">
            <el-select
              v-model="spuForm.applications"
              multiple
              filterable
              allow-create
              default-first-option
              clearable
              placeholder="选择或直接输入回车创建场景标签（自动聚合成独立站左侧 Application 筛选项）"
              style="width: 100%"
            >
              <el-option
                v-for="app in PIM_APPLICATION_PRESETS"
                :key="app"
                :label="app"
                :value="app"
              />
            </el-select>
          </el-form-item>

          <div class="bilingual-grid">
            <div class="bilingual-col">
              <div class="bilingual-col__title">
                英文内容 (English — 海外买家主视图)
              </div>
              <el-form-item label="英文产品名" prop="nameEn" label-width="95px">
                <el-input
                  v-model="spuForm.nameEn"
                  placeholder="如 450mL Double-Wall Stainless Tumbler"
                  maxlength="160"
                />
              </el-form-item>
              <el-form-item label="英文摘要" prop="summaryEn" label-width="95px">
                <el-input
                  v-model="spuForm.summaryEn"
                  type="textarea"
                  :rows="2"
                  placeholder="必填：商品列表卡片与详情首屏摘要"
                />
              </el-form-item>
              <el-form-item label="英文详情" label-width="95px">
                <el-input
                  v-model="spuForm.descriptionEn"
                  type="textarea"
                  :rows="4"
                  placeholder="空行分段；产品概览与技术细节介绍"
                />
              </el-form-item>
            </div>

            <div class="bilingual-col">
              <div class="bilingual-col__title">
                中文内容 (简体中文 — 双语站点与内部对照)
              </div>
              <el-form-item label="中文产品名" prop="nameZh" label-width="95px">
                <el-input
                  v-model="spuForm.nameZh"
                  placeholder="如 450mL 双层真空不锈钢保温杯"
                  maxlength="160"
                />
              </el-form-item>
              <el-form-item label="中文摘要" label-width="95px">
                <el-input
                  v-model="spuForm.summaryZh"
                  type="textarea"
                  :rows="2"
                  placeholder="若要在中文版站点展示，请填写中文核心摘要"
                />
              </el-form-item>
              <el-form-item label="中文详情" label-width="95px">
                <el-input
                  v-model="spuForm.descriptionZh"
                  type="textarea"
                  :rows="4"
                  placeholder="空行分段；中文产品详情描述"
                />
              </el-form-item>
            </div>
          </div>
        </el-form>
      </div>

      <!-- ==================== 第 2 步：动态规格参数与首屏卖点 ==================== -->
      <div v-show="currentStep === 1">
        <div class="card-preview-banner">
          <span class="card-preview-banner__tag">独立站商品卡片实时预览</span>
          <span class="card-preview-banner__text">{{ liveCardPreviewText }}</span>
        </div>

        <div class="wizard-section-header">
          <div>
            <strong>产品级动态技术参数表</strong>
            <span class="wizard-section-sub">（排名前 2 行自动上商品卡片；全量渲染至详情页技术参数表与分类横向对比）</span>
          </div>
          <div class="wizard-section-actions">
            <el-button type="primary" plain size="small" @click="addParameterRow()">
              + 新增自定义参数行
            </el-button>
            <el-dropdown @command="applyParameterTemplate">
              <el-button size="small">
                追加常用参数模板
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item
                    v-for="tpl in PIM_PARAMETER_TEMPLATES"
                    :key="tpl.key"
                    :command="tpl.key"
                  >
                    {{ tpl.label }}
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>

        <div v-if="spuForm.parameters.length === 0" class="wizard-empty-box">
          暂无技术参数，点击「+ 新增自定义参数行」或「追加常用参数模板」自由定义规格
        </div>
        <div v-else class="wizard-grid-table">
          <div class="param-grid-head">
            <span>顺位</span>
            <span>英文参数名 (en)</span>
            <span>中文参数名 (zh-CN)</span>
            <span>英文参数值 (en)</span>
            <span>中文参数值 (zh-CN)</span>
            <span>单位</span>
            <span>调序 / 删除</span>
          </div>
          <div
            v-for="(row, idx) in spuForm.parameters"
            :key="idx"
            class="param-grid-row"
          >
            <div class="rank-cell">
              <span>#{{ idx + 1 }}</span>
              <el-tag v-if="idx < 2" size="small" type="success">
                卡片
              </el-tag>
            </div>
            <el-input v-model="row.nameEn" placeholder="如 Capacity" />
            <el-input v-model="row.nameZh" placeholder="如 容量" />
            <el-input v-model="row.valueEn" placeholder="如 450" />
            <el-input v-model="row.valueZh" placeholder="留空自动同英文" />
            <el-input v-model="row.unit" placeholder="mL / L / mm" />
            <div class="inline-actions">
              <el-button link size="small" :disabled="idx === 0" @click="moveItem(spuForm.parameters, idx, -1)">
                上移
              </el-button>
              <el-button
                link
                size="small"
                :disabled="idx === spuForm.parameters.length - 1"
                @click="moveItem(spuForm.parameters, idx, 1)"
              >
                下移
              </el-button>
              <el-button link type="danger" size="small" @click="spuForm.parameters.splice(idx, 1)">
                删除
              </el-button>
            </div>
          </div>
        </div>

        <div class="wizard-section-header" style="margin-top: 18px">
          <div>
            <strong>详情页首屏对勾卖点清单</strong>
            <span class="wizard-section-sub">（展示在商品主图右侧的核心亮点，建议 3~5 条）</span>
          </div>
          <el-button type="primary" plain size="small" @click="addFeatureRow">
            + 新增卖点
          </el-button>
        </div>

        <div v-if="spuForm.features.length === 0" class="wizard-empty-box">
          可选：点击「+ 新增卖点」补充首屏核心优势条目
        </div>
        <div v-else class="wizard-grid-table">
          <div class="feat-grid-head">
            <span>#</span>
            <span>英文卖点 (en)</span>
            <span>中文卖点 (zh-CN)</span>
            <span>操作</span>
          </div>
          <div
            v-for="(feat, idx) in spuForm.features"
            :key="idx"
            class="feat-grid-row"
          >
            <span>#{{ idx + 1 }}</span>
            <el-input v-model="feat.en" placeholder="如 Food-grade 316 stainless steel liner" />
            <el-input v-model="feat.zh" placeholder="如 食品接触级 316 不锈钢内胆" />
            <div class="inline-actions">
              <el-button link size="small" :disabled="idx === 0" @click="moveItem(spuForm.features, idx, -1)">
                上移
              </el-button>
              <el-button
                link
                size="small"
                :disabled="idx === spuForm.features.length - 1"
                @click="moveItem(spuForm.features, idx, 1)"
              >
                下移
              </el-button>
              <el-button link type="danger" size="small" @click="spuForm.features.splice(idx, 1)">
                删除
              </el-button>
            </div>
          </div>
        </div>
      </div>

      <!-- ==================== 第 3 步：上传图集与 PDF 规格书 ==================== -->
      <div v-show="currentStep === 2">
        <el-alert
          :type="galleryAssets.length > 0 ? 'success' : 'warning'"
          :closable="false"
          show-icon
          style="margin-bottom: 14px"
          :title="
            galleryAssets.length > 0
              ? `已准备 ${galleryAssets.length} 张产品图（第 1 张将作为商品列表封面主图）`
              : '建议至少上传 1 张高清产品主图，首张图片将自动作为列表封面与详情首图'
          "
        />

        <div class="media-upload-row">
          <el-upload
            v-if="canManageMedia"
            multiple
            :show-file-list="false"
            accept=".jpg,.jpeg,.png,.webp,.gif"
            :http-request="handleWizardImageUpload"
          >
            <el-button type="primary" :loading="uploadingMedia">
              上传产品图片（支持多选）
            </el-button>
          </el-upload>

          <el-select
            v-model="pickedLibraryImageId"
            filterable
            clearable
            placeholder="或从统一素材库挑选已有图片..."
            style="width: 280px"
            @change="appendPickedLibraryImage"
          >
            <el-option
              v-for="item in availableImageAssets"
              :key="item.id"
              :label="item.originalFilename || item.storageKey"
              :value="item.id"
            />
          </el-select>

          <el-upload
            v-if="canManageMedia"
            multiple
            :show-file-list="false"
            accept=".pdf"
            :http-request="handleWizardPdfUpload"
          >
            <el-button plain :loading="uploadingMedia">
              上传 PDF 规格书 / 认证证书（可选）
            </el-button>
          </el-upload>
        </div>

        <div v-if="galleryAssets.length === 0" class="wizard-empty-box">
          点击上方「上传产品图片」直接上传商品主图与细节图
        </div>
        <div v-else class="wizard-gallery-grid">
          <div
            v-for="(asset, idx) in galleryAssets"
            :key="asset.id"
            class="wizard-gallery-card"
          >
            <div class="wizard-gallery-card__img-box">
              <img
                :src="getMediaAssetPublicUrl(asset) ?? ''"
                :alt="asset.originalFilename ?? ''"
                class="wizard-gallery-card__img"
              >
              <el-tag v-if="idx === 0" size="small" type="success" class="wizard-gallery-card__badge">
                封面主图
              </el-tag>
            </div>
            <div class="wizard-gallery-card__name" :title="asset.originalFilename ?? asset.storageKey">
              {{ asset.originalFilename || asset.storageKey }}
            </div>
            <div class="wizard-gallery-card__actions">
              <el-button
                v-if="idx > 0"
                link
                type="primary"
                size="small"
                @click="setGalleryCover(idx)"
              >
                设为主图
              </el-button>
              <el-button link size="small" :disabled="idx === 0" @click="moveItem(galleryAssets, idx, -1)">
                前移
              </el-button>
              <el-button
                link
                size="small"
                :disabled="idx === galleryAssets.length - 1"
                @click="moveItem(galleryAssets, idx, 1)"
              >
                后移
              </el-button>
              <el-button link type="danger" size="small" @click="galleryAssets.splice(idx, 1)">
                移除
              </el-button>
            </div>
          </div>
        </div>

        <div v-if="docAssets.length > 0" style="margin-top: 16px">
          <div class="wizard-sub-heading">
            已绑定的 PDF 规格书 / 文档（{{ docAssets.length }}）
          </div>
          <el-table :data="docAssets" border size="small">
            <el-table-column prop="originalFilename" label="PDF 文件名" min-width="260" />
            <el-table-column label="大小" width="110">
              <template #default="{ row }">
                {{ formatMediaFileSize(row.fileSize) }}
              </template>
            </el-table-column>
            <el-table-column label="操作" width="140">
              <template #default="{ $index }">
                <el-button link type="danger" size="small" @click="docAssets.splice($index, 1)">
                  移除
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>

      <!-- ==================== 第 4 步：SKU 与变体规格 ==================== -->
      <div v-show="currentStep === 3">
        <el-alert
          type="info"
          :closable="false"
          show-icon
          style="margin-bottom: 12px"
          title="防呆保障：至少配置 1 个 SKU 后商品才能上架到独立站"
          description="系统已自动为您预填 1 条标准基础 SKU。如果是多颜色、多杯盖材质或多尺寸款式，可点击「+ 添加变体 SKU」并为每个 SKU 添加变体属性（无需编写 JSON）。"
        />

        <div style="margin-bottom: 12px">
          <el-button type="primary" plain @click="addWizardSkuCard">
            + 添加变体 SKU（如新颜色 / 杯盖材质）
          </el-button>
        </div>

        <div class="sku-draft-list">
          <div
            v-for="(sku, sIdx) in skuDrafts"
            :key="sIdx"
            class="sku-draft-card"
          >
            <div class="sku-draft-card__header">
              <div class="sku-draft-card__title">
                <span>SKU #{{ sIdx + 1 }}</span>
                <el-tag v-if="sku.savedId" size="small" type="success">
                  已保存
                </el-tag>
              </div>
              <el-button
                v-if="skuDrafts.length > 1 && !sku.savedId"
                link
                type="danger"
                size="small"
                @click="skuDrafts.splice(sIdx, 1)"
              >
                移除此 SKU
              </el-button>
            </div>

            <el-row :gutter="12">
              <el-col :span="7">
                <el-form-item label="SKU 编码" label-width="82px" required>
                  <el-input
                    v-model="sku.skuCode"
                    placeholder="唯一 SKU 编码"
                    :disabled="!!sku.savedId"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="6">
                <el-form-item label="英文规格名" label-width="86px" required>
                  <el-input v-model="sku.nameEn" placeholder="如 Green / Standard" />
                </el-form-item>
              </el-col>
              <el-col :span="6">
                <el-form-item label="中文规格名" label-width="86px" required>
                  <el-input v-model="sku.nameZh" placeholder="如 森林绿 / 标准款" />
                </el-form-item>
              </el-col>
              <el-col :span="5">
                <el-form-item label="单位/MOQ" label-width="78px">
                  <div class="unit-moq-inline">
                    <el-input v-model="sku.unit" placeholder="PCS" style="width: 68px" />
                    <el-input-number
                      v-model="sku.moq"
                      :min="1"
                      :controls="false"
                      placeholder="MOQ"
                      style="width: 72px"
                    />
                  </div>
                </el-form-item>
              </el-col>
            </el-row>

            <div class="sku-inline-specs">
              <div class="sku-inline-specs__bar">
                <span class="sku-inline-specs__label">变体规格属性（可选，用于详情页 SKU 下拉框与侧边栏筛选）：</span>
                <div class="inline-actions">
                  <el-button link type="primary" size="small" @click="addSkuSpecRow(sku)">
                    + 自定义属性
                  </el-button>
                  <el-button
                    v-for="preset in quickSkuPresets"
                    :key="preset.labelEn"
                    link
                    size="small"
                    @click="addSkuSpecRow(sku, preset)"
                  >
                    + {{ preset.labelZh }}
                  </el-button>
                </div>
              </div>

              <div
                v-for="(spec, pIdx) in sku.specRows"
                :key="pIdx"
                class="sku-inline-specs__row"
              >
                <el-input v-model="spec.labelEn" placeholder="英文属性名 (如 Color / Cap material)" />
                <el-input v-model="spec.labelZh" placeholder="中文属性名 (如 颜色 / 杯盖材质)" />
                <el-input v-model="spec.value" placeholder="属性值 (如 Green / Silicone)" />
                <el-input v-model="spec.unit" placeholder="单位(可选)" />
                <el-button link type="danger" size="small" @click="sku.specRows.splice(pIdx, 1)">
                  删除
                </el-button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ==================== 第 5 步：站点上架、草稿预览与一键发布 ==================== -->
      <div v-show="currentStep === 4">
        <template v-if="!listingCompleted">
          <div class="publish-mode-box">
            <el-radio-group v-model="siteForm.assignMode">
              <el-radio-button value="assign">
                立即分配并上架到独立站（推荐）
              </el-radio-button>
              <el-radio-button value="library_only">
                暂不上架，仅保存在中央商品库
              </el-radio-button>
            </el-radio-group>
          </div>

          <el-alert
            v-if="siteForm.assignMode === 'library_only'"
            type="success"
            :closable="false"
            show-icon
            title="产品主档、动态参数、图集与 SKU 已全部保存至中央商品库！"
            description="您可以直接点击右下角「完成并关闭」，后续随时在「站点选品上架」菜单中将该产品分配至一个或多个独立站。"
          />

          <el-form
            v-else
            :model="siteForm"
            label-width="125px"
            class="site-step-form"
          >
            <el-row :gutter="16">
              <el-col :span="12">
                <el-form-item label="目标独立站" required>
                  <el-select
                    v-model="siteForm.siteId"
                    placeholder="选择要上架的独立站"
                    style="width: 100%"
                    @change="handleSiteChange"
                  >
                    <el-option
                      v-for="site in availableSites"
                      :key="site.id"
                      :label="`${site.name} (${site.code})`"
                      :value="site.id"
                    />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="站内 URL Slug" required>
                  <el-input
                    v-model="siteForm.siteSlug"
                    placeholder="如 450ml-stainless-tumbler"
                    maxlength="120"
                  />
                </el-form-item>
              </el-col>
            </el-row>

            <el-form-item label="绑定本站分类" required>
              <el-select
                v-model="siteForm.categoryIds"
                multiple
                filterable
                placeholder="必选：至少绑定 1 个本站分类（否则商品无法出现在前台目录页）"
                style="width: 100%"
              >
                <el-option
                  v-for="cat in currentSiteCategories"
                  :key="cat.id"
                  :label="`${cat.nameI18n?.['zh-CN'] || cat.nameI18n?.en || cat.slug} / ${cat.nameI18n?.en || cat.slug} (${cat.slug})`"
                  :value="cat.id"
                />
              </el-select>
            </el-form-item>

            <el-row :gutter="16">
              <el-col :span="10">
                <el-form-item label="公开展示语种">
                  <el-select v-model="siteForm.publicLocales" multiple style="width: 100%">
                    <el-option label="English (en)" value="en" />
                    <el-option label="简体中文 (zh-CN)" value="zh-CN" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :span="7">
                <el-form-item label="站点上架状态">
                  <el-switch v-model="siteForm.isPublished" active-text="已上架" />
                </el-form-item>
              </el-col>
              <el-col :span="7">
                <el-form-item label="设为首页主推">
                  <el-switch v-model="siteForm.homePromoted" />
                </el-form-item>
              </el-col>
            </el-row>

            <el-form-item label="展示 SKU 顺序">
              <div class="wizard-sku-order">
                <div
                  v-for="(skuId, idx) in siteForm.enabledSkuIds"
                  :key="skuId"
                  class="wizard-sku-order__item"
                >
                  <span><strong>#{{ idx + 1 }}</strong> {{ savedSkuLabel(skuId) }}</span>
                  <div class="inline-actions">
                    <el-button
                      link
                      size="small"
                      :disabled="idx === 0"
                      @click="moveItem(siteForm.enabledSkuIds, idx, -1)"
                    >
                      上移
                    </el-button>
                    <el-button
                      link
                      size="small"
                      :disabled="idx === siteForm.enabledSkuIds.length - 1"
                      @click="moveItem(siteForm.enabledSkuIds, idx, 1)"
                    >
                      下移
                    </el-button>
                  </div>
                </div>
              </div>
            </el-form-item>

            <el-form-item label="单品 FAQ 问答">
              <div style="width: 100%">
                <el-button type="primary" plain size="small" @click="addWizardFaq">
                  + 添加单品常见问答（可选）
                </el-button>
                <div
                  v-for="(faq, fIdx) in siteForm.faqs"
                  :key="fIdx"
                  class="wizard-faq-box"
                >
                  <div class="wizard-faq-box__head">
                    <span>FAQ #{{ fIdx + 1 }}</span>
                    <el-button link type="danger" size="small" @click="siteForm.faqs.splice(fIdx, 1)">
                      删除
                    </el-button>
                  </div>
                  <el-row :gutter="10">
                    <el-col :span="12">
                      <el-input v-model="faq.questionEn" placeholder="英文问题 (en)" style="margin-bottom: 6px" />
                      <el-input v-model="faq.answerEn" type="textarea" :rows="2" placeholder="英文回答 (en)" />
                    </el-col>
                    <el-col :span="12">
                      <el-input v-model="faq.questionZh" placeholder="中文问题 (zh-CN)" style="margin-bottom: 6px" />
                      <el-input v-model="faq.answerZh" type="textarea" :rows="2" placeholder="中文回答 (zh-CN)" />
                    </el-col>
                  </el-row>
                </div>
              </div>
            </el-form-item>
          </el-form>
        </template>

        <!-- 上架完成后的即时草稿预览与一键发布面板 -->
        <div v-else class="completion-panel">
          <el-alert
            type="success"
            :closable="false"
            show-icon
            :title="`新商品「${spuForm.nameZh || spuForm.nameEn}」已完成全链路建档与站点上架配置！`"
            description="当前改动保存在草稿层，尚未对外公开。建议先点击下方「生成并打开草稿预览页」核对真实独立站渲染效果，确认无误后点击「一键发布站点」正式上线。"
          />

          <div class="completion-checklist">
            <el-tag type="success">
              ✓ SPU 主档与 {{ validParamCount }} 项动态技术参数已落库
            </el-tag>
            <el-tag type="success">
              ✓ {{ galleryAssets.length }} 张图集与 {{ docAssets.length }} 份 PDF 已绑定
            </el-tag>
            <el-tag type="success">
              ✓ {{ skuDrafts.length }} 个 SKU 变体已生成版本快照
            </el-tag>
            <el-tag type="success">
              ✓ 已绑定站点「{{ currentSite?.name }}」及 {{ siteForm.categoryIds.length }} 个站点分类
            </el-tag>
          </div>

          <div class="completion-actions">
            <el-button
              v-if="canPreviewSite"
              type="primary"
              plain
              :loading="generatingPreview"
              @click="handleOpenDraftPreview('en')"
            >
              打开英文版草稿预览页 (en)
            </el-button>
            <el-button
              v-if="canPreviewSite && siteForm.publicLocales.includes('zh-CN')"
              type="primary"
              plain
              :loading="generatingPreview"
              @click="handleOpenDraftPreview('zh-CN')"
            >
              打开中文版草稿预览页 (zh-CN)
            </el-button>
            <el-button
              v-if="canPublishSite"
              type="primary"
              :loading="publishingSite"
              :disabled="publishedVersionNo !== null"
              @click="handleOneClickPublish"
            >
              {{ publishedVersionNo !== null ? `已发布上线 (v${publishedVersionNo})` : '一键预检并发布站点上线' }}
            </el-button>
          </div>

          <div v-if="lastPreviewUrl" class="preview-url-box">
            <el-input :model-value="lastPreviewUrl" readonly>
              <template #prepend>
                草稿预览直达链接
              </template>
              <template #append>
                <el-button @click="copyPreviewUrl">
                  复制链接
                </el-button>
              </template>
            </el-input>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="wizard-footer">
        <div>
          <el-tag v-if="createdProductId" type="info" size="small">
            主档已自动保存 ({{ spuForm.spuCode }})
          </el-tag>
        </div>
        <div class="wizard-footer__right">
          <el-button
            v-if="!listingCompleted && !(currentStep === 4 && siteForm.assignMode === 'library_only')"
            :disabled="stepSubmitting || uploadingMedia"
            @click="handleRequestClose"
          >
            {{ createdProductId ? '暂存草稿并关闭' : '取消' }}
          </el-button>
          <el-button
            v-if="currentStep > 0 && !listingCompleted"
            :disabled="stepSubmitting || uploadingMedia"
            @click="currentStep -= 1"
          >
            ← 上一步
          </el-button>

          <el-button
            v-if="currentStep === 0"
            type="primary"
            :disabled="uploadingMedia"
            @click="goFromStep1ToStep2"
          >
            下一步：配置动态规格 →
          </el-button>
          <el-button
            v-else-if="currentStep === 1"
            type="primary"
            :loading="stepSubmitting"
            :disabled="uploadingMedia"
            @click="saveSpuAndGoStep3"
          >
            保存主档并下一步：上传图集 →
          </el-button>
          <el-button
            v-else-if="currentStep === 2"
            type="primary"
            :loading="stepSubmitting"
            :disabled="uploadingMedia"
            @click="saveMediaAndGoStep4"
          >
            保存图集并下一步：配置 SKU →
          </el-button>
          <el-button
            v-else-if="currentStep === 3"
            type="primary"
            :loading="stepSubmitting"
            :disabled="uploadingMedia"
            @click="saveSkusAndGoStep5"
          >
            保存 SKU 并下一步：站点上架 →
          </el-button>
          <template v-else-if="currentStep === 4">
            <el-button
              v-if="!listingCompleted && siteForm.assignMode === 'assign'"
              type="primary"
              :loading="stepSubmitting"
              :disabled="uploadingMedia"
              @click="submitSiteListing"
            >
              完成站点上架配置
            </el-button>
            <el-button
              v-else-if="listingCompleted"
              plain
              @click="restartForAnotherProduct"
            >
              + 继续新增下一款产品
            </el-button>
            <el-button
              v-if="listingCompleted || siteForm.assignMode === 'library_only'"
              type="primary"
              @click="visible = false"
            >
              完成并关闭
            </el-button>
          </template>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import {
  ElMessage,
  ElMessageBox,
  type FormInstance,
  type FormRules,
  type UploadRequestOptions,
} from 'element-plus'
import { computed, reactive, ref } from 'vue'

import type { CmsSiteCategoryVO } from '@/api/cms/category'
import { bindSiteProductCategoriesApi, listSiteCategoriesApi } from '@/api/cms/category'
import type { CmsSiteVO } from '@/api/cms/site'
import {
  createPreviewTokenApi,
  getSitePageApi,
  isPublishPrecheckReady,
  precheckPublishSiteApi,
  publishSiteApi,
} from '@/api/cms/site'
import type { PimCategoryVO } from '@/api/pim/category'
import { formatI18nText } from '@/api/pim/category'
import type { PimMediaAssetVO } from '@/api/pim/media-asset'
import {
  bindEntityMediaApi,
  formatMediaFileSize,
  getMediaAssetPageApi,
  getMediaAssetPublicUrl,
  uploadMediaAssetApi,
} from '@/api/pim/media-asset'
import type { PimProductParameterItem, PimSkuSpecRow } from '@/api/pim/product'
import {
  PIM_APPLICATION_PRESETS,
  PIM_ITEM_STATUS,
  PIM_MATERIAL_PRESETS,
  PIM_PARAMETER_TEMPLATES,
  PIM_SKU_SPEC_PRESETS,
  buildSkuSpecsPayload,
  createProductApi,
  createSkuApi,
  updateProductApi,
  updateSkuApi,
} from '@/api/pim/product'
import type { SiteProductFaqItem } from '@/api/pim/site-product'
import { batchAssignSiteProductsApi, updateSiteProductApi } from '@/api/pim/site-product'
import { useAuthStore } from '@/stores/auth'
import {
  type WizardCategoryPreset,
  type WizardEditableParameter,
  buildCardParameterPreview,
  buildProductDraftPreviewUrl,
  generateSuggestedSpuCode,
  slugifyProductName,
} from '@/views/pim/product/wizard-helpers'

interface WizardFeatureRow {
  en: string
  zh: string
}

interface WizardSkuDraft {
  savedId?: string
  skuCode: string
  nameEn: string
  nameZh: string
  unit: string
  moq: number
  specRows: PimSkuSpecRow[]
}

interface WizardFaqRow {
  questionEn: string
  questionZh: string
  answerEn: string
  answerZh: string
}

const props = defineProps<{
  categories: PimCategoryVO[]
}>()

const emit = defineEmits<{ saved: [] }>()

const authStore = useAuthStore()

const visible = ref(false)
const currentStep = ref(0)
const stepSubmitting = ref(false)
const uploadingCount = ref(0)
const uploadingMedia = computed(() => uploadingCount.value > 0)
const hasChangesSaved = ref(false)

const selectedPreset = ref<WizardCategoryPreset>('firefighting')
const preselectedSiteId = ref<string | undefined>()
const createdProductId = ref<string | null>(null)
const step1FormRef = ref<FormInstance>()

const spuForm = reactive({
  spuCode: '',
  categoryId: null as string | null,
  brandName: 'SafetyBackpack',
  model: '',
  manufacturerModel: '',
  material: '',
  applications: [] as string[],
  coverImageKey: null as string | null,
  nameEn: '',
  nameZh: '',
  summaryEn: '',
  summaryZh: '',
  descriptionEn: '',
  descriptionZh: '',
  parameters: [] as WizardEditableParameter[],
  features: [] as WizardFeatureRow[],
})

const step1Rules: FormRules = {
  spuCode: [{ required: true, message: '请输入或自动生成 SPU 编码', trigger: 'blur' }],
  nameEn: [{ required: true, message: '请输入英文产品名', trigger: 'blur' }],
  summaryEn: [{ required: true, message: '请输入英文摘要（独立站商品卡片与详情首屏必填）', trigger: 'blur' }],
  nameZh: [{ required: true, message: '请输入中文产品名', trigger: 'blur' }],
}

const galleryAssets = ref<PimMediaAssetVO[]>([])
const docAssets = ref<PimMediaAssetVO[]>([])
const libraryAssets = ref<PimMediaAssetVO[]>([])
const pickedLibraryImageId = ref<string | undefined>()

const skuDrafts = ref<WizardSkuDraft[]>([])

const availableSites = ref<CmsSiteVO[]>([])
const currentSiteCategories = ref<CmsSiteCategoryVO[]>([])
const siteForm = reactive({
  assignMode: 'assign' as 'assign' | 'library_only',
  siteId: '',
  siteSlug: '',
  categoryIds: [] as string[],
  publicLocales: ['en', 'zh-CN'] as string[],
  isPublished: true,
  homePromoted: false,
  enabledSkuIds: [] as string[],
  faqs: [] as WizardFaqRow[],
})

const listingCompleted = ref(false)
const generatingPreview = ref(false)
const publishingSite = ref(false)
const cachedPreviewToken = ref<string | null>(null)
const lastPreviewUrl = ref('')
const publishedVersionNo = ref<number | null>(null)

const quickSkuPresets = PIM_SKU_SPEC_PRESETS.slice(0, 4)

const canManageMedia = computed(() => authStore.hasPermission('pim:media:manage'))
const canPreviewSite = computed(() => authStore.hasPermission('cms:site:preview'))
const canPublishSite = computed(() => authStore.hasPermission('cms:site:publish'))

interface TreeOption {
  id: string
  label: string
  children: TreeOption[]
}

const categoryTreeOptions = computed<TreeOption[]>(() => {
  const mapNodes = (nodes: PimCategoryVO[]): TreeOption[] =>
    nodes.map(node => ({
      id: node.id,
      label: `${formatI18nText(node.nameI18n)} (${node.code})`,
      children: node.children ? mapNodes(node.children) : [],
    }))
  return mapNodes(props.categories)
})

const availableImageAssets = computed(() => {
  const chosen = new Set(galleryAssets.value.map(a => a.id))
  return libraryAssets.value.filter(
    a => a.isPublic && a.mimeType?.startsWith('image/') && !chosen.has(a.id),
  )
})

const liveCardPreviewText = computed(() =>
  buildCardParameterPreview(spuForm.material, spuForm.parameters, 'zh-CN'),
)

const validParamCount = computed(
  () =>
    spuForm.parameters.filter(
      r => r.nameEn.trim() || r.nameZh.trim() || r.valueEn.trim() || r.valueZh.trim(),
    ).length,
)

const currentSite = computed(() =>
  availableSites.value.find(s => s.id === siteForm.siteId) ?? null,
)

function open(options?: { siteId?: string }): void {
  if (!authStore.hasPermission('pim:sku:create') || !authStore.hasPermission('pim:product:create')) {
    ElMessage.warning('向导式建品需要同时具备产品创建（pim:product:create）与 SKU 创建（pim:sku:create）权限')
    return
  }
  resetWizardState()
  preselectedSiteId.value = options?.siteId
  visible.value = true
  fillSuggestedSpuCode()
  void preloadResources()
}

function handleBeforeClose(done: () => void): void {
  if (uploadingMedia.value || stepSubmitting.value) {
    return
  }
  const isFinished =
    listingCompleted.value || (currentStep.value === 4 && siteForm.assignMode === 'library_only')
  const hasUnsavedInput = Boolean(spuForm.nameEn.trim() || spuForm.nameZh.trim())
  if (!isFinished && hasUnsavedInput) {
    void ElMessageBox.confirm(
      createdProductId.value
        ? '当前商品向导尚未完成全部步骤（已落库的数据将保留为草稿），确定关闭吗？'
        : '当前已填写商品信息但尚未保存，关闭后输入内容将丢失，确定关闭吗？',
      '关闭向导确认',
      { type: 'warning' },
    )
      .then(() => {
        done()
      })
      .catch(() => undefined)
    return
  }
  done()
}

function handleRequestClose(): void {
  handleBeforeClose(() => {
    visible.value = false
  })
}

async function preloadResources(): Promise<void> {
  const canListSites =
    authStore.hasPermission('pim:site-product:update') || authStore.hasPermission('cms:site:query')
  const [libRes, siteRes] = await Promise.all([
    getMediaAssetPageApi({ pageNo: 1, pageSize: 100, isPublic: true }).catch(() => ({ list: [], total: 0 })),
    canListSites
      ? getSitePageApi({ pageNo: 1, pageSize: 100 }).catch(() => ({ list: [], total: 0 }))
      : Promise.resolve({ list: [], total: 0 }),
  ])
  libraryAssets.value = libRes.list
  availableSites.value = siteRes.list
  if (availableSites.value.length === 0) {
    siteForm.assignMode = 'library_only'
    return
  }
  if (preselectedSiteId.value && availableSites.value.some(s => s.id === preselectedSiteId.value)) {
    siteForm.siteId = preselectedSiteId.value
    const matchedSite = availableSites.value.find(s => s.id === preselectedSiteId.value)
    if (matchedSite?.code.toLowerCase().includes('poeny')) {
      selectedPreset.value = 'drinkware'
      spuForm.brandName = 'Poenyhome'
    }
  }
  else {
    autoMatchSiteByPreset()
  }
  if (siteForm.siteId) {
    await loadCategoriesForSite(siteForm.siteId)
  }
}

function autoMatchSiteByPreset(): void {
  if (availableSites.value.length === 0)
    return
  const kw = selectedPreset.value === 'drinkware' ? 'poeny' : selectedPreset.value === 'firefighting' ? 'safety' : ''
  const matched = kw
    ? availableSites.value.find(s => s.code.toLowerCase().includes(kw) || s.name.toLowerCase().includes(kw))
    : undefined
  siteForm.siteId = (matched ?? availableSites.value[0]).id
}

function handlePresetChange(): void {
  if (!createdProductId.value) {
    fillSuggestedSpuCode()
    if (selectedPreset.value === 'firefighting')
      spuForm.brandName = 'SafetyBackpack'
    else if (selectedPreset.value === 'drinkware')
      spuForm.brandName = 'Poenyhome'
    else
      spuForm.brandName = ''
  }
  if (!preselectedSiteId.value) {
    autoMatchSiteByPreset()
    if (siteForm.siteId)
      void loadCategoriesForSite(siteForm.siteId)
  }
}

function fillSuggestedSpuCode(): void {
  spuForm.spuCode = generateSuggestedSpuCode(selectedPreset.value)
}

async function goFromStep1ToStep2(): Promise<void> {
  const valid = await step1FormRef.value?.validate().then(() => true).catch(() => false)
  if (!valid)
    return
  if (spuForm.parameters.length === 0 && selectedPreset.value !== 'custom') {
    applyParameterTemplate(selectedPreset.value, true)
  }
  if (spuForm.features.length === 0) {
    spuForm.features.push({ en: '', zh: '' })
  }
  currentStep.value = 1
}

function addParameterRow(seed?: Partial<WizardEditableParameter>): void {
  spuForm.parameters.push({
    nameEn: seed?.nameEn ?? '',
    nameZh: seed?.nameZh ?? '',
    valueEn: seed?.valueEn ?? '',
    valueZh: seed?.valueZh ?? '',
    unit: seed?.unit ?? '',
  })
}

function applyParameterTemplate(templateKey: string, silent = false): void {
  const tpl = PIM_PARAMETER_TEMPLATES.find(t => t.key === templateKey)
  if (!tpl)
    return
  const existing = new Set(spuForm.parameters.map(r => r.nameEn.trim().toLowerCase()).filter(Boolean))
  let added = 0
  for (const item of tpl.items) {
    if (existing.has(item.nameEn.toLowerCase()))
      continue
    addParameterRow({ nameEn: item.nameEn, nameZh: item.nameZh, unit: item.unit })
    added += 1
  }
  if (!silent && added > 0) {
    ElMessage.success(`已追加 ${added} 项常用规格行`)
  }
}

function addFeatureRow(): void {
  spuForm.features.push({ en: '', zh: '' })
}

function moveItem<T>(arr: T[], index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= arr.length)
    return
  const [moved] = arr.splice(index, 1)
  arr.splice(target, 0, moved)
}

function serializeSpuParameters(): PimProductParameterItem[] {
  const list: PimProductParameterItem[] = []
  for (const row of spuForm.parameters) {
    const nameEn = row.nameEn.trim()
    const nameZh = row.nameZh.trim()
    const valueEn = row.valueEn.trim()
    const valueZh = row.valueZh.trim()
    const unit = row.unit.trim()
    if (!nameEn && !nameZh && !valueEn && !valueZh)
      continue
    // 跳过仅插入了模板参数名但未填写任何参数值的空模板行
    if (!valueEn && !valueZh)
      continue
    const name: Record<string, string> = {}
    if (nameEn)
      name.en = nameEn
    if (nameZh)
      name['zh-CN'] = nameZh
    const value: Record<string, string> = {}
    if (valueEn)
      value.en = valueEn
    value['zh-CN'] = valueZh || valueEn
    list.push({
      name,
      value,
      ...(unit ? { unit } : {}),
    })
  }
  return list
}

async function saveSpuAndGoStep3(): Promise<void> {
  stepSubmitting.value = true
  try {
    const featuresI18n = spuForm.features
      .map((f) => {
        const out: Record<string, string> = {}
        if (f.en.trim())
          out.en = f.en.trim()
        if (f.zh.trim())
          out['zh-CN'] = f.zh.trim()
        return out
      })
      .filter(f => Object.keys(f).length > 0)

    const payload = {
      spuCode: spuForm.spuCode.trim(),
      categoryId: spuForm.categoryId || null,
      brandName: spuForm.brandName.trim() || null,
      model: spuForm.model.trim() || null,
      manufacturerModel: spuForm.manufacturerModel.trim() || null,
      material: spuForm.material.trim() || null,
      applications: spuForm.applications.map(a => a.trim()).filter(Boolean),
      parameters: serializeSpuParameters(),
      featuresI18n,
      coverImageKey: spuForm.coverImageKey,
      status: skuDrafts.value.some(s => Boolean(s.savedId))
        ? PIM_ITEM_STATUS.ACTIVE
        : PIM_ITEM_STATUS.DRAFT,
      nameI18n: {
        en: spuForm.nameEn.trim(),
        'zh-CN': spuForm.nameZh.trim(),
      },
      summaryI18n: {
        en: spuForm.summaryEn.trim(),
        'zh-CN': spuForm.summaryZh.trim(),
      },
      descriptionI18n: {
        en: spuForm.descriptionEn.trim(),
        'zh-CN': spuForm.descriptionZh.trim(),
      },
    }

    if (!createdProductId.value) {
      createdProductId.value = await createProductApi(payload)
    }
    else {
      await updateProductApi(createdProductId.value, payload)
    }
    await updateProductApi(createdProductId.value, {
      status: PIM_ITEM_STATUS.ACTIVE,
    })

    hasChangesSaved.value = true
    currentStep.value = 2
  }
  finally {
    stepSubmitting.value = false
  }
}

async function handleWizardImageUpload(options: UploadRequestOptions): Promise<void> {
  uploadingCount.value += 1
  try {
    const asset = await uploadMediaAssetApi(options.file, {
      isPublic: true,
      altEn: spuForm.nameEn.trim() || options.file.name,
      altZh: spuForm.nameZh.trim() || options.file.name,
    })
    if (!galleryAssets.value.some(a => a.id === asset.id)) {
      galleryAssets.value.push(asset)
    }
    if (!libraryAssets.value.some(a => a.id === asset.id)) {
      libraryAssets.value.unshift(asset)
    }
    ElMessage.success(`图片 ${options.file.name} 已上传`)
  }
  finally {
    uploadingCount.value = Math.max(0, uploadingCount.value - 1)
  }
}

function appendPickedLibraryImage(assetId: string | undefined): void {
  if (!assetId)
    return
  const found = libraryAssets.value.find(a => a.id === assetId)
  if (found && !galleryAssets.value.some(a => a.id === found.id)) {
    galleryAssets.value.push(found)
  }
  pickedLibraryImageId.value = undefined
}

function setGalleryCover(idx: number): void {
  if (idx <= 0 || idx >= galleryAssets.value.length)
    return
  const [picked] = galleryAssets.value.splice(idx, 1)
  galleryAssets.value.unshift(picked)
}

async function handleWizardPdfUpload(options: UploadRequestOptions): Promise<void> {
  uploadingCount.value += 1
  try {
    const asset = await uploadMediaAssetApi(options.file, {
      isPublic: true,
      altEn: options.file.name,
      altZh: options.file.name,
    })
    if (!docAssets.value.some(a => a.id === asset.id)) {
      docAssets.value.push(asset)
    }
    ElMessage.success(`PDF ${options.file.name} 已上传`)
  }
  finally {
    uploadingCount.value = Math.max(0, uploadingCount.value - 1)
  }
}

async function saveMediaAndGoStep4(): Promise<void> {
  if (!createdProductId.value || uploadingMedia.value)
    return
  stepSubmitting.value = true
  try {
    if (authStore.hasPermission('pim:media:manage')) {
      await Promise.all([
        bindEntityMediaApi({
          entityType: 'product',
          entityId: createdProductId.value,
          mediaRole: 'gallery',
          assetIds: galleryAssets.value.map(a => a.id),
        }),
        bindEntityMediaApi({
          entityType: 'product',
          entityId: createdProductId.value,
          mediaRole: 'document',
          assetIds: docAssets.value.map(a => a.id),
        }),
      ])
    }
    const firstCoverKey = galleryAssets.value[0]?.storageKey ?? null
    if (firstCoverKey && firstCoverKey !== spuForm.coverImageKey) {
      spuForm.coverImageKey = firstCoverKey
      await updateProductApi(createdProductId.value, { coverImageKey: firstCoverKey })
    }

    if (skuDrafts.value.length === 0) {
      const baseCode = (spuForm.manufacturerModel.trim() || spuForm.model.trim() || `${spuForm.spuCode.trim()}-01`).toUpperCase()
      skuDrafts.value.push({
        skuCode: baseCode,
        nameEn: spuForm.nameEn.trim() || 'Standard',
        nameZh: spuForm.nameZh.trim() || '标准款',
        unit: selectedPreset.value === 'firefighting' ? 'SET' : 'PCS',
        moq: selectedPreset.value === 'drinkware' ? 100 : 10,
        specRows: [],
      })
    }
    currentStep.value = 3
  }
  finally {
    stepSubmitting.value = false
  }
}

function addWizardSkuCard(): void {
  const nextNo = String(skuDrafts.value.length + 1).padStart(2, '0')
  const basePrefix = (spuForm.manufacturerModel.trim() || spuForm.model.trim() || spuForm.spuCode.trim()).toUpperCase()
  skuDrafts.value.push({
    skuCode: `${basePrefix}-${nextNo}`,
    nameEn: '',
    nameZh: '',
    unit: skuDrafts.value[0]?.unit || 'PCS',
    moq: skuDrafts.value[0]?.moq || 1,
    specRows: selectedPreset.value === 'drinkware'
      ? [
        { labelEn: 'Color', labelZh: '颜色', value: '', unit: '' },
        { labelEn: 'Cap material', labelZh: '杯盖材质', value: '', unit: '' },
      ]
      : [{ labelEn: '', labelZh: '', value: '', unit: '' }],
  })
}

function addSkuSpecRow(sku: WizardSkuDraft, preset?: { labelEn: string; labelZh: string }): void {
  sku.specRows.push({
    labelEn: preset?.labelEn ?? '',
    labelZh: preset?.labelZh ?? '',
    value: '',
    unit: '',
  })
}

async function saveSkusAndGoStep5(): Promise<void> {
  if (!createdProductId.value)
    return
  if (skuDrafts.value.length === 0) {
    ElMessage.warning('请至少保留 1 个 SKU')
    return
  }
  const seenCodes = new Set<string>()
  for (const [idx, sku] of skuDrafts.value.entries()) {
    const code = sku.skuCode.trim().toUpperCase()
    if (!code || !sku.nameEn.trim() || !sku.nameZh.trim()) {
      ElMessage.warning(`请补全 SKU #${idx + 1} 的编码与中英文规格名`)
      return
    }
    if (seenCodes.has(code)) {
      ElMessage.warning(`SKU 编码 ${code} 重复，请区分各变体编码`)
      return
    }
    seenCodes.add(code)
  }

  stepSubmitting.value = true
  try {
    for (const sku of skuDrafts.value) {
      const specs = buildSkuSpecsPayload(sku.specRows)
      if (!sku.savedId) {
        sku.savedId = await createSkuApi({
          productId: createdProductId.value,
          skuCode: sku.skuCode.trim().toUpperCase(),
          nameI18n: {
            en: sku.nameEn.trim(),
            'zh-CN': sku.nameZh.trim(),
          },
          unit: sku.unit.trim() || 'PCS',
          moq: sku.moq || 1,
          specs,
          status: PIM_ITEM_STATUS.ACTIVE,
          changeNote: '向导式新建产品初始化规格',
        })
      }
      else {
        await updateSkuApi(sku.savedId, {
          nameI18n: {
            en: sku.nameEn.trim(),
            'zh-CN': sku.nameZh.trim(),
          },
          unit: sku.unit.trim() || 'PCS',
          moq: sku.moq || 1,
          specs,
          status: PIM_ITEM_STATUS.ACTIVE,
        })
      }
    }

    await updateProductApi(createdProductId.value, {
      status: PIM_ITEM_STATUS.ACTIVE,
    })

    hasChangesSaved.value = true
    const allSavedSkuIds = skuDrafts.value.map(s => s.savedId!).filter(Boolean)
    siteForm.enabledSkuIds = [...allSavedSkuIds]
    if (!siteForm.siteSlug.trim()) {
      siteForm.siteSlug = slugifyProductName(spuForm.nameEn, spuForm.spuCode)
    }
    siteForm.publicLocales = spuForm.summaryZh.trim() ? ['en', 'zh-CN'] : ['en']
    if (siteForm.siteId && currentSiteCategories.value.length === 0) {
      await loadCategoriesForSite(siteForm.siteId)
    }
    currentStep.value = 4
  }
  finally {
    stepSubmitting.value = false
  }
}

async function handleSiteChange(siteId: string): Promise<void> {
  siteForm.categoryIds = []
  await loadCategoriesForSite(siteId)
}

async function loadCategoriesForSite(siteId: string): Promise<void> {
  if (!siteId) {
    currentSiteCategories.value = []
    return
  }
  const cats = await listSiteCategoriesApi(siteId).catch(() => [])
  currentSiteCategories.value = cats.filter(c => c.isEnabled)
}

function savedSkuLabel(skuId: string): string {
  const found = skuDrafts.value.find(s => s.savedId === skuId)
  if (!found)
    return skuId
  return `${found.skuCode} (${found.nameZh || found.nameEn})`
}

function addWizardFaq(): void {
  siteForm.faqs.push({
    questionEn: '',
    questionZh: '',
    answerEn: '',
    answerZh: '',
  })
}

function buildI18nObj(enText: string, zhText: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (enText.trim())
    out.en = enText.trim()
  if (zhText.trim())
    out['zh-CN'] = zhText.trim()
  return out
}

async function submitSiteListing(): Promise<void> {
  if (!createdProductId.value)
    return
  if (!siteForm.siteId) {
    ElMessage.warning('请选择目标独立站')
    return
  }
  if (!siteForm.siteSlug.trim()) {
    ElMessage.warning('请填写站内 URL Slug')
    return
  }
  if (siteForm.categoryIds.length === 0) {
    ElMessage.warning('请至少绑定 1 个本站分类（未绑分类的商品在前台不显示）')
    return
  }

  stepSubmitting.value = true
  try {
    const assignRes = await batchAssignSiteProductsApi({
      siteId: siteForm.siteId,
      productIds: [createdProductId.value],
      isPublished: false,
    })
    const siteProduct = assignRes.items.find(item => item.productId === createdProductId.value) ?? assignRes.items[0]
    if (!siteProduct) {
      ElMessage.error('未能获取站点商品分配记录，请前往站点选品页核查')
      return
    }

    const faqI18n: SiteProductFaqItem[] = siteForm.faqs
      .map(f => ({
        question: buildI18nObj(f.questionEn, f.questionZh),
        answer: buildI18nObj(f.answerEn, f.answerZh),
      }))
      .filter(f => Object.keys(f.question).length > 0 && Object.keys(f.answer).length > 0)

    await updateSiteProductApi(siteProduct.id, {
      siteSlug: siteForm.siteSlug.trim(),
      isPublished: false,
      publicLocales: siteForm.publicLocales.length > 0 ? siteForm.publicLocales : ['en'],
      homePromoted: siteForm.homePromoted,
      enabledSkuIds: siteForm.enabledSkuIds,
      faqI18n,
    })

    await bindSiteProductCategoriesApi({
      siteId: siteForm.siteId,
      siteProductId: siteProduct.id,
      categoryIds: siteForm.categoryIds,
    })

    if (siteForm.isPublished) {
      await updateSiteProductApi(siteProduct.id, {
        isPublished: true,
      })
    }

    await updateProductApi(createdProductId.value, {
      status: PIM_ITEM_STATUS.ACTIVE,
    })

    hasChangesSaved.value = true
    listingCompleted.value = true
    ElMessage.success('新商品已完成站点上架与分类绑定！')
  }
  finally {
    stepSubmitting.value = false
  }
}

function resolveCurrentSiteHost(): string {
  const site = currentSite.value
  if (!site)
    return 'localhost'
  return (
    site.primaryHost
    || site.primaryDomain?.host
    || site.domains?.find(d => d.isPrimary)?.host
    || site.domains?.[0]?.host
    || `${site.code}.local`
  )
}

async function handleOpenDraftPreview(locale: 'en' | 'zh-CN'): Promise<void> {
  if (!siteForm.siteId)
    return
  generatingPreview.value = true
  try {
    if (!cachedPreviewToken.value) {
      const tok = await createPreviewTokenApi(siteForm.siteId, 30)
      cachedPreviewToken.value = tok.token
    }
    const url = buildProductDraftPreviewUrl({
      host: resolveCurrentSiteHost(),
      locale,
      siteSlug: siteForm.siteSlug,
      previewToken: cachedPreviewToken.value,
      urlLocaleMode: currentSite.value?.urlLocaleMode ?? 'prefix',
    })
    lastPreviewUrl.value = url
    window.open(url, '_blank', 'noopener,noreferrer')
  }
  finally {
    generatingPreview.value = false
  }
}

async function copyPreviewUrl(): Promise<void> {
  if (!lastPreviewUrl.value)
    return
  await navigator.clipboard?.writeText(lastPreviewUrl.value).catch(() => undefined)
  ElMessage.success('已复制商品草稿预览直达链接')
}

async function handleOneClickPublish(): Promise<void> {
  if (!siteForm.siteId)
    return
  publishingSite.value = true
  try {
    const precheck = await precheckPublishSiteApi(siteForm.siteId, { skipMailRouteCheck: false })
    let skipMail = false
    if (!isPublishPrecheckReady(precheck)) {
      const fallbackCheck = await precheckPublishSiteApi(siteForm.siteId, { skipMailRouteCheck: true })
      if (isPublishPrecheckReady(fallbackCheck)) {
        const mailWarnMsg =
          precheck.blockingFailures?.[0]?.message
          ?? precheck.items.find(i => !i.passed && i.blocking)?.message
          ?? '外部邮箱路由/CRM 强联检未通过'
        const confirmed = await ElMessageBox.confirm(
          `邮箱路由联检未通过（${mailWarnMsg}）。是否确认跳过邮箱路由强联检并以 Stage 1 预发布模式继续发布站点？`,
          '跳过邮箱路由联检确认',
          {
            type: 'warning',
            confirmButtonText: '确认跳过并发布',
            cancelButtonText: '取消发布',
          },
        )
          .then(() => true)
          .catch(() => false)
        if (!confirmed) {
          return
        }
        skipMail = true
      }
      else {
        const reason =
          fallbackCheck.blockingFailures?.[0]?.message
          ?? fallbackCheck.items.find(i => !i.passed && i.blocking)?.message
          ?? '发布联检存在阻断项'
        ElMessage.error(`暂无法发布：${reason}`)
        return
      }
    }
    const res = await publishSiteApi(siteForm.siteId, {
      releaseNote: `向导式上新：${spuForm.spuCode} (${spuForm.nameZh || spuForm.nameEn})`,
      skipMailRouteCheck: skipMail,
    })
    publishedVersionNo.value = res.release.versionNo
    ElMessage.success(`站点发布成功（快照 v${res.release.versionNo}），首尔独立站 60 秒内自动同步上线！`)
  }
  finally {
    publishingSite.value = false
  }
}

function restartForAnotherProduct(): void {
  if (hasChangesSaved.value) {
    emit('saved')
  }
  const keepSiteId = siteForm.siteId
  const keepPreset = selectedPreset.value
  resetWizardState()
  selectedPreset.value = keepPreset
  if (keepPreset === 'drinkware')
    spuForm.brandName = 'Poenyhome'
  else if (keepPreset === 'firefighting')
    spuForm.brandName = 'SafetyBackpack'
  fillSuggestedSpuCode()
  siteForm.siteId = keepSiteId
  if (keepSiteId)
    void loadCategoriesForSite(keepSiteId)
}

function handleClosed(): void {
  if (hasChangesSaved.value) {
    emit('saved')
  }
  resetWizardState()
}

function resetWizardState(): void {
  currentStep.value = 0
  stepSubmitting.value = false
  uploadingCount.value = 0
  hasChangesSaved.value = false
  createdProductId.value = null
  selectedPreset.value = 'firefighting'

  spuForm.spuCode = ''
  spuForm.categoryId = null
  spuForm.brandName = 'SafetyBackpack'
  spuForm.model = ''
  spuForm.manufacturerModel = ''
  spuForm.material = ''
  spuForm.applications = []
  spuForm.coverImageKey = null
  spuForm.nameEn = ''
  spuForm.nameZh = ''
  spuForm.summaryEn = ''
  spuForm.summaryZh = ''
  spuForm.descriptionEn = ''
  spuForm.descriptionZh = ''
  spuForm.parameters = []
  spuForm.features = []

  galleryAssets.value = []
  docAssets.value = []
  pickedLibraryImageId.value = undefined
  skuDrafts.value = []

  siteForm.assignMode = 'assign'
  siteForm.siteSlug = ''
  siteForm.categoryIds = []
  siteForm.publicLocales = ['en', 'zh-CN']
  siteForm.isPublished = true
  siteForm.homePromoted = false
  siteForm.enabledSkuIds = []
  siteForm.faqs = []

  listingCompleted.value = false
  cachedPreviewToken.value = null
  lastPreviewUrl.value = ''
  publishedVersionNo.value = null
  step1FormRef.value?.clearValidate()
}

defineExpose({ open })
</script>

<style scoped>
.wizard-steps {
  margin-bottom: 18px;
}

.wizard-body {
  min-height: 410px;
}

.preset-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 14px;
  margin-bottom: 14px;
  border-radius: 8px;
  background: var(--n1-table-header-bg);
  border: 1px solid var(--n1-border);
}

.preset-bar__label {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.bilingual-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  margin-top: 6px;
}

.bilingual-col {
  padding: 12px 14px 2px;
  border: 1px solid var(--n1-border);
  border-radius: 8px;
  background: var(--n1-card-bg);
}

.bilingual-col__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-color-primary);
  margin-bottom: 10px;
}

.card-preview-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  margin-bottom: 14px;
  border-radius: 8px;
  background: var(--n1-color-primary-bg-light);
  border: 1px solid var(--n1-border);
}

.card-preview-banner__tag {
  font-size: 12px;
  font-weight: 600;
  color: var(--n1-color-primary);
  white-space: nowrap;
}

.card-preview-banner__text {
  font-size: 13px;
  color: var(--n1-text-1);
}

.wizard-section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  gap: 8px;
}

.wizard-section-sub {
  font-size: 12px;
  color: var(--n1-text-2);
}

.wizard-section-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}

.wizard-empty-box {
  padding: 24px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--n1-text-3);
  border: 1px dashed var(--n1-border);
  border-radius: 8px;
}

.wizard-grid-table {
  border: 1px solid var(--n1-border);
  border-radius: 8px;
  overflow: hidden;
}

.param-grid-head,
.param-grid-row {
  display: grid;
  grid-template-columns: 82px 1.1fr 1fr 1.1fr 1.1fr 82px 128px;
  gap: 8px;
  align-items: center;
  padding: 7px 10px;
}

.feat-grid-head,
.feat-grid-row {
  display: grid;
  grid-template-columns: 42px 1fr 1fr 128px;
  gap: 8px;
  align-items: center;
  padding: 7px 10px;
}

.param-grid-head,
.feat-grid-head {
  background: var(--n1-table-header-bg);
  color: var(--n1-text-2);
  font-size: 12px;
  font-weight: 600;
  border-bottom: 1px solid var(--n1-border);
}

.param-grid-row + .param-grid-row,
.feat-grid-row + .feat-grid-row {
  border-top: 1px solid var(--n1-divider);
}

.rank-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
}

.inline-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.media-upload-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 14px;
}

.wizard-gallery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
  gap: 12px;
}

.wizard-gallery-card {
  border: 1px solid var(--n1-border);
  border-radius: 8px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wizard-gallery-card__img-box {
  position: relative;
  height: 120px;
  border-radius: 6px;
  overflow: hidden;
  background: var(--n1-table-header-bg);
}

.wizard-gallery-card__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.wizard-gallery-card__badge {
  position: absolute;
  top: 6px;
  left: 6px;
}

.wizard-gallery-card__name {
  font-size: 12px;
  color: var(--n1-text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wizard-gallery-card__actions {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
}

.wizard-sub-heading {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
  color: var(--n1-text-1);
}

.sku-draft-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sku-draft-card {
  padding: 12px 14px 10px;
  border: 1px solid var(--n1-border);
  border-radius: 8px;
}

.sku-draft-card__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.sku-draft-card__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.unit-moq-inline {
  display: flex;
  gap: 6px;
  align-items: center;
}

.sku-inline-specs {
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--n1-table-header-bg);
  border: 1px dashed var(--n1-border);
}

.sku-inline-specs__bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.sku-inline-specs__label {
  font-size: 12px;
  color: var(--n1-text-2);
}

.sku-inline-specs__row {
  display: grid;
  grid-template-columns: 1.1fr 1fr 1.1fr 90px 56px;
  gap: 8px;
  align-items: center;
  margin-top: 8px;
}

.publish-mode-box {
  margin-bottom: 16px;
}

.wizard-sku-order {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--n1-border);
  border-radius: 6px;
  background: var(--n1-table-header-bg);
}

.wizard-sku-order__item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 0;
  font-size: 13px;
}

.wizard-sku-order__item + .wizard-sku-order__item {
  border-top: 1px dashed var(--n1-divider);
}

.wizard-faq-box {
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: 8px;
}

.wizard-faq-box__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 6px;
}

.completion-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 8px 4px;
}

.completion-checklist {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.completion-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.preview-url-box {
  margin-top: 4px;
}

.wizard-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.wizard-footer__right {
  display: flex;
  gap: 8px;
  align-items: center;
}
</style>
