<!--
  作者: Void
  创建: 2026-12-11

  描述: 交易履约（Order）销售订单全景抽屉：分批履约、外贸单证与放单门槛、应收实收核销锁汇、权限受控成本毛利与改单变更
-->
<template>
  <el-drawer
    v-model="visible"
    :title="detail ? `订单全景：${detail.orderNo}` : '订单全景'"
    size="980px"
    destroy-on-close
  >
    <div v-loading="loading" class="drawer-wrap">
      <template v-if="detail">
        <div class="overview-actions">
          <div class="overview-badges">
            <el-tag :type="getOrderMainStatusMeta(detail.orderStatus).tagType" size="small">
              订单：{{ getOrderMainStatusMeta(detail.orderStatus).label }}
            </el-tag>
            <el-tag :type="getOrderFulfillmentStatusMeta(detail.fulfillmentStatus).tagType" size="small">
              履约：{{ getOrderFulfillmentStatusMeta(detail.fulfillmentStatus).label }}
            </el-tag>
            <el-tag :type="getOrderPaymentStatusMeta(detail.paymentStatus).tagType" size="small">
              资金：{{ getOrderPaymentStatusMeta(detail.paymentStatus).label }}
            </el-tag>
            <el-tag :type="getOrderDocumentStatusMeta(detail.documentStatus).tagType" size="small">
              单证：{{ getOrderDocumentStatusMeta(detail.documentStatus).label }}
            </el-tag>
          </div>
          <div class="overview-btns">
            <el-button
              v-hasPermi="'order:order:update'"
              size="small"
              type="warning"
              plain
              @click="openChangeDialog"
            >
              发起改单
            </el-button>
            <el-button
              v-if="detail.orderStatus === 0"
              v-hasPermi="'order:order:close'"
              size="small"
              type="primary"
              @click="$emit('requestCloseCheck', detail.id)"
            >
              关单检查与结案
            </el-button>
          </div>
        </div>

        <el-descriptions :column="3" border size="small">
          <el-descriptions-item label="订单编号">
            {{ detail.orderNo }}
          </el-descriptions-item>
          <el-descriptions-item label="来源报价">
            {{ detail.quoteGroupNo ? `${detail.quoteGroupNo} v${detail.quoteVersionNo}` : detail.sourceQuoteId }}
          </el-descriptions-item>
          <el-descriptions-item label="客户公司">
            {{ detail.companyName || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="原币成交额">
            <strong>{{ detail.currency }} {{ Number(detail.totalAmount).toFixed(2) }}</strong>
          </el-descriptions-item>
          <el-descriptions-item label="锁汇快照">
            {{ detail.rateDirection || `1 ${detail.currency} = ${detail.fxRate} ${detail.baseCurrency}` }}
            （{{ formatDateTime(detail.fxLockedAt) }}）
          </el-descriptions-item>
          <el-descriptions-item label="本位币总额">
            <strong>{{ detail.baseCurrency }} {{ Number(detail.totalBaseAmount).toFixed(2) }}</strong>
          </el-descriptions-item>
          <el-descriptions-item label="实收 / 退款">
            实收 {{ detail.baseCurrency }} {{ Number(detail.paidAmount || 0).toFixed(2) }} /
            退款 {{ Number(detail.refundedAmount || 0).toFixed(2) }}
          </el-descriptions-item>
          <el-descriptions-item label="放单门槛">
            {{ getReleaseGateLabel(detail.releaseGateMode) }}
          </el-descriptions-item>
          <el-descriptions-item label="跟单 / 财务">
            {{ detail.merchandiserName || '-' }} / {{ detail.financeName || '-' }}
          </el-descriptions-item>
        </el-descriptions>

        <el-tabs v-model="activeTab" style="margin-top: 10px" @tab-change="handleTabChange">
          <!-- Tab 1: 成交行快照 -->
          <el-tab-pane label="成交行快照" name="items">
            <N1Table
              persist-key="OrderSales:items"
              :columns="itemColumns"
              :data="detail.items || []"
            >
              <template #isCustom="{ row }">
                <el-tag :type="row.isCustom ? 'warning' : 'success'" size="small">
                  {{ row.isCustom ? 'OEM非标' : '标准SKU' }}
                </el-tag>
              </template>
              <template #progress="{ row }">
                {{ row.deliveredQty }} / {{ row.orderedQty }}
              </template>
            </N1Table>
          </el-tab-pane>

          <!-- Tab 2: 分批履约 -->
          <el-tab-pane label="分批履约与交付" name="fulfillment">
            <div class="tab-toolbar">
              <span class="tab-tip">支持按行拆分多批备货、验货、出货与交付，累计出货不可超订购量</span>
              <el-button
                v-hasPermi="'order:fulfillment:manage'"
                type="primary"
                size="small"
                @click="openCreateBatch"
              >
                + 新增履约批次
              </el-button>
            </div>
            <N1Table
              persist-key="OrderSales:batches"
              :columns="batchColumns"
              :data="detail.fulfillmentBatches || []"
            >
              <template #batchNo="{ row }">
                第 {{ row.batchNo }} 批
              </template>
              <template #status="{ row }">
                <el-tag :type="getBatchStatusMeta(row.status).tagType" size="small">
                  {{ getBatchStatusMeta(row.status).label }}
                </el-tag>
              </template>
              <template #itemsSummary="{ row }">
                <span v-for="it in row.items || []" :key="it.orderItemId" class="batch-item-chip">
                  {{ it.skuCodeSnapshot || it.itemName || it.orderItemId }} × {{ it.shippedQty }}
                </span>
              </template>
              <template #action="{ row }">
                <el-button
                  v-hasPermi="'order:fulfillment:manage'"
                  link
                  type="primary"
                  @click="openUpdateBatch(row)"
                >
                  更新进度/交付
                </el-button>
              </template>
            </N1Table>
          </el-tab-pane>

          <!-- Tab 3: 外贸单证与放单门槛 -->
          <el-tab-pane label="外贸单证与放单" name="documents">
            <div class="tab-toolbar">
              <span class="tab-tip">支持 PI / CI / PL / 提单 BL 归档与放单门槛自动校验</span>
              <el-button
                v-hasPermi="'order:document:manage'"
                type="primary"
                size="small"
                @click="openUploadDoc"
              >
                + 上传单证
              </el-button>
            </div>
            <el-alert
              v-if="releaseGateWarning"
              type="error"
              show-icon
              style="margin-bottom: 10px"
              :title="releaseGateWarning"
              @close="releaseGateWarning = ''"
            />
            <N1Table
              persist-key="OrderSales:documents"
              :columns="docColumns"
              :data="detail.documents || []"
            >
              <template #docType="{ row }">
                {{ getDocumentTypeLabel(row.docType) }}
              </template>
              <template #releaseStatus="{ row }">
                <el-tag :type="getDocReleaseStatusMeta(row.releaseStatus).tagType" size="small">
                  {{ getDocReleaseStatusMeta(row.releaseStatus).label }}
                </el-tag>
              </template>
              <template #action="{ row }">
                <el-button link type="primary" @click="handleDownloadDoc(row)">
                  下载
                </el-button>
                <el-button
                  v-if="row.releaseStatus !== 2"
                  v-hasPermi="'order:document:release'"
                  link
                  type="success"
                  @click="handleReleaseDoc(row)"
                >
                  确认放单
                </el-button>
              </template>
            </N1Table>
          </el-tab-pane>

          <!-- Tab 4: 应收计划与实收核销 -->
          <el-tab-pane label="应收与实收/退款" name="payment">
            <div class="tab-toolbar">
              <h4 class="sub-heading">
                应收计划节点
              </h4>
              <div class="toolbar-btns">
                <el-button
                  v-hasPermi="'order:payment:manage'"
                  size="small"
                  @click="openPlanDialog"
                >
                  + 新增应收节点
                </el-button>
                <el-button
                  v-hasPermi="'order:payment:manage'"
                  type="primary"
                  size="small"
                  @click="openReceiptDialog(ORDER_RECEIPT_TYPE.INCOMING)"
                >
                  + 实收核销
                </el-button>
                <el-button
                  v-hasPermi="'order:payment:manage'"
                  type="danger"
                  plain
                  size="small"
                  @click="openReceiptDialog(ORDER_RECEIPT_TYPE.REFUND)"
                >
                  登记退款
                </el-button>
              </div>
            </div>
            <N1Table
              persist-key="OrderSales:receivables"
              :columns="planColumns"
              :data="detail.receivablePlans || []"
            >
              <template #status="{ row }">
                <el-tag :type="getReceivableStatusMeta(row.status).tagType" size="small">
                  {{ getReceivableStatusMeta(row.status).label }}
                </el-tag>
              </template>
            </N1Table>

            <h4 class="sub-heading" style="margin: 14px 0 8px">
              实收水单与退款凭证（多币种锁汇不可变）
            </h4>
            <N1Table
              persist-key="OrderSales:receipts"
              :columns="receiptColumns"
              :data="detail.paymentReceipts || []"
            >
              <template #receiptType="{ row }">
                <el-tag :type="row.receiptType === 1 ? 'success' : 'danger'" size="small">
                  {{ row.receiptType === 1 ? '客户汇入' : '退款支出' }}
                </el-tag>
              </template>
              <template #fxInfo="{ row }">
                1 {{ row.currency }} = {{ row.fxRate }} {{ row.baseCurrency }}
              </template>
            </N1Table>
          </el-tab-pane>

          <!-- Tab 5: 成本与毛利（严格权限隔离） -->
          <el-tab-pane
            v-if="canViewCost"
            label="成本与毛利"
            name="cost"
          >
            <div v-hasPermi="'order:cost:query'" class="cost-section">
              <div class="tab-toolbar">
                <span class="tab-tip">预估成本与财务确认成本分阶段核算，均固化下单/入账汇率</span>
                <el-button
                  v-hasPermi="'order:cost:manage'"
                  type="primary"
                  size="small"
                  @click="openCostDialog"
                >
                  + 录入预估/确认成本
                </el-button>
              </div>

              <div v-if="costSummary || hasOrderCostData(detail)" class="cost-kpi-grid">
                <div class="kpi-box">
                  <span class="kpi-label">预估成本合计</span>
                  <strong class="kpi-val">
                    {{ formatNullableMoney(costSummary?.estimatedCostBaseAmount ?? detail.estimatedCostBaseAmount, detail.baseCurrency) }}
                  </strong>
                </div>
                <div class="kpi-box">
                  <span class="kpi-label">财务确认成本</span>
                  <strong class="kpi-val">
                    {{ formatNullableMoney(costSummary?.confirmedCostBaseAmount ?? detail.confirmedCostBaseAmount, detail.baseCurrency) }}
                  </strong>
                </div>
                <div class="kpi-box">
                  <span class="kpi-label">订单毛利额</span>
                  <strong class="kpi-val">
                    {{ formatNullableMoney(costSummary?.grossProfitBaseAmount ?? detail.grossProfitBaseAmount, detail.baseCurrency) }}
                  </strong>
                </div>
                <div class="kpi-box">
                  <span class="kpi-label">毛利率 / 成本完整率</span>
                  <strong class="kpi-val">
                    {{ formatPercentValue(costSummary?.grossMarginRate ?? detail.grossMarginRate) }} /
                    {{ formatPercentValue(costSummary?.costCompletenessRate ?? detail.costCompletenessRate) }}
                  </strong>
                </div>
              </div>

              <N1Table
                persist-key="OrderSales:costs"
                :columns="costColumns"
                :data="costSummary?.items || detail.costItems || []"
              >
                <template #costStage="{ row }">
                  <el-tag :type="row.costStage === 2 ? 'success' : 'warning'" size="small">
                    {{ row.costStage === 2 ? '财务确认' : '预估' }}
                  </el-tag>
                </template>
                <template #costCategory="{ row }">
                  {{ getCostCategoryLabel(row.costCategory) }}
                </template>
              </N1Table>
            </div>
          </el-tab-pane>

          <!-- Tab 6: 改单变更审批 -->
          <el-tab-pane label="改单变更记录" name="changes">
            <N1Table
              persist-key="OrderSales:changes"
              :columns="changeColumns"
              :data="detail.changeRecords || []"
            >
              <template #changeType="{ row }">
                {{ getChangeTypeLabel(row.changeType) }}
              </template>
              <template #diffSnapshot="{ row }">
                <code class="diff-code">{{ JSON.stringify(row.diffSnapshot) }}</code>
              </template>
              <template #approvalStatus="{ row }">
                <el-tag :type="getChangeApprovalStatusMeta(row.approvalStatus).tagType" size="small">
                  {{ getChangeApprovalStatusMeta(row.approvalStatus).label }}
                </el-tag>
              </template>
              <template #action="{ row }">
                <template v-if="row.approvalStatus === 0">
                  <el-button
                    v-hasPermi="'order:order:approve'"
                    link
                    type="success"
                    @click="handleApproveChange(row.id, true)"
                  >
                    批准
                  </el-button>
                  <el-button
                    v-hasPermi="'order:order:approve'"
                    link
                    type="danger"
                    @click="handleApproveChange(row.id, false)"
                  >
                    驳回
                  </el-button>
                </template>
              </template>
            </N1Table>
          </el-tab-pane>
        </el-tabs>
      </template>
    </div>

    <!-- 新增/更新履约批次弹窗 -->
    <el-dialog
      v-model="batchDialogVisible"
      :title="editingBatchId ? '更新履约批次进度' : '创建分批履约批次'"
      width="620px"
      append-to-body
    >
      <el-form label-width="104px">
        <el-form-item label="批次状态">
          <el-select v-model="batchForm.status" style="width: 100%">
            <el-option
              v-for="opt in ORDER_BATCH_STATUS_OPTIONS"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="计划/实际出货">
          <div class="inline-pair">
            <el-date-picker
              v-model="batchForm.plannedShipDate"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="计划出货日"
              style="flex: 1"
            />
            <el-date-picker
              v-model="batchForm.actualShipDate"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="实际出货日"
              style="flex: 1"
            />
          </div>
        </el-form-item>
        <el-form-item label="承运商 / 运单号">
          <div class="inline-pair">
            <el-input v-model="batchForm.carrierName" placeholder="如 COSCO / DHL" />
            <el-input v-model="batchForm.trackingNo" placeholder="提单号 / 快递单号" />
          </div>
        </el-form-item>
        <el-form-item v-if="batchForm.status === ORDER_BATCH_STATUS.DELIVERED" label="交付凭证 Key">
          <el-input
            v-model="batchForm.deliveryProofKey"
            placeholder="签收单/交付凭证存储 Key（触发售后回访 Outbox）"
          />
        </el-form-item>
        <el-form-item v-if="batchForm.status === ORDER_BATCH_STATUS.DELAYED" label="延期原因">
          <el-input v-model="batchForm.delayReason" placeholder="填写延期原因" />
        </el-form-item>
        <el-form-item v-if="!editingBatchId" label="本批出货数量">
          <el-table :data="batchForm.items" border size="small">
            <el-table-column prop="itemName" label="商品" min-width="160" />
            <el-table-column prop="remainingQty" label="待分配余量" width="95" align="right" />
            <el-table-column label="本批数量" width="120">
              <template #default="{ row }">
                <el-input-number
                  v-model="row.shippedQty"
                  :min="0"
                  :max="row.remainingQty"
                  :precision="2"
                  :controls="false"
                  size="small"
                  style="width: 100%"
                />
              </template>
            </el-table-column>
          </el-table>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="batchDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="submitBatch">
          保存批次
        </el-button>
      </template>
    </el-dialog>

    <!-- 上传单证弹窗 -->
    <el-dialog
      v-model="docDialogVisible"
      title="上传外贸单证（PI / CI / PL / BL）"
      width="480px"
      append-to-body
    >
      <el-form label-width="96px">
        <el-form-item label="单证类型">
          <el-select v-model="docForm.docType" style="width: 100%">
            <el-option
              v-for="item in ORDER_DOCUMENT_TYPE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="关联批次">
          <el-select
            v-model="docForm.batchId"
            clearable
            placeholder="整单通用或选择履约批次"
            style="width: 100%"
          >
            <el-option
              v-for="b in detail?.fulfillmentBatches || []"
              :key="b.id"
              :label="`第 ${b.batchNo} 批 (${b.trackingNo || '待出货'})`"
              :value="b.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="选择文件">
          <el-upload
            :auto-upload="false"
            :limit="1"
            :on-change="handleDocFileChange"
            :on-remove="() => { docForm.file = null }"
          >
            <el-button size="small">
              选取本地 PDF / 图片
            </el-button>
          </el-upload>
        </el-form-item>
        <el-form-item label="文件名">
          <el-input v-model="docForm.fileName" placeholder="如 CI_ORD20261211.pdf" />
        </el-form-item>
        <el-form-item label="存储 Key">
          <el-input
            v-model="docForm.storageKey"
            placeholder="未直传文件时填写私有存储 Key"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="docDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="submitDoc">
          上传归档
        </el-button>
      </template>
    </el-dialog>

    <!-- 应收计划弹窗 -->
    <el-dialog
      v-model="planDialogVisible"
      title="新增应收计划节点"
      width="460px"
      append-to-body
    >
      <el-form label-width="96px">
        <el-form-item label="节点名称">
          <el-input v-model="planForm.phaseName" placeholder="如 30% 定金 / 70% 见提单副本" />
        </el-form-item>
        <el-form-item label="到期日">
          <el-date-picker
            v-model="planForm.dueDate"
            type="date"
            value-format="YYYY-MM-DD"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="应收币种">
          <el-select v-model="planForm.currency" style="width: 100%">
            <el-option
              v-for="cur in ORDER_CURRENCY_OPTIONS"
              :key="cur"
              :label="cur"
              :value="cur"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="应收金额">
          <el-input-number
            v-model="planForm.expectedAmount"
            :min="0.01"
            :precision="2"
            style="width: 100%"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="planDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="submitPlan">
          保存节点
        </el-button>
      </template>
    </el-dialog>

    <!-- 实收核销 / 退款锁汇弹窗 -->
    <el-dialog
      v-model="receiptDialogVisible"
      :title="receiptForm.receiptType === 1 ? '登记实收水单并核销（锁汇）' : '登记退款支出（锁汇）'"
      width="580px"
      append-to-body
    >
      <el-form label-width="104px">
        <el-form-item label="收/退币种">
          <el-select v-model="receiptForm.currency" style="width: 100%">
            <el-option
              v-for="cur in ORDER_CURRENCY_OPTIONS"
              :key="cur"
              :label="cur"
              :value="cur"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="原币金额">
          <el-input-number
            v-model="receiptForm.originalAmount"
            :min="0.01"
            :precision="2"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="银行扣费">
          <el-input-number
            v-model="receiptForm.bankFee"
            :min="0"
            :precision="2"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="锁定汇率">
          <div class="inline-pair">
            <el-input-number
              v-model="receiptForm.fxRate"
              :min="0.0001"
              :precision="6"
              style="flex: 1"
            />
            <span class="fx-preview">
              折合本位币：{{ detail?.baseCurrency }}
              {{ computeBaseAmount(receiptForm.originalAmount, receiptForm.fxRate) ?? '-' }}
            </span>
          </div>
        </el-form-item>
        <el-form-item label="到账/退款日">
          <el-date-picker
            v-model="receiptForm.receivedAt"
            type="datetime"
            value-format="x"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="水单凭证 Key">
          <el-input v-model="receiptForm.voucherStorageKey" placeholder="private/order/receipts/..." />
        </el-form-item>
        <el-form-item v-if="receiptForm.receiptType === 1 && receiptForm.allocations.length > 0" label="核销分摊">
          <el-table :data="receiptForm.allocations" border size="small">
            <el-table-column prop="phaseName" label="应收节点" min-width="140" />
            <el-table-column prop="unpaidAmount" label="待核销" width="90" align="right" />
            <el-table-column label="本次核销" width="120">
              <template #default="{ row }">
                <el-input-number
                  v-model="row.allocatedAmount"
                  :min="0"
                  :max="row.unpaidAmount"
                  :precision="2"
                  :controls="false"
                  size="small"
                  style="width: 100%"
                />
              </template>
            </el-table-column>
          </el-table>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="receiptDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="submitReceipt">
          确认锁汇入账
        </el-button>
      </template>
    </el-dialog>

    <!-- 录入成本弹窗 -->
    <el-dialog
      v-model="costDialogVisible"
      title="录入预估 / 确认成本（锁汇）"
      width="500px"
      append-to-body
    >
      <el-form label-width="96px">
        <el-form-item label="成本阶段">
          <el-select v-model="costForm.costStage" style="width: 100%">
            <el-option
              v-for="item in ORDER_COST_STAGE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="成本类别">
          <el-select v-model="costForm.costCategory" style="width: 100%">
            <el-option
              v-for="item in ORDER_COST_CATEGORY_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="供应商">
          <el-input v-model="costForm.vendorName" placeholder="工厂 / 货代名称" />
        </el-form-item>
        <el-form-item label="币种与金额">
          <div class="inline-pair">
            <el-select v-model="costForm.currency" style="width: 100px">
              <el-option
                v-for="cur in ORDER_CURRENCY_OPTIONS"
                :key="cur"
                :label="cur"
                :value="cur"
              />
            </el-select>
            <el-input-number
              v-model="costForm.originalAmount"
              :min="0.01"
              :precision="2"
              style="flex: 1"
            />
          </div>
        </el-form-item>
        <el-form-item label="锁定汇率">
          <div class="inline-pair">
            <el-input-number
              v-model="costForm.fxRate"
              :min="0.0001"
              :precision="6"
              style="flex: 1"
            />
            <span class="fx-preview">
              本位币：{{ detail?.baseCurrency }}
              {{ computeBaseAmount(costForm.originalAmount, costForm.fxRate) ?? '-' }}
            </span>
          </div>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="costForm.remark" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="costDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="submitCost">
          保存成本
        </el-button>
      </template>
    </el-dialog>

    <!-- 发起改单变更弹窗 -->
    <el-dialog
      v-model="changeDialogVisible"
      title="发起订单变更申请"
      width="500px"
      append-to-body
    >
      <el-form label-width="96px">
        <el-form-item label="变更类型">
          <el-select v-model="changeForm.changeType" style="width: 100%">
            <el-option
              v-for="item in ORDER_CHANGE_TYPE_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="changeForm.changeType === ORDER_CHANGE_TYPE.AMOUNT_QTY" label="累计减免上限">
          <el-input-number v-model="changeForm.waivedBaseAmount" :min="0" :max="Number(detail?.totalBaseAmount)" :precision="2" />
          <span>{{ detail?.baseCurrency }}，多次核准取最高值</span>
        </el-form-item>
        <el-form-item v-if="changeForm.changeType === ORDER_CHANGE_TYPE.AMOUNT_QTY && deliveryShortfalls.length" label="交付差额">
          <el-checkbox v-model="changeForm.acceptShortfalls">
            申请按以下未交付数量结案
          </el-checkbox>
          <div v-for="item in deliveryShortfalls" :key="item.orderItemId" style="width: 100%">
            {{ item.itemName }} · 未交付 {{ item.missingQty }} / {{ item.orderedQty }}
          </div>
        </el-form-item>
        <el-form-item label="变更说明/值">
          <el-input
            v-model="changeForm.summaryValue"
            placeholder="例如：交期延后至 2027-01-20 或 数量调整 +200 PCS"
          />
        </el-form-item>
        <el-form-item label="变更原因">
          <el-input
            v-model="changeForm.reason"
            type="textarea"
            :rows="3"
            placeholder="填写买家沟通或供应链变动原因"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="changeDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="submitChange">
          提交审批
        </el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<script setup lang="ts">
import type { UploadFile } from 'element-plus'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, reactive, ref } from 'vue'

import { ORDER_CURRENCY_OPTIONS, downloadOrderPrivateFileApi } from '@/api/order/quote'
import type {
  OrderBatchStatus,
  OrderChangeType,
  OrderCostCategory,
  OrderCostStage,
  OrderCostSummaryVO,
  OrderDocumentType,
  OrderDocumentVO,
  OrderFulfillmentBatchVO,
  OrderReceiptType,
  OrderSalesOrderVO,
} from '@/api/order/sales-order'
import {
  ORDER_BATCH_STATUS,
  ORDER_BATCH_STATUS_OPTIONS,
  ORDER_CHANGE_TYPE,
  ORDER_CHANGE_TYPE_OPTIONS,
  ORDER_COST_CATEGORY,
  ORDER_COST_CATEGORY_OPTIONS,
  ORDER_COST_STAGE,
  ORDER_COST_STAGE_OPTIONS,
  ORDER_DOCUMENT_TYPE,
  ORDER_DOCUMENT_TYPE_OPTIONS,
  ORDER_RECEIPT_TYPE,
  approveOrderChangeApi,
  computeBaseAmount,
  createFulfillmentBatchApi,
  createOrderChangeApi,
  createOrderCostApi,
  createPaymentReceiptApi,
  createReceivablePlanApi,
  formatNullableMoney,
  getBatchStatusMeta,
  getChangeApprovalStatusMeta,
  getChangeTypeLabel,
  getCostCategoryLabel,
  getDocReleaseStatusMeta,
  getDocumentTypeLabel,
  getOrderCostsApi,
  getOrderDocumentStatusMeta,
  getOrderFulfillmentStatusMeta,
  getOrderMainStatusMeta,
  getOrderPaymentStatusMeta,
  getReceivableStatusMeta,
  getReleaseGateLabel,
  getSalesOrderDetailApi,
  hasOrderCostData,
  releaseOrderDocumentApi,
  updateFulfillmentBatchApi,
  uploadOrderDocumentApi,
} from '@/api/order/sales-order'
import N1Table from '@/components/N1Table/index.vue'
import type { N1TableColumn } from '@/components/N1Table/types'
import { useAuthStore } from '@/stores/auth'
import { dateTimeFormatter, formatDateTime } from '@/utils/format'

const emit = defineEmits<{
  updated: []
  requestCloseCheck: [orderId: string]
}>()

const authStore = useAuthStore()
const canViewCost = computed(() => authStore.permissions.includes('order:cost:query'))

const visible = ref(false)
const loading = ref(false)
const submitting = ref(false)
const activeTab = ref('items')
const detail = ref<OrderSalesOrderVO | null>(null)
const costSummary = ref<OrderCostSummaryVO | null>(null)
const releaseGateWarning = ref('')

const itemColumns: N1TableColumn[] = [
  { field: 'isCustom', title: '行类型', width: 92, slot: 'isCustom' },
  { field: 'skuCodeSnapshot', title: '编码 / OEM 型号', minWidth: 130 },
  { field: 'itemName', title: '品名', minWidth: 170 },
  { field: 'unit', title: '单位', width: 68 },
  { field: 'progress', title: '已交付 / 订购', width: 120, align: 'right', slot: 'progress' },
  { field: 'unitPrice', title: '单价', width: 95, align: 'right' },
  { field: 'lineAmount', title: '成交金额', width: 110, align: 'right' },
]

const batchColumns: N1TableColumn[] = [
  { field: 'batchNo', title: '批次', width: 85, slot: 'batchNo' },
  { field: 'status', title: '进度状态', width: 105, slot: 'status' },
  { field: 'plannedShipDate', title: '计划出货日', width: 110 },
  { field: 'actualShipDate', title: '实际出货日', width: 110 },
  { field: 'carrierName', title: '承运商', width: 100 },
  { field: 'trackingNo', title: '运单号', minWidth: 130 },
  { field: 'itemsSummary', title: '出货商品明细', minWidth: 200, slot: 'itemsSummary' },
  { field: 'deliveredAt', title: '交付时间', minWidth: 155, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 125, fixed: 'right', slot: 'action' },
]

const docColumns: N1TableColumn[] = [
  { field: 'docType', title: '单证类型', width: 145, slot: 'docType' },
  { field: 'fileName', title: '文件名', minWidth: 180 },
  { field: 'releaseStatus', title: '放单状态', width: 105, slot: 'releaseStatus' },
  { field: 'releasedByName', title: '放单人', width: 100 },
  { field: 'releasedAt', title: '放单时间', minWidth: 155, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 145, fixed: 'right', slot: 'action' },
]

const planColumns: N1TableColumn[] = [
  { field: 'phaseName', title: '收款阶段', minWidth: 140 },
  { field: 'dueDate', title: '到期日', width: 110 },
  { field: 'currency', title: '币种', width: 70 },
  { field: 'expectedAmount', title: '应收金额', width: 115, align: 'right' },
  { field: 'allocatedAmount', title: '已核销', width: 115, align: 'right' },
  { field: 'status', title: '状态', width: 105, slot: 'status' },
]

const receiptColumns: N1TableColumn[] = [
  { field: 'receiptType', title: '类型', width: 100, slot: 'receiptType' },
  { field: 'currency', title: '原币', width: 70 },
  { field: 'originalAmount', title: '原币金额', width: 110, align: 'right' },
  { field: 'bankFee', title: '银行扣费', width: 95, align: 'right' },
  { field: 'fxInfo', title: '锁定汇率', minWidth: 160, slot: 'fxInfo' },
  { field: 'baseAmount', title: '本位币净额', width: 120, align: 'right' },
  { field: 'receivedAt', title: '到账时间', minWidth: 155, formatter: dateTimeFormatter },
]

const costColumns: N1TableColumn[] = [
  { field: 'costStage', title: '阶段', width: 95, slot: 'costStage' },
  { field: 'costCategory', title: '成本类别', width: 110, slot: 'costCategory' },
  { field: 'vendorName', title: '供应商/服务商', minWidth: 150 },
  { field: 'currency', title: '币种', width: 70 },
  { field: 'originalAmount', title: '原币金额', width: 110, align: 'right' },
  { field: 'fxRate', title: '锁定汇率', width: 95, align: 'right' },
  { field: 'baseAmount', title: '本位币金额', width: 115, align: 'right' },
  { field: 'remark', title: '备注', minWidth: 150 },
]

const changeColumns: N1TableColumn[] = [
  { field: 'changeType', title: '变更类型', width: 130, slot: 'changeType' },
  { field: 'reason', title: '变更原因', minWidth: 170 },
  { field: 'diffSnapshot', title: '差异快照', minWidth: 200, slot: 'diffSnapshot' },
  { field: 'approvalStatus', title: '审批状态', width: 110, slot: 'approvalStatus' },
  { field: 'approvedByName', title: '审批人', width: 100 },
  { field: 'createTime', title: '提交时间', minWidth: 155, formatter: dateTimeFormatter },
  { field: 'action', title: '操作', width: 120, fixed: 'right', slot: 'action' },
]

const batchDialogVisible = ref(false)
const editingBatchId = ref<string | null>(null)
const batchForm = reactive({
  status: ORDER_BATCH_STATUS.PREPARING as OrderBatchStatus,
  plannedShipDate: '',
  actualShipDate: '',
  carrierName: '',
  trackingNo: '',
  deliveryProofKey: '',
  delayReason: '',
  items: [] as { orderItemId: string, itemName: string, remainingQty: number, shippedQty: number }[],
})

const docDialogVisible = ref(false)
const docForm = reactive({
  docType: ORDER_DOCUMENT_TYPE.CI as OrderDocumentType,
  batchId: undefined as string | undefined,
  fileName: '',
  storageKey: '',
  file: null as File | null,
})

const planDialogVisible = ref(false)
const planForm = reactive({
  phaseName: '',
  dueDate: '',
  currency: 'USD',
  expectedAmount: 0,
})

const receiptDialogVisible = ref(false)
const receiptForm = reactive({
  receiptType: ORDER_RECEIPT_TYPE.INCOMING as OrderReceiptType,
  currency: 'USD',
  originalAmount: 0,
  bankFee: 0,
  fxRate: 1,
  receivedAt: String(Date.now()),
  voucherStorageKey: '',
  allocations: [] as { planId: string, phaseName: string, unpaidAmount: number, allocatedAmount: number }[],
})

const costDialogVisible = ref(false)
const costForm = reactive({
  costStage: ORDER_COST_STAGE.ESTIMATED as OrderCostStage,
  costCategory: ORDER_COST_CATEGORY.PROCUREMENT as OrderCostCategory,
  vendorName: '',
  currency: 'CNY',
  originalAmount: 0,
  fxRate: 1,
  remark: '',
})

const changeDialogVisible = ref(false)
const deliveryShortfalls = computed(() => (detail.value?.items ?? []).map(item => ({
  orderItemId: item.id, itemName: item.itemName, orderedQty: Number(item.orderedQty),
  missingQty: Number((Number(item.orderedQty) - Number(item.deliveredQty)).toFixed(4)),
})).filter(item => item.missingQty > 0))

const changeForm = reactive({
  acceptShortfalls: false,
  waivedBaseAmount: 0,
  changeType: ORDER_CHANGE_TYPE.DELIVERY_DATE as OrderChangeType,
  summaryValue: '',
  reason: '',
})

function formatPercentValue(rate: number | null | undefined): string {
  if (rate == null || Number.isNaN(Number(rate))) {
    return '-'
  }
  const num = Number(rate)
  const pct = Math.abs(num) <= 1 ? num * 100 : num
  return `${pct.toFixed(1)}%`
}

async function open(orderId: string): Promise<void> {
  releaseGateWarning.value = ''
  costSummary.value = null
  activeTab.value = 'items'
  visible.value = true
  await loadDetail(orderId)
}

async function refresh(): Promise<void> {
  if (!visible.value || !detail.value) {
    return
  }
  await loadDetail(detail.value.id)
}

async function loadDetail(orderId: string): Promise<void> {
  loading.value = true
  try {
    detail.value = await getSalesOrderDetailApi(orderId)
    if (canViewCost.value && activeTab.value === 'cost') {
      costSummary.value = await getOrderCostsApi(orderId).catch(() => null)
    }
  }
  finally {
    loading.value = false
  }
}

async function handleTabChange(name: string | number): Promise<void> {
  if (name === 'cost' && canViewCost.value && detail.value) {
    costSummary.value = await getOrderCostsApi(detail.value.id).catch(() => null)
  }
}

function openCreateBatch(): void {
  if (!detail.value) {
    return
  }
  editingBatchId.value = null
  batchForm.status = ORDER_BATCH_STATUS.PREPARING
  batchForm.plannedShipDate = ''
  batchForm.actualShipDate = ''
  batchForm.carrierName = ''
  batchForm.trackingNo = ''
  batchForm.deliveryProofKey = ''
  batchForm.delayReason = ''
  batchForm.items = (detail.value.items || []).map((item) => {
    const remaining = Math.max(0, Number(item.orderedQty) - Number(item.deliveredQty || 0))
    return {
      orderItemId: item.id,
      itemName: `${item.skuCodeSnapshot || 'OEM'} - ${item.itemName}`,
      remainingQty: remaining,
      shippedQty: remaining,
    }
  })
  batchDialogVisible.value = true
}

function openUpdateBatch(batch: OrderFulfillmentBatchVO): void {
  editingBatchId.value = batch.id
  batchForm.status = batch.status
  batchForm.plannedShipDate = batch.plannedShipDate || ''
  batchForm.actualShipDate = batch.actualShipDate || ''
  batchForm.carrierName = batch.carrierName || ''
  batchForm.trackingNo = batch.trackingNo || ''
  batchForm.deliveryProofKey = batch.deliveryProofKey || ''
  batchForm.delayReason = batch.delayReason || ''
  batchDialogVisible.value = true
}

async function submitBatch(): Promise<void> {
  if (!detail.value) {
    return
  }
  submitting.value = true
  try {
    if (editingBatchId.value) {
      await updateFulfillmentBatchApi(editingBatchId.value, {
        status: batchForm.status,
        plannedShipDate: batchForm.plannedShipDate || undefined,
        actualShipDate: batchForm.actualShipDate || undefined,
        deliveredAt: batchForm.status === ORDER_BATCH_STATUS.DELIVERED ? Date.now() : undefined,
        carrierName: batchForm.carrierName.trim() || undefined,
        trackingNo: batchForm.trackingNo.trim() || undefined,
        deliveryProofKey: batchForm.deliveryProofKey.trim() || undefined,
        delayReason: batchForm.delayReason.trim() || undefined,
      })
      ElMessage.success('履约批次已更新')
    }
    else {
      const validItems = batchForm.items
        .filter(item => item.shippedQty > 0)
        .map(item => ({ orderItemId: item.orderItemId, shippedQty: item.shippedQty }))
      if (validItems.length === 0) {
        ElMessage.warning('请至少填写一项大于 0 的出货数量')
        return
      }
      await createFulfillmentBatchApi(detail.value.id, {
        status: batchForm.status,
        plannedShipDate: batchForm.plannedShipDate || undefined,
        carrierName: batchForm.carrierName.trim() || undefined,
        trackingNo: batchForm.trackingNo.trim() || undefined,
        items: validItems,
      })
      ElMessage.success('履约批次已创建')
    }
    batchDialogVisible.value = false
    await loadDetail(detail.value.id)
    emit('updated')
  }
  finally {
    submitting.value = false
  }
}

function openUploadDoc(): void {
  docForm.docType = ORDER_DOCUMENT_TYPE.CI
  docForm.batchId = undefined
  docForm.fileName = ''
  docForm.storageKey = ''
  docForm.file = null
  docDialogVisible.value = true
}

function handleDocFileChange(uploadFile: UploadFile): void {
  const raw = uploadFile.raw || null
  docForm.file = raw
  if (raw && !docForm.fileName) {
    docForm.fileName = raw.name
  }
}

async function submitDoc(): Promise<void> {
  if (!detail.value) {
    return
  }
  if (!docForm.file && (!docForm.fileName.trim() || !docForm.storageKey.trim())) {
    ElMessage.warning('请选择文件或填写文件名与私有存储 Key')
    return
  }
  submitting.value = true
  try {
    if (docForm.file) {
      const formData = new FormData()
      formData.append('file', docForm.file)
      formData.append('docType', String(docForm.docType))
      if (docForm.batchId) {
        formData.append('batchId', docForm.batchId)
      }
      if (docForm.fileName.trim()) {
        formData.append('fileName', docForm.fileName.trim())
      }
      await uploadOrderDocumentApi(detail.value.id, formData)
    }
    else {
      await uploadOrderDocumentApi(detail.value.id, {
        docType: docForm.docType,
        batchId: docForm.batchId || null,
        fileName: docForm.fileName.trim(),
        storageKey: docForm.storageKey.trim(),
      })
    }
    ElMessage.success('单证已上传归档')
    docDialogVisible.value = false
    await loadDetail(detail.value.id)
    emit('updated')
  }
  finally {
    submitting.value = false
  }
}

async function handleDownloadDoc(doc: OrderDocumentVO): Promise<void> {
  const blob = await downloadOrderPrivateFileApi(doc.storageKey, doc.fileName)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = doc.fileName
  link.click()
  URL.revokeObjectURL(url)
}

async function handleReleaseDoc(doc: OrderDocumentVO): Promise<void> {
  if (!detail.value) {
    return
  }
  releaseGateWarning.value = ''
  const result = await releaseOrderDocumentApi(doc.id)
  if (!result.released) {
    const gapText = result.shortfallAmount != null
      ? `（缺口 ${result.currency || detail.value.currency} ${Number(result.shortfallAmount).toFixed(2)}，责任角色：${result.responsibleRole || '财务'}）`
      : ''
    releaseGateWarning.value = `${result.blockedReason || '未满足先款后放单前置门槛，禁止放单'}${gapText}`
    return
  }
  ElMessage.success('单证放单成功')
  await loadDetail(detail.value.id)
  emit('updated')
}

function openPlanDialog(): void {
  if (!detail.value) {
    return
  }
  planForm.phaseName = ''
  planForm.dueDate = ''
  planForm.currency = detail.value.currency
  planForm.expectedAmount = 0
  planDialogVisible.value = true
}

async function submitPlan(): Promise<void> {
  if (!detail.value || !planForm.phaseName.trim() || !planForm.dueDate || planForm.expectedAmount <= 0) {
    ElMessage.warning('请完善应收节点名称、到期日与金额')
    return
  }
  submitting.value = true
  try {
    await createReceivablePlanApi(detail.value.id, {
      phaseName: planForm.phaseName.trim(),
      dueDate: planForm.dueDate,
      currency: planForm.currency,
      expectedAmount: planForm.expectedAmount,
    })
    ElMessage.success('应收计划节点已创建')
    planDialogVisible.value = false
    await loadDetail(detail.value.id)
    emit('updated')
  }
  finally {
    submitting.value = false
  }
}

function openReceiptDialog(receiptType: OrderReceiptType): void {
  if (!detail.value) {
    return
  }
  receiptForm.receiptType = receiptType
  receiptForm.currency = detail.value.currency
  receiptForm.originalAmount = 0
  receiptForm.bankFee = 0
  receiptForm.fxRate = Number(detail.value.fxRate || 1)
  receiptForm.receivedAt = String(Date.now())
  receiptForm.voucherStorageKey = ''
  receiptForm.allocations = (detail.value.receivablePlans || [])
    .filter(plan => Number(plan.expectedAmount) > Number(plan.allocatedAmount || 0))
    .map(plan => ({
      planId: plan.id,
      phaseName: plan.phaseName,
      unpaidAmount: Number((Number(plan.expectedAmount) - Number(plan.allocatedAmount || 0)).toFixed(2)),
      allocatedAmount: 0,
    }))
  receiptDialogVisible.value = true
}

async function submitReceipt(): Promise<void> {
  if (!detail.value || receiptForm.originalAmount <= 0 || receiptForm.fxRate <= 0) {
    ElMessage.warning('请填写有效的金额与大于 0 的锁定汇率')
    return
  }
  submitting.value = true
  try {
    const allocations = receiptForm.receiptType === ORDER_RECEIPT_TYPE.INCOMING
      ? receiptForm.allocations
        .filter(item => item.allocatedAmount > 0)
        .map(item => ({ planId: item.planId, allocatedAmount: item.allocatedAmount }))
      : undefined
    await createPaymentReceiptApi(detail.value.id, {
      receiptType: receiptForm.receiptType,
      currency: receiptForm.currency,
      originalAmount: receiptForm.originalAmount,
      bankFee: receiptForm.bankFee,
      fxRate: receiptForm.fxRate,
      rateDirection: `1 ${receiptForm.currency} = ${receiptForm.fxRate} ${detail.value.baseCurrency}`,
      receivedAt: Number(receiptForm.receivedAt),
      voucherStorageKey: receiptForm.voucherStorageKey.trim() || undefined,
      allocations,
    })
    ElMessage.success(receiptForm.receiptType === 1 ? '实收核销并锁汇入账' : '退款凭证已登记')
    receiptDialogVisible.value = false
    await loadDetail(detail.value.id)
    emit('updated')
  }
  finally {
    submitting.value = false
  }
}

function openCostDialog(): void {
  if (!detail.value) {
    return
  }
  costForm.costStage = ORDER_COST_STAGE.ESTIMATED
  costForm.costCategory = ORDER_COST_CATEGORY.PROCUREMENT
  costForm.vendorName = ''
  costForm.currency = detail.value.baseCurrency || 'CNY'
  costForm.originalAmount = 0
  costForm.fxRate = 1
  costForm.remark = ''
  costDialogVisible.value = true
}

async function submitCost(): Promise<void> {
  if (!detail.value || costForm.originalAmount <= 0 || costForm.fxRate <= 0) {
    ElMessage.warning('请填写大于 0 的成本金额与汇率')
    return
  }
  submitting.value = true
  try {
    await createOrderCostApi(detail.value.id, {
      costStage: costForm.costStage,
      costCategory: costForm.costCategory,
      vendorName: costForm.vendorName.trim() || undefined,
      currency: costForm.currency,
      originalAmount: costForm.originalAmount,
      fxRate: costForm.fxRate,
      rateDirection: `1 ${costForm.currency} = ${costForm.fxRate} ${detail.value.baseCurrency}`,
      remark: costForm.remark.trim() || undefined,
    })
    ElMessage.success('成本明细已录入')
    costDialogVisible.value = false
    await loadDetail(detail.value.id)
    costSummary.value = await getOrderCostsApi(detail.value.id).catch(() => null)
    emit('updated')
  }
  finally {
    submitting.value = false
  }
}

function openChangeDialog(): void {
  changeForm.changeType = ORDER_CHANGE_TYPE.DELIVERY_DATE
  changeForm.acceptShortfalls = false
  changeForm.waivedBaseAmount = 0
  changeForm.summaryValue = ''
  changeForm.reason = ''
  changeDialogVisible.value = true
}

async function submitChange(): Promise<void> {
  if (!detail.value || !changeForm.reason.trim()) {
    ElMessage.warning('请填写改单变更原因')
    return
  }
  submitting.value = true
  try {
    await createOrderChangeApi(detail.value.id, {
      changeType: changeForm.changeType,
      diffSnapshot: {
        summary: changeForm.summaryValue.trim(),
        ...(changeForm.changeType === ORDER_CHANGE_TYPE.AMOUNT_QTY && changeForm.acceptShortfalls
          ? { deliveryShortfalls: deliveryShortfalls.value } : {}),
        ...(changeForm.changeType === ORDER_CHANGE_TYPE.AMOUNT_QTY && changeForm.waivedBaseAmount > 0
          ? { waivedBaseAmount: changeForm.waivedBaseAmount, baseCurrency: detail.value.baseCurrency, totalBaseAmount: Number(detail.value.totalBaseAmount) }
          : {}),
      },
      reason: changeForm.reason.trim(),
    })
    ElMessage.success('改单变更申请已提交审批')
    changeDialogVisible.value = false
    await loadDetail(detail.value.id)
    emit('updated')
  }
  finally {
    submitting.value = false
  }
}

async function handleApproveChange(changeId: string, approved: boolean): Promise<void> {
  if (!detail.value) {
    return
  }
  const commentResult = await ElMessageBox.prompt(
    approved ? '请输入批准生效意见（可选）' : '请输入驳回原因',
    approved ? '批准改单' : '驳回改单',
    { inputPlaceholder: '审批意见' },
  ).catch(() => null)
  if (!commentResult) {
    return
  }
  await approveOrderChangeApi(changeId, {
    approved,
    comment: commentResult.value?.trim() || undefined,
  })
  ElMessage.success(approved ? '改单已批准生效' : '改单已驳回')
  await loadDetail(detail.value.id)
  emit('updated')
}

defineExpose({ open, refresh })
</script>

<style scoped>
.drawer-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.overview-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.overview-badges,
.overview-btns,
.toolbar-btns {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.tab-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.tab-tip {
  font-size: 12px;
  color: var(--n1-text-2);
}

.sub-heading {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--n1-text-1);
}

.batch-item-chip {
  display: inline-block;
  margin-right: 6px;
  padding: 2px 6px;
  border-radius: var(--n1-radius-small);
  background: var(--n1-fill-hover);
  font-size: 12px;
}

.cost-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 10px;
}

.kpi-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--n1-border);
  border-radius: var(--n1-radius-small);
  background: var(--n1-card-bg);
}

.kpi-label {
  font-size: 12px;
  color: var(--n1-text-2);
}

.kpi-val {
  font-size: 16px;
  color: var(--n1-text-1);
}

.diff-code {
  font-size: 12px;
  color: var(--n1-text-2);
}

.inline-pair {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.fx-preview {
  white-space: nowrap;
  font-size: 12px;
  color: var(--n1-text-2);
}
</style>
