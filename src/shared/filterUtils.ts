import {
  AggregatedMediaGroup,
  MediaCategory,
  UnifiedMediaItem,
} from './types';

export type CatalogSortBy = 'default' | 'latest' | 'score' | 'year';

export interface CatalogFilterOptions {
  category: MediaCategory;
  genre?: string;
  area?: string;
  year?: string;
  sort?: CatalogSortBy;
  sourceId?: string;
  page?: number;
}

export const CATEGORY_GENRES: Record<MediaCategory, string[]> = {
  all: [
    '全部',
    '动作',
    '喜剧',
    '爱情',
    '科幻',
    '悬疑',
    '剧情',
    '古装',
    '都市',
    '奇幻',
    '犯罪',
    '恐怖',
    '战争',
    '动画',
    '纪录片',
    '反转爽剧',
  ],
  tv: [
    '全部',
    '国产剧',
    '韩剧',
    '美剧',
    '日剧',
    '港剧',
    '台剧',
    '泰剧',
    '古装',
    '都市',
    '悬疑',
    '爱情',
    '喜剧',
    '科幻',
    '动作',
    '犯罪',
    '奇幻',
    '家庭',
  ],
  short: [
    '全部',
    '反转爽剧',
    '甜宠',
    '古装',
    '都市',
    '逆袭',
    '穿越',
    '悬疑',
    '战神',
    '萌宝',
    '喜剧',
    'AI漫剧',
  ],
  anime: [
    '全部',
    '国产动漫',
    '日本动漫',
    '欧美动漫',
    '动漫电影',
    '热血',
    '奇幻',
    '恋爱',
    '搞笑',
    '科幻',
    '悬疑',
    '冒险',
    '日常',
    '治愈',
  ],
  movie: [
    '全部',
    '动作',
    '喜剧',
    '爱情',
    '科幻',
    '悬疑',
    '剧情',
    '恐怖',
    '惊悚',
    '犯罪',
    '战争',
    '奇幻',
    '古装',
    '历史',
    '灾难',
    '动画',
    '纪录片',
  ],
  variety: [
    '全部',
    '大陆综艺',
    '日韩综艺',
    '港台综艺',
    '欧美综艺',
    '真人秀',
    '脱口秀',
    '音乐',
    '搞笑',
  ],
};

export const AREA_OPTIONS: string[] = [
  '全部',
  '中国大陆',
  '中国香港',
  '中国台湾',
  '日本',
  '韩国',
  '美国',
  '英国',
  '泰国',
  '欧美',
  '其他',
];

export const YEAR_OPTIONS: string[] = [
  '全部',
  '2026',
  '2025',
  '2024',
  '2023',
  '2022',
  '2021',
  '2020',
  '2019',
  '2010年代',
  '更早',
];

export const SORT_OPTIONS: Array<{ id: CatalogSortBy; label: string }> = [
  { id: 'default', label: '综合推荐' },
  { id: 'latest', label: '最新更新' },
  { id: 'score', label: '高分优先' },
  { id: 'year', label: '年份最新' },
];

const GENRE_PATTERNS: Record<string, RegExp> = {
  动作: /动作|武侠|功夫|枪战|格斗|热血/,
  喜剧: /喜剧|搞笑|幽默|轻喜|沙雕/,
  爱情: /爱情|恋爱|言情|浪漫|甜宠|青春/,
  甜宠: /甜宠|爱情|恋爱|言情|浪漫|闪婚|宠妻|先婚后爱/,
  恋爱: /恋爱|爱情|言情|纯爱|校园/,
  科幻: /科幻|机甲|末世|赛博|太空|未来/,
  悬疑: /悬疑|推理|罪案|刑侦|探案|烧脑|惊悚|脑洞/,
  剧情: /剧情|传记|人性|现实/,
  古装: /古装|历史|宫廷|武侠|仙侠|穿越|重生|王爷|世子|嫡女|皇后/,
  都市: /都市|现代|职场|生活|情感|商战|总裁|豪门/,
  奇幻: /奇幻|魔幻|玄幻|仙侠|神魔|异世界|修仙|修真|灵异/,
  犯罪: /犯罪|黑帮|警匪|扫黑|罪案|缉毒/,
  恐怖: /恐怖|惊悚|丧尸|鬼怪|灵异/,
  惊悚: /惊悚|恐怖|悬疑|灾难/,
  战争: /战争|军事|抗战|谍战/,
  历史: /历史|古装|年代|传记/,
  灾难: /灾难|末日|求生|惊悚/,
  家庭: /家庭|亲情|伦理家庭|生活|婚姻/,
  动画: /动画|动漫|番剧|二次元/,
  纪录片: /纪录|记录/,
  反转爽剧: /反转|爽剧|爽文|短剧|逆袭|打脸/,
  逆袭: /逆袭|重生|复仇|打脸|崛起|女王|真千金|归来/,
  穿越: /穿越|重生|系统|穿书|古代|年代/,
  战神: /战神|龙王|神医|兵王|高手|无敌|至尊|修仙/,
  萌宝: /萌宝|奶爸|团宠|双宝|天才宝宝|宝贝/,
  AI漫剧: /漫剧|ai短剧|ai漫|动态漫|沙雕动画/i,
  热血: /热血|战斗|少年|冒险|武侠|玄幻|修仙/,
  搞笑: /搞笑|喜剧|日常|沙雕|幽默/,
  冒险: /冒险|奇幻|异世界|热血|探索/,
  日常: /日常|校园|治愈|搞笑|青春/,
  治愈: /治愈|温情|日常|美食|奇幻/,
  国产剧: /国产|大陆|内地/,
  韩剧: /韩剧|韩国/,
  美剧: /欧美|美国|英美/,
  日剧: /日剧|日本/,
  港剧: /香港|港澳|港剧/,
  台剧: /台湾|台剧/,
  泰剧: /泰剧|马泰|泰国/,
  国产动漫: /国产动漫|中国动漫|国创|国产/,
  日本动漫: /日本动漫|日韩动漫|日本/,
  欧美动漫: /欧美动漫|美国|欧美/,
  动漫电影: /动漫电影|动画电影|动画片|剧场版/,
  大陆综艺: /大陆综艺|内地综艺|中国大陆/,
  日韩综艺: /日韩综艺|韩国|日本/,
  港台综艺: /港台综艺|香港|台湾/,
  欧美综艺: /欧美综艺|美国|英国|欧美/,
  真人秀: /真人秀|综艺|竞技|观察|旅行/,
  脱口秀: /脱口秀|喜剧|访谈|相声/,
  音乐: /音乐|歌手|舞台|演唱会|乐队/,
};

const AREA_PATTERNS: Record<string, RegExp> = {
  中国大陆: /中国大陆|大陆|内地|国产|中国(?!香港|台湾)/,
  中国香港: /香港|中国香港|港澳|港台/,
  中国台湾: /台湾|中国台湾|港台/,
  日本: /日本|日韩/,
  韩国: /韩国|南韩|日韩/,
  美国: /美国|北美|欧美/,
  英国: /英国|欧美/,
  泰国: /泰国|马泰/,
  欧美: /欧美|美国|英国|法国|德国|加拿大|澳大利亚|西班牙|意大利|瑞典|俄罗斯/,
};

const MAJOR_AREA_REGEX =
  /中国|大陆|内地|香港|台湾|港澳|港台|日本|韩国|美国|英国|泰国|欧美|法国|德国|加拿大/;

export interface SourceClassEntry {
  type_id: number;
  type_name: string;
}

/**
 * 根据用户所选大类、题材、地区，智能匹配资源站最精准的原生分类 type_id 列表
 */
export function selectMatchingClassIds(
  classes: SourceClassEntry[],
  category: MediaCategory,
  genre?: string,
  area?: string
): number[] {
  if (!classes || classes.length === 0) return [];
  const cleanGenre = genre && genre !== '全部' ? genre.trim() : '';
  const cleanArea = area && area !== '全部' ? area.trim() : '';

  const safeClasses = classes.filter(
    (c) => !/伦理|里番|擦边|福利|三级|成人|资讯|公告|头条|体育|足球|篮球|台球|赛事|预告/.test(c.type_name)
  );

  // 1. Exact/close match for specific sub-genre class name (e.g. '动作' -> '动作片', '韩剧' -> '韩剧'/'韩国剧')
  if (cleanGenre) {
    const exactSub = safeClasses.filter((c) => {
      const n = c.type_name;
      if (n === cleanGenre || n === `${cleanGenre}片` || n.includes(cleanGenre)) {
        return true;
      }
      if (cleanGenre === '国产剧' && /国产剧|大陆剧|内地剧/.test(n)) return true;
      if (cleanGenre === '美剧' && /欧美剧|美国剧/.test(n)) return true;
      if (cleanGenre === '港剧' && /香港剧|港澳剧|港剧/.test(n)) return true;
      if (cleanGenre === '台剧' && /台湾剧|台剧/.test(n)) return true;
      if (cleanGenre === '泰剧' && /泰剧|马泰剧|泰国剧/.test(n)) return true;
      if (cleanGenre === '日剧' && /日剧|日本剧/.test(n)) return true;
      if (cleanGenre === '韩剧' && /韩剧|韩国剧/.test(n)) return true;
      if (cleanGenre === '国产动漫' && /国产动漫|中国动漫/.test(n)) return true;
      if (cleanGenre === '日本动漫' && /日本动漫|日韩动漫/.test(n)) return true;
      if (cleanGenre === '动漫电影' && /动漫电影|动画电影|动画片/.test(n)) return true;
      if (cleanGenre === '纪录片' && /纪录片|记录片/.test(n)) return true;
      if (cleanGenre === '反转爽剧' && /反转爽剧|爽文短剧|短剧/.test(n)) return true;
      if (cleanGenre === 'AI漫剧' && /ai短剧|短剧|国产动漫/i.test(n)) return true;
      return false;
    });
    if (exactSub.length > 0) {
      return exactSub.map((c) => c.type_id);
    }
  }

  // 2. Match category + area to native regional sub-classes (e.g. tv + 韩国 -> 韩剧; anime + 日本 -> 日韩动漫)
  if (cleanArea) {
    const regional = safeClasses.filter((c) => {
      const n = c.type_name;
      if (category === 'tv') {
        if (cleanArea === '中国大陆') return /国产剧|大陆剧|内地剧/.test(n);
        if (cleanArea === '中国香港') return /香港剧|港澳剧|港剧/.test(n);
        if (cleanArea === '中国台湾') return /台湾剧|台剧/.test(n);
        if (cleanArea === '日本') return /日剧|日本剧/.test(n);
        if (cleanArea === '韩国') return /韩剧|韩国剧/.test(n);
        if (cleanArea === '美国' || cleanArea === '英国' || cleanArea === '欧美')
          return /欧美剧|美国剧|海外剧/.test(n);
        if (cleanArea === '泰国') return /泰剧|马泰剧|泰国剧/.test(n);
      } else if (category === 'anime') {
        if (cleanArea === '中国大陆') return /国产动漫|中国动漫/.test(n);
        if (cleanArea === '日本' || cleanArea === '韩国') return /日韩动漫|日本动漫/.test(n);
        if (cleanArea === '美国' || cleanArea === '英国' || cleanArea === '欧美')
          return /欧美动漫/.test(n);
      } else if (category === 'variety') {
        if (cleanArea === '中国大陆') return /大陆综艺/.test(n);
        if (cleanArea === '日本' || cleanArea === '韩国') return /日韩综艺/.test(n);
        if (cleanArea === '中国香港' || cleanArea === '中国台湾') return /港台综艺/.test(n);
        if (cleanArea === '美国' || cleanArea === '英国' || cleanArea === '欧美')
          return /欧美综艺/.test(n);
      }
      return false;
    });
    if (regional.length > 0) {
      return regional.map((c) => c.type_id);
    }
  }

  // 3. Fallback: match broad category parent or sub-classes
  if (category === 'all') return [];

  const matchedByCat = safeClasses.filter((c) => {
    const n = c.type_name;
    if (category === 'short') return /短剧|爽剧|爽文/.test(n);
    if (category === 'anime') return /动漫|动画/.test(n);
    if (category === 'variety') return /综艺/.test(n);
    if (category === 'tv') return /剧/.test(n) && !/短剧|爽剧|喜剧片|剧情片/.test(n);
    if (category === 'movie') return /电影|片/.test(n) && !/短片|动画片/.test(n);
    return false;
  });

  // Prefer leaf sub-classes over empty top-level containers if needed, or top-level container if it has items
  return matchedByCat.map((c) => c.type_id);
}

/**
 * 精准多维度过滤判断（题材 + 地区 + 年份）
 */
export function matchesCatalogFilters(
  item: UnifiedMediaItem,
  filters: Pick<CatalogFilterOptions, 'genre' | 'area' | 'year'>
): boolean {
  const genre = filters.genre && filters.genre !== '全部' ? filters.genre.trim() : '';
  const area = filters.area && filters.area !== '全部' ? filters.area.trim() : '';
  const year = filters.year && filters.year !== '全部' ? filters.year.trim() : '';

  // 1. Year match
  if (year) {
    const rawYear = String(item.year || '').trim();
    const yMatch = rawYear.match(/\d{4}/);
    const yNum = yMatch ? parseInt(yMatch[0], 10) : 0;
    if (year === '2010年代') {
      if (yNum < 2010 || yNum > 2018) return false;
    } else if (year === '更早') {
      if (yNum === 0 || yNum >= 2010) return false;
    } else {
      if (String(yNum) !== year) return false;
    }
  }

  // 2. Area match
  if (area) {
    const areaHaystack = `${item.area || ''} ${item.subCategory || ''}`.trim();
    if (area === '其他') {
      if (!areaHaystack || MAJOR_AREA_REGEX.test(areaHaystack)) return false;
    } else {
      const pat = AREA_PATTERNS[area];
      if (pat) {
        if (!pat.test(areaHaystack)) return false;
      } else if (!areaHaystack.includes(area)) {
        return false;
      }
    }
  }

  // 3. Genre / Theme match
  if (genre) {
    const genreHaystack = [
      item.subCategory || '',
      ...(item.tags || []),
      item.area || '',
      item.title || '',
      (item.description || '').slice(0, 140),
    ].join(' ');
    const pat = GENRE_PATTERNS[genre];
    if (pat) {
      if (!pat.test(genreHaystack)) return false;
    } else if (!genreHaystack.toLowerCase().includes(genre.toLowerCase())) {
      return false;
    }
  }

  return true;
}

export function sortAggregatedGroups(
  groups: AggregatedMediaGroup[],
  sort: CatalogSortBy = 'default'
): AggregatedMediaGroup[] {
  const list = [...groups];
  if (sort === 'latest') {
    return list.sort((a, b) =>
      String(b.updatedAt || b.primary.updatedAt || '').localeCompare(
        String(a.updatedAt || a.primary.updatedAt || '')
      )
    );
  }
  if (sort === 'score') {
    return list.sort((a, b) => {
      const sa = parseFloat(a.score || '0') || 0;
      const sb = parseFloat(b.score || '0') || 0;
      if (sb !== sa) return sb - sa;
      return b.sources.length - a.sources.length;
    });
  }
  if (sort === 'year') {
    return list.sort((a, b) => {
      const ya = parseInt(String(a.year || '0').slice(0, 4), 10) || 0;
      const yb = parseInt(String(b.year || '0').slice(0, 4), 10) || 0;
      if (yb !== ya) return yb - ya;
      return b.sources.length - a.sources.length;
    });
  }
  // default: multi-source priority + recency
  return list.sort((a, b) => {
    if (b.sources.length !== a.sources.length) {
      return b.sources.length - a.sources.length;
    }
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
}
