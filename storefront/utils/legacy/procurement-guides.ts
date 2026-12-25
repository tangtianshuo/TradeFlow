export const backpackCategorySlug = 'forest-firefighting-backpacks'
export const backpackRfqGuideSlug = 'firefighting-backpack-rfq-checklist'

export const procurementGuides = [
  {
    slug: 'firefighting-backpack-buying-guide',
    en: {
      title: 'How to choose a wildland firefighting backpack sprayer',
      description: 'Compare flexible and rigid reservoirs, loaded weight, harness fit and replaceable parts before choosing a backpack sprayer.',
      sections: [
        {
          title: 'Compare flexible and rigid reservoirs',
          body: 'A flexible reservoir can pack down when empty. A rigid reservoir keeps its shape, so check its fixed dimensions against your vehicle or storage rack. For a flexible model, ask whether the reservoir is a replaceable inner bag and whether the outer shell can be ordered separately. Compare the water-contact material and the shell material as separate specifications.',
        },
        {
          title: 'Compare weight with the same fill level',
          body: 'Ask for the empty weight of the complete assembly, including the hose, pump and harness. Each litre of water adds about one kilogram. For example, a 20 L fill adds about 2 kg more water weight than an 18 L fill. Check harness adjustment and fit over the clothing your team uses.',
        },
        {
          title: 'Check the fill opening and connections',
          body: 'Record the cap and fill-opening dimensions, hose length and connection type. For a replacement part, share a photo of the fitting and its markings, along with the original model. Ask which caps, seals, hoses and pump assemblies can be ordered separately.',
        },
        {
          title: 'Compare documented configurations',
          body: 'Use the model comparison linked below to shortlist candidates. If a model is listed with both 18 L and 20 L options, ask which capacity, hose and pump assembly are included in the quotation. Request a specification sheet for the exact configuration before placing an order.',
        },
      ],
    },
    'zh-CN': {
      title: '森林消防背负式喷雾器选购指南',
      description: '选购森林消防背负式喷雾器前，比较软体水袋与硬质水箱、满载重量、背负调节方式和可更换部件。',
      sections: [
        {
          title: '比较软体水袋与硬质水箱',
          body: '软体水袋排空后便于折叠收纳。硬质水箱外形固定，选型时可用车载储物格或货架的尺寸核对。比较软体款时，分别核对接触水的内袋材质和外层材料，并询问两者能否分别更换。',
        },
        {
          title: '按相同条件比较重量和背负方式',
          body: '核对空重是否已包含软管、泵和背带。每升水约增加 1 公斤重量，例如装满 20 L 的水量比 18 L 约重 2 公斤。核对背带的调节范围，以及穿着团队常用防护服时的贴合情况。',
        },
        {
          title: '核对注水口和连接部件',
          body: '记录盖口尺寸、注水口尺寸、软管长度和接口类型。采购替换件时，提供原设备型号以及接头实物和标识的照片。询问盖子、密封件、软管和泵组件能否按件订购。',
        },
        {
          title: '按已公布的配置对比型号',
          body: '通过下方型号对比挑选候选产品。若同一型号标有 18 L 和 20 L 两种容量，请确认报价对应容量以及包含的软管和泵组件。下单前索取对应配置的规格书。',
        },
      ],
    },
  },
  {
    slug: backpackRfqGuideSlug,
    en: {
      title: 'RFQ checklist for bulk firefighting backpack orders',
      description: 'Prepare model, quantity, spare-parts, packing and documentation requirements for comparable firefighting backpack quotations.',
      sections: [
        {
          title: 'Identify the exact item and configuration',
          body: 'Include the SKU or product link, model, reservoir capacity and quantity for each line. Split different capacities or hose assemblies into separate lines. For repeat orders, add the previous order reference or a photo of the product label.',
        },
        {
          title: 'Specify samples, accessories and spare parts',
          body: 'List any samples, replacement reservoirs, caps, hoses or seals separately. For parts that must fit equipment already in service, provide its model and fitting markings. Ask the supplier to show which items are included with the equipment and which have their own SKU and price.',
        },
        {
          title: 'Request packing details and delivery terms',
          body: 'Provide the destination and required arrival date. If shipment costs depend on carton size or weight, ask for units per carton, outer dimensions and gross weight. Request the minimum order quantity, lead time, delivery terms and quote validity for the configuration being priced.',
        },
        {
          title: 'List required documents before approving the order',
          body: 'State the required language and ask for the current specification sheet, manual and any project-specific test documentation. Check that the manufacturer and model shown on each document match the quoted goods. Where the project specifies a standard, record the exact designation and edition in the request.',
        },
      ],
    },
    'zh-CN': {
      title: '森林消防背包批量询价清单',
      description: '整理 SKU、容量、数量、备件、包装、交期和资料要求，方便逐项比较森林消防背包报价。',
      sections: [
        {
          title: '逐项填写型号、配置与数量',
          body: '每行写明 SKU 或商品链接、型号、水袋容量及数量。不同容量或不同软管组件分别列项。复购时附上原订单编号或产品铭牌照片，便于核对配置。',
        },
        {
          title: '单列样品、附件与备件',
          body: '将样品、备用水袋、盖子、软管和密封件单独列出。备件需要适配现有设备时，提供原设备型号及接口标识。请供应方区分随设备附带的部件和需单独报价的配件。',
        },
        {
          title: '确认包装、交期及交货条件',
          body: '写明收货目的地和期望到货时间。运费取决于包装时，请提供装箱数、外箱尺寸和毛重。对每项配置确认起订量、备货周期、交货条件和报价有效期。',
        },
        {
          title: '下单前核对规格书与项目文件',
          body: '明确资料语言，并索取对应配置的规格书、说明书和项目要求的检测报告。核对文件上的生产商与型号是否对应报价商品。项目规定了标准时，在询价单上列出标准编号和版本。',
        },
      ],
    },
  },
]

export type ProcurementGuide = typeof procurementGuides[number]

export function guideCopy(guide: ProcurementGuide, locale: string) {
  return guide[locale === 'zh-CN' ? 'zh-CN' : 'en']
}
