import type { BoardOverviewVO, CpvEntry } from './board'

// NovaDataHub 中文查询扩展词，供未配中文译名的条目检索。
const terms = [
  // 03 农林牧渔 / 09 石化能源
  { zh: '农业', en: ['agricultural', 'agriculture', 'farm'] },
  { zh: '农产品', en: ['agricultural', 'farm'] },
  { zh: '林业', en: ['forestry', 'forest'] },
  { zh: '渔业', en: ['fishery', 'fishing'] },
  { zh: '牧畜', en: ['animal', 'livestock'] },
  { zh: '食品', en: ['food', 'beverage'] },
  { zh: '饮料', en: ['beverage', 'drink'] },
  { zh: '石油', en: ['petroleum', 'petrochemical'] },
  { zh: '天然气', en: ['natural gas'] },
  { zh: '燃料', en: ['fuel'] },
  { zh: '化工', en: ['chemical'] },
  { zh: '化肥', en: ['fertiliser', 'fertilizer'] },
  { zh: '塑料', en: ['plastic', 'rubber'] },
  { zh: '橡胶', en: ['rubber', 'plastic'] },
  // 14 采矿 / 15 服装纺织
  { zh: '采矿', en: ['mining', 'mineral'] },
  { zh: '矿产', en: ['mineral', 'mining'] },
  { zh: '煤炭', en: ['coal mining', 'coal'] },
  { zh: '服装', en: ['clothing', 'garment', 'apparel', 'uniform'] },
  { zh: '纺织', en: ['textile', 'fabric'] },
  { zh: '鞋', en: ['footwear', 'shoe'] },
  // 16/18/19 机械与办公
  { zh: '机械', en: ['machinery', 'mechanical'] },
  { zh: '泵', en: ['pump'] },
  { zh: '压缩机', en: ['compressor'] },
  { zh: '轴承', en: ['bearing'] },
  { zh: '齿轮', en: ['gear'] },
  { zh: '起重', en: ['lifting', 'hoist', 'crane'] },
  { zh: '电梯', en: ['lift', 'elevator'] },
  { zh: '办公设备', en: ['office equipment'] },
  { zh: '打印机', en: ['printer', 'printing'] },
  { zh: '纸张', en: ['paper'] },
  { zh: '办公用', en: ['office'] },
  { zh: '家具', en: ['furniture'] },
  // 22 电气照明 / 24 制冷
  { zh: '照明', en: ['lighting', 'lamp', 'light'] },
  { zh: '灯具', en: ['lamp', 'lighting'] },
  { zh: '电缆', en: ['cable', 'wire'] },
  { zh: '电线', en: ['wire', 'cable'] },
  { zh: '电池', en: ['battery', 'accumulator'] },
  { zh: '制冷', en: ['refrigerat', 'cooling', 'freezing'] },
  { zh: '空调', en: ['air-conditioning', 'air conditioning'] },
  { zh: '暖通', en: ['heating', 'ventilation'] },
  // 30 IT / 32 电子 / 48 软件 / 64 通信
  { zh: '计算机', en: ['computer', 'computing'] },
  { zh: '电脑', en: ['computer'] },
  { zh: '笔记本', en: ['portable computer', 'laptop'] },
  { zh: '服务器', en: ['server'] },
  { zh: '数据', en: ['data'] },
  { zh: '网络设备', en: ['network equipment', 'network'] },
  { zh: '电子', en: ['electronic'] },
  { zh: '半导体', en: ['semiconductor'] },
  { zh: '电路', en: ['circuit'] },
  { zh: '显示器', en: ['monitor', 'display', 'screen'] },
  { zh: '软件', en: ['software'] },
  { zh: '信息系统', en: ['information systems', 'information system'] },
  { zh: '数据库', en: ['database'] },
  { zh: '通信', en: ['telecommunication', 'communication', 'radio'] },
  { zh: '电信', en: ['telecom', 'telephone'] },
  { zh: '无线电', en: ['radio'] },
  { zh: '电视', en: ['television'] },
  { zh: '监控', en: ['surveillance', 'monitoring', 'security'] },
  { zh: '安防', en: ['security', 'surveillance', 'alarm'] },
  { zh: '报警', en: ['alarm', 'security'] },
  // 33 医疗 / 85 医疗卫生服务
  { zh: '医疗', en: ['medical', 'health'] },
  { zh: '医疗设备', en: ['medical equipment'] },
  { zh: '医院', en: ['hospital', 'medical'] },
  { zh: '手术', en: ['surgical', 'surgery'] },
  { zh: '牙科', en: ['dental', 'dentistry'] },
  { zh: '药品', en: ['pharmaceutical', 'medicine', 'drug'] },
  { zh: '药物', en: ['medicine', 'pharmaceutical'] },
  { zh: '疫苗', en: ['vaccine'] },
  { zh: '实验室', en: ['laboratory'] },
  { zh: '检测', en: ['test', 'measuring', 'inspection', 'analysis'] },
  { zh: '测量', en: ['measuring', 'surveying'] },
  { zh: '仪器', en: ['instrument', 'apparatus'] },
  { zh: '眼镜', en: ['spectacles', 'optical', 'glasses'] },
  // 34/60 交通运输
  { zh: '汽车', en: ['motor vehicle', 'vehicle'] },
  { zh: '车辆', en: ['vehicle', 'motor'] },
  { zh: '救护车', en: ['ambulance'] },
  { zh: '消防车', en: ['firefighting vehicle', 'fire'] },
  { zh: '卡车', en: ['truck', 'lorry'] },
  { zh: '公交', en: ['public transport', 'passenger transport'] },
  { zh: '客车', en: ['coach', 'passenger vehicle'] },
  { zh: '船舶', en: ['ship', 'vessel', 'boat', 'maritime'] },
  { zh: '港口', en: ['port', 'harbour', 'harbor'] },
  { zh: '航空', en: ['aircraft', 'aviation'] },
  { zh: '飞机', en: ['aircraft'] },
  { zh: '铁路', en: ['railway', 'rail'] },
  { zh: '交通', en: ['transport'] },
  { zh: '物流', en: ['logistics', 'freight', 'transport'] },
  { zh: '运输', en: ['transport'] },
  { zh: '货运', en: ['freight', 'cargo', 'transport'] },
  { zh: '仓储', en: ['storage', 'warehouse'] },
  { zh: '邮政', en: ['postal', 'mail'] },
  // 35 安全消防 / 42 消防 / 90 环保
  { zh: '消防', en: ['fire', 'firefighting', 'extinguish'] },
  { zh: '灭火', en: ['extinguisher', 'fire'] },
  { zh: '环保', en: ['environment', 'environmental'] },
  { zh: '废物', en: ['waste', 'refuse'] },
  { zh: '垃圾', en: ['waste', 'refuse', 'rubbish'] },
  { zh: '污水处理', en: ['sewage', 'wastewater'] },
  { zh: '水处理', en: ['water treatment', 'sewage'] },
  { zh: '清洁', en: ['cleaning', 'sanitary'] },
  { zh: '除雪', en: ['snow'] },
  // 45 建筑工程 / 43 施工
  { zh: '建筑', en: ['construction', 'building'] },
  { zh: '建筑工程', en: ['construction work', 'construction', 'building'] },
  { zh: '施工', en: ['construction'] },
  { zh: '土木', en: ['civil engineering', 'construction'] },
  { zh: '工程', en: ['construction', 'engineering'] },
  { zh: '房屋', en: ['housing', 'building', 'house'] },
  { zh: '楼宇', en: ['building'] },
  { zh: '装修', en: ['finishing', 'refurbishment', 'decoration'] },
  { zh: '管道', en: ['pipeline', 'pipe', 'plumbing'] },
  { zh: '道路', en: ['road', 'street', 'pavement'] },
  { zh: '公路', en: ['road', 'highway'] },
  { zh: '桥梁', en: ['bridge'] },
  { zh: '隧道', en: ['tunnel'] },
  { zh: '机场', en: ['airport', 'aerodrome'] },
  { zh: '码头', en: ['port', 'harbour', 'harbor', 'dock'] },
  { zh: '给排水', en: ['plumbing', 'sewer', 'water'] },
  { zh: '下水道', en: ['sewer', 'drainage'] },
  { zh: '电站', en: ['power plant', 'power station'] },
  { zh: '电力', en: ['electricity', 'electrical', 'power'] },
  { zh: '发电', en: ['generation', 'power plant', 'solar', 'wind'] },
  { zh: '太阳能', en: ['solar'] },
  { zh: '风电', en: ['wind'] },
  { zh: '核电', en: ['nuclear'] },
  // 44 建筑 Secondary
  { zh: '门窗', en: ['door', 'window'] },
  { zh: '玻璃', en: ['glass'] },
  { zh: '钢结构', en: ['structural', 'steel'] },
  { zh: '混凝土', en: ['concrete', 'cement'] },
  { zh: '水泥', en: ['cement', 'concrete'] },
  // 50 供应服务
  { zh: '供水', en: ['water supply', 'water'] },
  { zh: '燃气', en: ['gas supply'] },
  { zh: '供热', en: ['heating', 'heat'] },
  // 51 个人用品
  { zh: '防护', en: ['protective', 'safety'] },
  { zh: '劳保', en: ['protective', 'safety'] },
  { zh: '手套', en: ['glove'] },
  // 55 餐饮 / 63 支持服务
  { zh: '餐饮', en: ['catering', 'food'] },
  { zh: '食堂', en: ['canteen', 'catering'] },
  { zh: '酒店', en: ['hotel', 'restaurant'] },
  { zh: '旅游', en: ['travel', 'tourism'] },
  { zh: '会展', en: ['exhibition', 'event', 'fair'] },
  { zh: '会议', en: ['conference', 'meeting', 'event'] },
  // 65/66 金融保险
  { zh: '金融', en: ['financial', 'finance', 'banking'] },
  { zh: '保险', en: ['insurance'] },
  { zh: '投资', en: ['investment'] },
  { zh: '基金', en: ['fund'] },
  // 70/71/72 地产与建筑服务
  { zh: '地产', en: ['real estate', 'property'] },
  { zh: '物业', en: ['property'] },
  { zh: '租赁', en: ['rental', 'leasing', 'hire'] },
  { zh: '租赁服务', en: ['rental', 'leasing'] },
  { zh: '架构', en: ['architectural', 'design'] },
  { zh: '设计', en: ['design', 'architectural'] },
  { zh: '规划', en: ['planning', 'supervision'] },
  { zh: '监理', en: ['supervision', 'project monitoring'] },
  { zh: '勘察', en: ['survey', 'exploration'] },
  { zh: '造价', en: ['cost', 'quantity survey'] },
  // 73 工业服务
  { zh: '维修', en: ['repair', 'maintenance'] },
  { zh: '维护', en: ['maintenance', 'repair'] },
  { zh: '保养', en: ['maintenance', 'servicing'] },
  { zh: '安装', en: ['installation', 'install'] },
  { zh: '拆卸', en: ['demolition', 'dismantling'] },
  // 75 行政 / 76 劳务 / 79 法律营销 / 80 教育培训
  { zh: '行政', en: ['administration', 'government'] },
  { zh: '人力资源', en: ['personnel', 'human resource', 'staff'] },
  { zh: '劳务', en: ['labour', 'employment', 'staff'] },
  { zh: '招聘', en: ['recruitment', 'employment'] },
  { zh: '保安', en: ['security', 'guard'] },
  { zh: '法律', en: ['legal'] },
  { zh: '律师', en: ['legal', 'lawyer'] },
  { zh: '咨询', en: ['consultancy', 'consulting', 'advisory'] },
  { zh: '审计', en: ['audit'] },
  { zh: '会计', en: ['accounting', 'accountancy'] },
  { zh: '税务', en: ['taxation'] },
  { zh: '营销', en: ['marketing', 'advertising', 'publicity'] },
  { zh: '广告', en: ['advertising', 'publicity'] },
  { zh: '公关', en: ['public relations', 'publicity'] },
  { zh: '印刷', en: ['printing'] },
  { zh: '研究', en: ['research'] },
  { zh: '科研', en: ['research', 'scientific'] },
  { zh: '教育', en: ['education', 'training', 'school'] },
  { zh: '培训', en: ['training', 'education'] },
  { zh: '学校', en: ['school', 'education'] },
  { zh: '教材', en: ['educational', 'textbook'] },
  // 90/92/98 其他
  { zh: '殡葬', en: ['funeral', 'crematorium'] },
  { zh: '社会服务', en: ['social'] },
  { zh: '体育', en: ['sport', 'recreation', 'leisure'] },
  { zh: '文化', en: ['cultural', 'culture', 'museum', 'library'] },
  { zh: '图书馆', en: ['library', 'book'] },
  { zh: '博物馆', en: ['museum'] },
]

// CPV 2008 division 简称。别名只用于定位大类，不代表按单品精确统计。
export const divisions = [
  ['03', '农林牧渔产品', 'Agriculture, forestry and fishery products', '农业 林业 畜牧 水产'],
  ['09', '能源与燃料', 'Energy and fuels', '电力 天然气 石油'],
  ['14', '矿产品与金属', 'Mining products and metals', '矿石'],
  ['15', '食品饮料与烟草', 'Food, beverages and tobacco'],
  ['16', '农业机械', 'Agricultural machinery', '农机'],
  ['18', '服装鞋类与配件', 'Clothing, footwear and accessories', '防护服 消防服 工作服 手套'],
  ['19', '皮革纺织与箱包', 'Leather, textiles and luggage', '背包 backpack'],
  ['22', '印刷品及相关产品', 'Printed materials', '书籍'],
  ['24', '化工产品', 'Chemical products', '化学品'],
  ['30', '办公与计算机设备', 'Office and computer equipment', '电脑 打印机'],
  ['31', '电气设备与照明', 'Electrical equipment and lighting', '电机 灯具 电池'],
  ['32', '广播通信及电子设备', 'Radio, telecoms and electronics', '通讯'],
  ['33', '医疗设备与精密仪器', 'Medical equipment and pharmaceuticals', '医疗器械 医药 药品'],
  ['34', '交通运输设备', 'Transport equipment', '车辆 汽车 消防车 aircraft'],
  ['35', '安防、消防、警用与国防设备', 'Security, firefighting, police and defence equipment', '消防装备 森林消防 消防器材 灭火器 灭火 救援 fire fighting fire extinguisher'],
  ['37', '乐器、体育用品与玩具', 'Musical instruments, sports goods and toys'],
  ['38', '实验室、光学与精密设备', 'Laboratory, optical and precision equipment', '测量仪器'],
  ['39', '家具、家电与清洁用品', 'Furniture, appliances and cleaning products'],
  ['41', '供水产品', 'Collected and purified water', '饮用水'],
  ['42', '工业机械', 'Industrial machinery', '泵 阀门'],
  ['43', '采矿与建筑机械', 'Mining and construction machinery', '工程机械'],
  ['44', '建筑材料及配套制品', 'Construction materials and supplies', '建材 五金 工具'],
  ['45', '建筑工程', 'Construction works', '施工 土木'],
  ['48', '软件包与信息系统', 'Software packages and information systems'],
  ['50', '维修与保养服务', 'Repair and maintenance services', '维护'],
  ['51', '安装服务', 'Installation services'],
  ['55', '酒店餐饮与零售服务', 'Hospitality, catering and retail'],
  ['60', '运输服务', 'Transport services', '物流'],
  ['63', '运输辅助及旅行服务', 'Transport support and travel services', '仓储 旅游'],
  ['64', '邮政与电信服务', 'Postal and telecom services', '通信'],
  ['65', '公用事业服务', 'Utilities', '供水 供电'],
  ['66', '金融与保险服务', 'Finance and insurance'],
  ['70', '房地产服务', 'Real estate services', '物业'],
  ['71', '建筑设计、工程与检验服务', 'Architecture, engineering and inspection', '测绘 检测'],
  ['72', '信息技术与软件开发服务', 'IT and software development', '计算机 数据'],
  ['73', '研发与咨询服务', 'Research and development', '科研'],
  ['75', '公共行政、国防与社保服务', 'Public administration, defence and social security', '消防服务'],
  ['76', '石油与天然气行业服务', 'Oil and gas industry services'],
  ['77', '农林及园艺服务', 'Agriculture, forestry and horticulture services', '绿化'],
  ['79', '商业、法律、营销及安保服务', 'Business, legal, marketing and security services', '招聘 广告 印刷'],
  ['80', '教育培训服务', 'Education and training'],
  ['85', '医疗健康与社会服务', 'Health and social care'],
  ['90', '污水、垃圾、清洁与环保服务', 'Waste, cleaning and environmental services', '环卫 环境'],
  ['92', '文化体育娱乐服务', 'Culture, recreation and sport'],
  ['98', '其他社区、社会及个人服务', 'Other community, social and personal services'],
].map(([code, zh, en, aliases = '']) => ({ code, zh, en, aliases }))

export function searchDivisions(input: string) {
  const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s:.-]/g, '')
  const q = normalize(input).replace(/^cpv/, '')
  return divisions.filter(d => /^\d{2,9}$/.test(q)
    ? d.code === q.slice(0, 2)
    : normalize([d.code, d.zh, d.en, d.aliases].join(' ')).includes(q))
}

export interface CpvNode extends CpvEntry {
  direct: number
  total: number
  latest: string
  countries: Set<string>
  children: CpvNode[]
  path: string
  text: string
}

const aliases: Record<string, string> = {
  '35111000': '消防装备 森林消防 消防器材',
  '35111300': '灭火器材 fire extinguisher',
  '35111320': '手提式灭火器 portable extinguisher',
  '35111510': '森林消防工具 消防耙 灭火拍',
  '35613000': '无人飞机 drone UAV',
  '18931100': '背包 双肩包 backpack',
}

const clean = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s:.-]/g, '')

export function buildCpvTree(entries: CpvEntry[], stats: BoardOverviewVO['cpvStats'], markets: Record<string, { countryLabel: string }>) {
  const map = new Map<string, CpvNode>()
  for (const entry of entries) {
    const division = !entry.parent && divisions.find(d => d.code === entry.code.slice(0, 2))
    map.set(entry.code, {
      ...entry, children: [], path: '', direct: 0, total: 0, countries: new Set(), latest: '',
      text: clean([entry.zh, entry.en, aliases[entry.code], division ? division.aliases : ''].join(' ')),
    })
  }
  for (const stat of stats ?? []) {
    const node = map.get(stat.code)
    if (!node) continue
    node.direct += stat.n
    node.countries.add(markets[stat.source]?.countryLabel ?? stat.source)
    if (stat.latest > node.latest) node.latest = stat.latest
  }
  const roots: CpvNode[] = []
  for (const node of map.values()) {
    const parent = node.parent && map.get(node.parent)
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  function visit(node: CpvNode, path: string) {
    node.path = path + (node.zh || node.en || node.code)
    node.total = node.direct
    for (const child of node.children) {
      visit(child, node.path + ' › ')
      node.total += child.total
      if (child.latest > node.latest) node.latest = child.latest
      child.countries.forEach(c => node.countries.add(c))
    }
  }
  roots.forEach(root => visit(root, ''))
  return { roots, map, entries }
}

export function findCpv(tree: ReturnType<typeof buildCpvTree>, input: string) {
  const q = clean(input).replace(/^cpv/, '').replace(/^(\d{8})\d$/, '$1')
  if (!q) return tree.roots
  const extra = terms.filter(t => t.zh === q).flatMap(t => t.en.map(clean))
  const score = (item: CpvNode) => Number(item.code === q || item.zh === q || clean(item.en) === q) * 2 + Number(item.text.includes(q))
  return [...tree.map.values()].filter(d => d.code.startsWith(q) || d.text.includes(q) || extra.some(t => d.text.includes(t)))
    .sort((a, b) => score(b) - score(a) || b.total - a.total || a.code.localeCompare(b.code))
}
