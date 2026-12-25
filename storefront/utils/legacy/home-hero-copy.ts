export const homeHeroCopy = [
  {
    category: 'forest-firefighting-backpacks',
    image: 'forest',
    wideImage: { src: '/assets/hero/forest-wide.webp', width: 2172, height: 724 },
    en: ['BUILT FOR THE WILD.', 'READY FOR THE FIRE.'],
    'zh-CN': ['为野外而造，', '为灭火而备。'],
    description: {
      en: 'Carry and apply water on foot with backpack sprayers for wildland firefighting.',
      'zh-CN': '适用于森林和野外消防的背负式喷雾器，便于徒步携水和喷水灭火。',
    },
  },
  {
    category: 'fire-safety',
    image: 'fire',
    wideImage: { src: '/assets/hero/fire-wide.webp', width: 2589, height: 863 },
    en: ['FIGHT FIRE WITH', 'CONFIDENCE.'],
    'zh-CN': ['从容应对', '每一场火灾挑战。'],
  },
  {
    category: 'rescue',
    image: 'rescue',
    wideImage: { src: '/assets/hero/rescue-wide.webp', width: 2589, height: 863 },
    en: ['EVERY SECOND MATTERS.', 'EVERY LIFE COUNTS.'],
    'zh-CN': ['分秒必争，', '生命至上。'],
  },
  {
    category: 'security',
    image: 'protection',
    wideImage: { src: '/assets/hero/protection-wide.webp', width: 2589, height: 863 },
    en: ['CONFIDENCE IN', 'EVERY LAYER.'],
    'zh-CN': ['层层防护，', '安心无忧。'],
  },
]

export const heroTitle = (lines: string[], locale: string) => lines.join(locale === 'zh-CN' ? '' : ' ')
