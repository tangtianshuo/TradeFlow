type Copy = { title: string; description: string }
type Answer = { question: string; answer: string }
type Bilingual<T> = { en: T; 'zh-CN': T }

type EquipmentQuestion = Bilingual<Answer> & {
  id: string
  products: readonly string[]
}

export type EquipmentFaq = Bilingual<Copy> & {
  slug: string
  categories: readonly string[]
  application?: string
  questions: readonly EquipmentQuestion[]
  references?: readonly ({ href: string } & Bilingual<string>)[]
}

export const equipmentFaqs: readonly EquipmentFaq[] = [
  {
    slug: 'wildland-firefighting-equipment-faq',
    categories: ['forest-firefighting-backpacks', 'wildland-tools'],
    application: 'wildland-readiness',
    en: { title: 'Wildland Firefighting Equipment FAQ', description: 'Compare JOIN GOAL backpack pumps, reservoir sizes, fittings, fire flappers and hand tools for forestry crews and equipment buyers.' },
    'zh-CN': { title: '森林消防装备采购问答', description: '对比杰杰高森林消防背包的容量和接口，了解森林消防拍及手工具的选型和备件要求。' },
    questions: [
      {
        id: 'backpack-capacity-and-weight', products: ['FIR-001', 'FIR-002', 'FIR-003', 'FIR-004'],
        en: { question: 'Which firefighting backpacks come in 16 L, 18 L or 20 L, and how heavy are they when full?', answer: 'LB-FFK-001 and LB-FFK-004 are listed in 18 L and 20 L, LB-FFK-002 in 16 L and 18 L, and LB-FFK-003 in all three sizes. Water adds about 1 kg per litre. Using the listed 2 kg equipment weight, a 20 L LB-FFK-003 is about 22 kg filled with water, before any separately carried gear. Compare loaded weight and fit before choosing capacity for a crew.' },
        'zh-CN': { question: '哪些森林消防背包有 16、18 或 20 升规格？装满后有多重？', answer: 'LB-FFK-001 和 LB-FFK-004 有 18 升和 20 升，LB-FFK-002 有 16 升和 18 升，LB-FFK-003 三种容量都有。每升水约重 1 公斤。按目录标注的 2 公斤设备重量估算，20 升 LB-FFK-003 装满水约重 22 公斤，另行携带的装备另计。给队伍选型时，可以同时评估满载重量和试背体验。' },
      },
      {
        id: 'reservoir-material-and-fit', products: ['FIR-001', 'FIR-002', 'FIR-003', 'FIR-004'],
        en: { question: 'How do PVC and Oxford-fabric fire backpacks differ, and will they fit over a work pack?', answer: 'LB-FFK-002 lists a 900D Oxford outer shell and a rubber water bag. LB-FFK-001 and LB-FFK-003 list PVC reservoir material, while LB-FFK-004 lists PVC and 1000D Cordura. Check the selected model’s dimensions and try the harness with the clothing and pack your crew actually wears. For leak or wear concerns, ask about replacement reservoirs, caps and seals for that exact model.' },
        'zh-CN': { question: 'PVC 和牛津布消防背包有什么区别？能和现有作业背包一起背吗？', answer: 'LB-FFK-002 的目录列出 900D 牛津布外层及橡胶内水袋，LB-FFK-001、003 列出 PVC 水袋材质，LB-FFK-004 列出 PVC 和 1000D Cordura。核对所选型号的尺寸，并配合队员实际穿着和背包试背。若关注渗漏或磨损，询价时按型号核对水袋、盖子和密封件的替换选项。' },
      },
      {
        id: 'fill-port-and-hose-spares', products: ['FIR-001', 'FIR-002', 'FIR-003', 'FIR-004'],
        en: { question: 'Can I use the same cap, hose or spray gun on different backpack models?', answer: 'Order replacement parts against the backpack model and the connector on the actual unit. LB-FFK-001 lists a brass screw connection, LB-FFK-002 a connector assembly, and LB-FFK-003 and LB-FFK-004 a quick-insertion connection. All four list a 1.5 m hose, but hose length alone does not establish fit. Share photos of both ends and ask which parts are supplied with the quoted configuration.' },
        'zh-CN': { question: '不同型号的森林消防背包能共用盖子、软管或喷枪吗？', answer: '采购备件时按背包型号和实物接口核对。LB-FFK-001 标注黄铜螺纹，LB-FFK-002 标注连接组件，LB-FFK-003 和 LB-FFK-004 标注快插连接。四款都标注 1.5 米软管，仅凭长度无法判断能否适配。询价可附两端接口照片，并确认报价中包含哪些部件。' },
      },
      {
        id: 'spray-pattern-and-agent', products: ['FIR-001', 'FIR-002', 'FIR-003', 'FIR-004'],
        en: { question: 'What should buyers confirm about spray patterns and permitted extinguishing agents?', answer: 'Ask for the spray gun supplied with the backpack, its available patterns and the test conditions for any quoted range. The catalogue lists LB-FFK-001, LB-FFK-003 and LB-FFK-004 for water only. LB-FFK-002 also lists extinguishing agent as an option. For LB-FFK-002, request written compatibility for the specific product and concentration before ordering it for that use.' },
        'zh-CN': { question: '询价时如何核对喷射形式和可用灭火介质？', answer: '确认随包喷枪、支持的喷射形式及标称射程的测试条件。目录标注 LB-FFK-001、003、004 仅用水，LB-FFK-002 另外列出灭火剂选项。如果拟选 LB-FFK-002 搭配灭火剂，采购前应按具体药剂与浓度取得书面兼容性确认。' },
      },
      {
        id: 'fixed-vs-telescopic-flapper', products: ['FIR-005', 'FIR-014', 'FIR-018', 'FIR-019'],
        en: { question: 'How do I compare fixed-handle and telescopic fire flappers?', answer: 'Start with the available storage length, assembled length, head dimensions and replacement paddle availability. FIR-005 is listed with a 1.5 m fixed fiberglass handle. FIR-014 is listed with a telescopic aluminum handle. Include FIR-018 and FIR-019 when comparing rubber or fan-shaped paddle options, and confirm the exact head attachment and packed dimensions before buying spare parts.' },
        'zh-CN': { question: '固定柄和伸缩柄消防拍怎么选？', answer: '先核对收纳长度、组装长度、拍头尺寸和替换拍头的供货情况。FIR-005 标注 1.5 米玻璃纤维固定柄，FIR-014 标注铝制伸缩柄。对比橡胶拍头和扇形拍头时可查看 FIR-018、FIR-019，采购备件前确认拍头连接形式及包装尺寸。' },
      },
      {
        id: 'rakes-hoes-and-combination-tools', products: ['FIR-006', 'FIR-007', 'FIR-015', 'FIR-016'],
        en: { question: 'How do a McLeod rake, hoe, shovel and multipurpose tool differ when comparing crew equipment?', answer: 'Compare each tool by head shape, head width, handle length and assembled weight. FIR-007 is the listed six-tooth McLeod rake. FIR-015 is the shovel, FIR-016 the wooden-handled hoe, and FIR-006 the multipurpose hand tool. Before choosing one tool for several line items, compare its head profile with each profile on the department’s approved equipment list.' },
        'zh-CN': { question: 'McLeod 耙、锄头、铲和多功能工具怎么对比？', answer: '按头部结构、宽度、手柄长度及组装重量逐项比较。FIR-007 是目录中的六齿 McLeod 耙，FIR-015 是消防铲，FIR-016 是木柄消防锄，FIR-006 是多功能手工具。若考虑用一件多功能工具覆盖多个采购项，先逐项对照部门清单要求的头部结构。' },
      },
      {
        id: 'axes-picks-and-vehicle-storage', products: ['FIR-008', 'FIR-009', 'FIR-012', 'FIR-013', 'FIR-017'],
        en: { question: 'Which measurements matter when buying axes, a pickaxe, machete or hook for a vehicle tool locker?', answer: 'Measure the usable compartment before choosing the tool. Compare the full-size FIR-008 pick-head axe with the compact FIR-013, and verify total length and head dimensions for the FIR-009 pickaxe. Record the FIR-012 machete’s packed length with its guard and the FIR-017 hook’s collapsed length, supplied connector and attachment options.' },
        'zh-CN': { question: '给消防车工具舱配斧、镐、砍刀及伸缩钩，需要核对哪些尺寸？', answer: '先测量工具舱的可用空间。对比标准尺寸尖头斧 FIR-008 和小型尖头斧 FIR-013，并核对消防镐 FIR-009 的全长及镐头尺寸。对于砍刀 FIR-012，记录带护套的收纳长度。对于伸缩钩 FIR-017，确认收拢长度、随货连接件和附件选项。' },
      },
      {
        id: 'powered-tools-and-specialty-equipment', products: ['FIR-021', 'FIR-022', 'FIR-023'],
        en: { question: 'What documentation belongs in a quote for a backpack blower, chainsaw or agency-specified drip torch?', answer: 'List each item separately and request a model data sheet and spare-parts list. For blower FIR-022, specify the engine variant and request assembled weight and included accessories. For chainsaw FIR-023, identify the exact saw and request its compatible bar and chain list. For agency-specified drip torch FIR-021, ask for the quoted capacity and the product documentation required by your purchasing authority.' },
        'zh-CN': { question: '背负式风机、链锯和单位指定点火器询价应附哪些资料？', answer: '逐项索取型号规格书和备件清单。为风机 FIR-022 注明发动机版本，核对整机重量和随附件。链锯 FIR-023 按准确机型索取适配的导板、链条清单。单位指定点火器 FIR-021 按采购方要求核对所报容量和产品资料。' },
      },
    ],
  },
  {
    slug: 'fire-hose-and-fire-safety-faq',
    categories: ['hoses', 'vehicle-fire', 'fire-safety-accessories'],
    en: { title: 'Fire Hose, Nozzle & Fire Safety Equipment FAQ', description: 'Check fire hose and nozzle compatibility, vehicle extinguisher fit and documentation for fire blankets and fire safety accessories.' },
    'zh-CN': { title: '消防水带、水枪与防火器材采购问答', description: '核对水带与水枪的接口兼容性、车载灭火器适配尺寸，以及灭火毯等防火器材的采购资料。' },
    references: [
      { href: 'https://www.nfpa.org/education-and-research/fire-protection-systems/comprehensive-guide-to-portable-fire-extinguishers', en: 'NFPA guide to portable fire extinguisher ratings and maintenance', 'zh-CN': 'NFPA 手提式灭火器级别与维护资料' },
    ],
    questions: [
      {
        id: 'hose-coupling-and-nozzle-fit', products: ['FIR-020', 'FIR-024'],
        en: { question: 'Will the 30 m fire hose fit my existing pump outlet or fire nozzle?', answer: 'FIR-024 is listed in 1, 1.5, 2 and 2.5 inch sizes with aluminum couplings. Verify the coupling standard, size and connector type at both ends. Matching hose diameters or coupling materials do not establish compatibility. For FIR-020, ask for the exact inlet fitting and compare the nozzle’s published flow and working pressure with the pump and hose documentation for your system.' },
        'zh-CN': { question: '30 米消防水带能接现有水泵或水枪吗？', answer: 'FIR-024 有 1、1.5、2、2.5 英寸规格，目录列出铝制接口。请逐端核对连接标准、规格和形式，仅口径或接头材质相同无法确认适配。选配 FIR-020 时，索取水枪的确切进水接口、流量和工作压力，并与现有水泵、水带资料核对。' },
      },
      {
        id: 'hose-and-nozzle-rfq', products: ['FIR-020', 'FIR-024'],
        en: { question: 'What should go in a hose and nozzle RFQ for an existing vehicle or system?', answer: 'Send the equipment model, a photo of each port marking and the required hose size, length and quantity. Ask the supplier to identify the coupling at each end, the hose working-pressure rating and the flow and working pressure of the quoted nozzle configuration. If an adapter is proposed, list its exact connections and rating separately in the quote.' },
        'zh-CN': { question: '给现有车辆或系统采购水带水枪，询价单需要填什么？', answer: '填写现有设备型号，附两端接口标识照片，并写明水带口径、长度和数量。逐项核对两端接口、水带额定工作压力以及水枪报价配置对应的流量和工作压力。若报价包含转接件，请单列两端连接规格及额定值。' },
      },
      {
        id: 'vehicle-extinguisher-rating-and-mount', products: ['FIR-010', 'FIR-026', 'FIR-011'],
        en: { question: 'How do I compare dry-powder and water-based vehicle extinguishers, and check the mount?', answer: 'Compare the exact model label and fire rating against the requirements for your vehicle and market. FIR-010 is the listed 1 kg ABC dry-powder model and FIR-026 is the water-based listing. Confirm each model’s dimensions, operating and storage limits and approved bracket documentation. FIR-011 is a protective cover, so verify cylinder diameter and overall height for cover fit and verify the bracket separately.' },
        'zh-CN': { question: '车载干粉和水基灭火器怎么比较？固定架和防护套如何核对？', answer: '对照车辆和销售地区的要求，核对准确型号的铭牌及灭火级别。FIR-010 是目录中的 1 公斤 ABC 干粉款，FIR-026 是水基款。分别确认外形尺寸、使用及存放条件和认可的固定架资料。FIR-011 是防护套，按瓶体直径和总高核对适配，固定架另行确认。' },
      },
      {
        id: 'fire-blanket-and-extinguisher-documents', products: ['FIR-025', 'FIR-010', 'FIR-026'],
        en: { question: 'Can a fire blanket replace a specified extinguisher in a facility or fleet kit?', answer: 'List the fire blanket and extinguisher as separate procurement items and follow the equipment requirements for the site or fleet. For FIR-025, confirm blanket dimensions, the pouch or mounting format, and the model’s instructions and test documentation for the intended setting. For extinguishers, request the exact model rating, label and any required inspection or servicing information.' },
        'zh-CN': { question: '在场所或车队清单中，灭火毯能否替代指定的灭火器？', answer: '按场所或车队的装备要求，将灭火毯和灭火器分开列项。采购 FIR-025 时核对毯面尺寸、收纳袋或固定形式，以及该型号在目标场景的说明书和检测资料。灭火器则需核对准确型号的灭火级别、铭牌及所需检查或维护资料。' },
      },
      {
        id: 'fire-suppression-sticker-application', products: ['FIR-027'],
        en: { question: 'What evidence is needed before specifying a fire suppression sticker for an electrical enclosure?', answer: 'For FIR-027, request documentation for the exact enclosure application, including the tested enclosure volume, mounting conditions, activation conditions and limitations. An enclosure-specific test does not establish suitability for a different cabinet or for batteries. Keep any protection required by the project in the specification unless the responsible authority accepts documented evidence for the proposed configuration.' },
        'zh-CN': { question: '电气柜采购灭火贴片前，应核对什么依据？', answer: '就拟采购的 FIR-027 配置索取资料，查明试验使用的柜体容积、安装条件、启动条件及使用限制。针对某一柜体的试验不能直接证明其他柜体或电池场景也适用。项目原有防护要求应在清单中保留，除非负责审批的一方接受该配置的适用证据。' },
      },
    ],
  },
  {
    slug: 'rescue-equipment-buying-faq',
    categories: ['water-rescue', 'tools', 'lighting', 'evacuation'],
    application: 'waterfront-rescue',
    en: { title: 'Water Rescue, Extrication & Emergency Equipment FAQ', description: 'Compare rescue equipment for waterfront facilities and response vehicles, including flotation, remote rescue devices, extrication kits and lights.' },
    'zh-CN': { title: '水域救援、破拆与应急装备采购问答', description: '比较临水场所和救援车辆所需的浮具、遥控救援设备、破拆工具和照明，核对型号、配件和采购资料。' },
    references: [
      { href: 'https://www.uscgboating.org/recreational-boaters/life-jacket-wear-wearing-your-life-jacket.php', en: 'U.S. Coast Guard guidance on life jacket selection and approval', 'zh-CN': '美国海岸警卫队救生衣选型与认可说明' },
    ],
    questions: [
      {
        id: 'waterfront-equipment-list', products: ['RES-002', 'RES-008', 'RES-009'],
        en: { question: 'How should a waterfront buyer list lifebuoys, life jackets and immersion suits?', answer: 'List throwable equipment and wearable equipment as separate lines. For lifebuoy RES-002, record ring dimensions, markings and any required accessories. For inflatable life jacket RES-008, record wearer size, inflation type and rearming kit. For immersion suit RES-009, record the wearer size range and the documentation the vessel or site requires.' },
        'zh-CN': { question: '临水场所采购清单如何区分救生圈、救生衣和浸水保温服？', answer: '把抛投式和穿戴式设备分开列项。RES-002 救生圈注明尺寸、标识及所需附件。RES-008 充气救生衣注明适用尺码、充气方式和复装配件。RES-009 浸水保温服注明穿戴者尺码区间及船舶或场所要求的文件。' },
      },
      {
        id: 'inflatable-life-jacket-rearm-kit', products: ['RES-008'],
        en: { question: 'Which replacement CO₂ cylinder or rearming kit fits the automatic inflatable life jacket?', answer: 'Match the complete rearming kit to the exact RES-008 variant and inflation mechanism. Use the jacket label and manual to verify the kit part number, cylinder specification and any activation element included in that kit. If you are replacing parts on an existing unit, send a photo of its label and inflator to confirm the match.' },
        'zh-CN': { question: '自动充气救生衣需要配哪种 CO₂ 气瓶或复装套件？', answer: '按 RES-008 的具体配置及充气机构匹配完整复装套件。根据救生衣铭牌和说明书，核对套件料号、气瓶规格及随套件提供的触发件。为已有设备配件时，可附上救生衣标签和充气机构照片核对。' },
      },
      {
        id: 'immersion-suit-size-and-documents', products: ['RES-009'],
        en: { question: 'How do I confirm that an immersion suit fits crew members and meets the vessel requirements?', answer: 'Ask for the RES-009 size chart, wearer measurements for each listed size and documentation for the exact suit being quoted. Send the crew’s size requirements and the vessel’s approval requirements together. If a required size falls outside the chart, request written confirmation before adding it to the order.' },
        'zh-CN': { question: '怎样确认浸水保温服适合船员并满足船舶要求？', answer: '索取 RES-009 的尺码表、各尺码对应的穿戴者尺寸范围以及所报型号的文件。询价时同时提供船员尺码需求和船舶认可要求。若需求超出尺码表范围，取得书面确认后再列入订单。' },
      },
      {
        id: 'remote-rescue-battery-and-controls', products: ['RES-006', 'RES-007'],
        en: { question: 'What should I compare between a flying lifebuoy and a remote-controlled rescue boat?', answer: 'Compare the RES-006 flying lifebuoy and RES-007 remote-controlled boat by the documented operating conditions and the support available for each system. Request the battery and charger package, controller configuration, range and runtime test conditions, and spare-battery part numbers. Ask the supplier to state any limits relevant to your waterfront site in writing.' },
        'zh-CN': { question: '飞行救生圈和遥控救援船有哪些可比的采购参数？', answer: '按公开或书面确认的作业条件及配件支持，对比 RES-006 飞行救生圈和 RES-007 遥控救援船。索取电池和充电器配置、控制器配置，遥控距离和续航的试验条件，以及备用电池料号。请供应方书面说明与现场有关的使用限制。' },
      },
      {
        id: 'rescue-air-cushion-package', products: ['RES-003'],
        en: { question: 'What must a rescue air cushion quote identify?', answer: 'For RES-003, request inflated and packed dimensions, the complete inflation package and the inspection or service documentation for the quoted model. Ask for the model-specific operating limits and supporting test documentation before specifying it for a site. Use the packed dimensions to check vehicle or facility storage.' },
        'zh-CN': { question: '应急救援气垫报价应写明什么？', answer: '采购 RES-003 时，索取充气尺寸、收纳尺寸、完整充气附件以及所报型号的检查或维护资料。列入场所装备清单前，核对该型号的使用限制和支持文件，并用收纳尺寸核对车辆或场所的存储空间。' },
      },
      {
        id: 'battery-cutter-spreader', products: ['RES-004'],
        en: { question: 'What should I check before buying a battery cutter-spreader?', answer: 'For the RES-004 cordless combination tool, request its model data sheet, assembled weight with battery, the quoted cutting and spreading test conditions, battery count and charger type. Ask who can service the tool and supply replacement batteries in your market. Use the same requirements when comparing quotes or arranging a demonstration.' },
        'zh-CN': { question: '采购电动液压剪扩器前，应核对哪些信息？', answer: '为 RES-004 索取型号规格书、含电池的整机重量、剪切及扩张参数的测试条件，并核对电池数量和充电器类型。确认目标市场由谁提供维修和替换电池。比价或安排演示时使用同一组要求。' },
      },
      {
        id: 'pry-bar-or-breaching-set', products: ['RES-001', 'RES-010'],
        en: { question: 'Should I compare a double-ended pry bar with a complete rescue breaching kit?', answer: 'Compare the RES-001 pry bar as a single item and RES-010 as an itemized set. For the bar, request its length, weight and end profiles. For the set, request the individual tools, carrying case dimensions and packed weight. Match both against the inventory approved for the vehicle or site.' },
        'zh-CN': { question: '双头撬棒和救援破拆工具套装怎么比？', answer: 'RES-001 按单件双头撬棒比较，RES-010 按套装明细比较。撬棒核对长度、重量和两端结构，套装核对逐件工具、携行包尺寸及装箱重量。再将两者与车辆或场所的批准装备清单逐项对照。' },
      },
      {
        id: 'rescue-flashlight-runtime', products: ['RES-005'],
        en: { question: 'How should I compare rescue flashlight beam and battery runtime?', answer: 'Request the operating mode, beam specification, stated runtime and the test conditions for RES-005. Compare runtime in the mode the team plans to specify. Check the battery type, whether the battery and charger are included, and any written ingress or hazardous-location rating your project requires.' },
        'zh-CN': { question: '救援手电筒的光束和续航怎么比较？', answer: '索取 RES-005 的照明档位、光束规格、对应续航及测试条件，按同一目标档位比较续航。确认电池类型、电池和充电器是否随货，以及项目要求的防护等级或危险场所使用文件。' },
      },
    ],
  },
  {
    slug: 'firefighting-and-industrial-ppe-faq',
    categories: ['head-eye-protection', 'hand-foot-protection', 'protective-clothing', 'respiratory-protection'],
    application: 'industrial-ppe',
    en: { title: 'Firefighting & Industrial PPE Buying FAQ', description: 'Compare JOIN GOAL fire and industrial PPE by fit, coverage, replacement components and verifiable model documentation.' },
    'zh-CN': { title: '消防与工业个人防护装备采购问答', description: '按尺码、覆盖范围、备件兼容性和可核验的型号资料，对比杰杰高消防与工业个人防护装备。' },
    references: [
      { href: 'https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.132', en: 'OSHA general requirements for workplace PPE assessment and fit', 'zh-CN': '美国 OSHA 工作场所 PPE 风险评估与适配要求' },
      { href: 'https://wwwn.cdc.gov/niosh-cel', en: 'NIOSH Certified Equipment List', 'zh-CN': '美国 NIOSH 认证设备清单' },
      { href: 'https://www.nwcg.gov/publications/pms411/nwcg-standards-for-m-2002-fire-shelters-inspection-and-care', en: 'NWCG publication for the U.S. M-2002 fire shelter', 'zh-CN': '美国 NWCG 的 M-2002 避火罩资料' },
    ],
    questions: [
      {
        id: 'firefighting-glove-fit-and-cuff', products: ['PPE-002', 'PPE-003', 'PPE-013'],
        en: { question: 'How do I compare glove fit, dexterity and cuff coverage?', answer: 'Use the model-specific size chart and check cuff overlap with the approved sleeve. Compare PPE-003 extended-cuff firefighting gloves, PPE-013 leather heat-resistant gloves and PPE-002 aluminized gloves against the role and required protection. Ask for test documentation for the exact item and, where practical, size samples for the crew.' },
        'zh-CN': { question: '消防和耐热手套如何比较尺码、灵活性和袖口覆盖？', answer: '按具体型号尺码表选样，并与已批准的上衣袖口试配。根据岗位和防护要求比较 PPE-003 加长袖口消防手套、PPE-013 耐热皮手套和 PPE-002 铝箔隔热手套，索取准确型号报告，有条件时先为队员安排样品试戴。' },
      },
      {
        id: 'hood-helmet-and-goggle-fit', products: ['PPE-001', 'PPE-004', 'PPE-009', 'PPE-017'],
        en: { question: 'How should I check whether a helmet, hood and goggles fit together?', answer: 'Check coverage and clearances with the actual items the team is issued. For PPE-001, request the helmet adjustment range and neck shroud details. For PPE-004, request the hood opening and coverage dimensions. For PPE-009, check strap range and lens specifications. Treat PPE-017 as a separate industrial hood and verify its face shield and required documentation for that role.' },
        'zh-CN': { question: '头盔、头套和护目镜一起穿戴时，怎样核对适配？', answer: '用队伍实际配发的装备试配，检查覆盖与相互干涉。PPE-001 核对头盔调节范围和护颈罩，PPE-004 核对头套开口和覆盖尺寸，PPE-009 核对头带调节范围及镜片资料。PPE-017 属工业防护头罩，应按对应岗位单独核对面屏及文件。' },
      },
      {
        id: 'fire-boot-size-and-sole', products: ['PPE-010'],
        en: { question: 'How do I order fire boots for a crew with different foot sizes?', answer: 'Ask for the PPE-010 size chart and width options. Build the order from foot measurements and confirm fit with the socks and clothing the crew wears. Request the toe cap, outsole and model documentation required by your department. A steel toe alone does not establish approval for the intended assignment.' },
        'zh-CN': { question: '队员脚型不同，消防靴如何批量选尺码？', answer: '索取 PPE-010 的尺码表和宽度选项，按实测脚部尺寸整理订单，并配合实际使用的袜子和作业服试穿。按部门要求索取包头、鞋底及型号文件。钢包头是一项结构特征，岗位适用性还需核对对应文件。' },
      },
      {
        id: 'workwear-layers-and-sizing', products: ['PPE-005', 'PPE-006', 'PPE-007'],
        en: { question: 'How do I specify high-visibility jackets, rainwear and uniforms for a team?', answer: 'Prepare a size and quantity schedule by role. For PPE-005, list the selected liner. For PPE-006, confirm the three pieces included and whether sizes can be quoted separately. For PPE-007, request the jacket and trouser sizes and the fabric documentation. Verify applicable performance requirements separately for each garment.' },
        'zh-CN': { question: '给团队配反光夹克、雨衣和作业服，采购单怎么写？', answer: '按岗位编制尺码及数量表。PPE-005 注明所选内胆，PPE-006 核对三件套组成并确认能否分尺码报价，PPE-007 核对上衣和裤子的尺码及面料资料。逐件核对适用性能要求。' },
      },
      {
        id: 'heat-protection-and-welding-ppe', products: ['PPE-002', 'PPE-013', 'PPE-015', 'PPE-016', 'PPE-017'],
        en: { question: 'How should I specify aluminized heat protection versus leather welding PPE?', answer: 'Start with the workplace hazard assessment and the protection required for that job. PPE-015 is the listed aluminized proximity suit and PPE-016 the leather welding suit. Compare their materials, coverage, size charts and model-specific test documents against the job requirements. Specify the gloves and face protection separately, and verify the fit of the complete ensemble.' },
        'zh-CN': { question: '铝箔隔热装备和皮革焊接防护装备怎么区分采购？', answer: '先依据岗位风险评估明确所需防护。PPE-015 是目录中的铝箔隔热服，PPE-016 是皮革焊接防护服。按岗位要求逐项比较材质、覆盖范围、尺码和准确型号的检测文件。手套和面部防护单列，并核对整套穿戴的适配情况。' },
      },
      {
        id: 'scba-cylinder-and-facepiece', products: ['PPE-011'],
        en: { question: 'Can I use my existing cylinder or facepiece with this SCBA?', answer: 'Confirm components against the PPE-011 system documentation and the applicable approval listing for the exact configuration. Send the model and part number for your cylinder, valve and facepiece. Matching pressure or connector appearance alone does not establish approved interchangeability. For projects that require U.S. NIOSH approval, check the exact listing in the Certified Equipment List.' },
        'zh-CN': { question: '现有气瓶或面罩可以配这款空气呼吸器吗？', answer: '根据 PPE-011 的整机文件和对应配置的认可清单核对。请提供已有气瓶、瓶阀及面罩的型号和料号。仅凭压力相同或接口外观一致，无法确认部件获准互换。项目要求美国 NIOSH 认可时，可按准确型号查询其认证设备清单。' },
      },
      {
        id: 'escape-hood-and-cloak-limits', products: ['PPE-008', 'PPE-012'],
        en: { question: 'What information should buyers verify for a fire escape hood or cloak?', answer: 'For PPE-008, request the exact variant’s intended use, wearer fit, storage conditions and any documented service life. For PPE-012, ask for the size, coverage and intended use in the model instructions. Specify each item within the site’s approved evacuation plan. An escape product does not establish suitability for entering a fire environment.' },
        'zh-CN': { question: '采购逃生头罩或逃生披风应核对哪些使用范围？', answer: '为 PPE-008 索取所选配置的预定用途、适配人群、储存条件和文件载明的有效期限。为 PPE-012 核对尺寸、覆盖面积和型号说明中的预定用途。两者均应按场所批准的疏散方案列项，逃生类产品不能据此认定可用于进入火场。' },
      },
      {
        id: 'wildland-fire-shelter-evidence', products: ['PPE-014'],
        en: { question: 'How do I verify that a wildland fire shelter meets my agency’s procurement specification?', answer: 'Start with the shelter model and documentation explicitly required by your agency. For PPE-014, request the model identification, packed dimensions, instructions and the test or approval documents for that exact item. If the agency requires a particular approved shelter, verify the documentation before treating an alternative listing as equivalent.' },
        'zh-CN': { question: '如何核实森林消防避火罩是否满足单位采购要求？', answer: '先按单位要求确认指定型号和文件。向供应方索取 PPE-014 的型号标识、收纳尺寸、说明书及对应型号的检测或认可文件。采购要求指定某款认可避火罩时，将其他商品视为等同款前应先核实文件。' },
      },
    ],
  },
]

export function equipmentFaqCopy<T>(content: Bilingual<T>, locale: string) {
  return content[locale === 'zh-CN' ? 'zh-CN' : 'en']
}

export function findEquipmentFaq(slug: string | undefined) {
  return equipmentFaqs.find(faq => faq.slug === slug)
}
