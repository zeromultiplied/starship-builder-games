/**
 * 章节与关卡类型（scripts/config/levels.ts）
 *
 * 纯数据 + 类型，禁止 import 'cc'，禁止写逻辑代码。
 *
 * 关卡不再逐关手写。10 章 × 24 关 = 240 关，全部由 core/levelgen.ts
 * 按「章节 + 关卡序号」确定性生成：同一关号永远得到同一批零件、同一条布局，
 * 但不同关号之间零件组合、数量、限时、容差、威胁强度都会变化。
 *
 * 想调节难度曲线，改本文件的 CHAPTERS 和 core/levelgen.ts 顶部的具名常量；
 * 想加内容，往 CHAPTERS 里加一章，或在 parts.ts / ship.ts 里加零件。
 */

import { buildSlots, SYSTEM_ORDER, SYSTEMS, SlotDef } from './ship';

/** 关卡内层级的名字：每章 24 关 = 8 个系统 × 3 层 */
export const LEVEL_TIERS: readonly string[] = ['外层', '内舱', '核心'];

/** 每章关卡数（= 8 系统 × 3 层） */
export const LEVELS_PER_CHAPTER = 24;

/** 关卡定义（生成结果，不是手写表） */
export interface LevelDef {
  id: string;
  index: number;
  chapterId: string;
  chapterIndex: number;
  systemId: string;
  /** 供界面展示的短标题，例如「推进引擎 · 核心」 */
  title: string;
  /** 本关一次性投放的全部零件（已去重、已按难度选型） */
  partIds: string[];
  /** 本关槽位：由零件尺寸与容差推导 */
  slots: SlotDef[];
  timeLimit: number;
  /** 剩余秒数 >= star3 得三星 */
  star3: number;
  /** 剩余秒数 >= star2 得两星 */
  star2: number;
  reviveLimit: number;
  showMask: boolean;
  maskOpacity: number;
  wrongPlacement: 'stay' | 'bounce';
  /** 放错一次扣减的秒数 */
  wrongPenalty: number;
  /** 槽位框相对零件尺寸的容差（越小越难放准） */
  slotTolerance: number;
  /** 托盘散乱程度 0~1：越大越容易挤成两行、带随机偏移 */
  scatter: number;
  /** 外星生物威胁强度 0~1：影响背景压迫感与紧迫阈值 */
  threat: number;
  story: string;
  /** 章节首关：进入时弹完整故事 */
  isChapterStart: boolean;
  /** 章节末关：Boss 关，故事与演出更重 */
  isBoss: boolean;
}

/** 章节定义 */
export interface ChapterDef {
  id: string;
  index: number;
  name: string;
  /** 一句话副标题，主页章节卡使用 */
  tagline: string;
  /** 章节开场故事（该章第 1 关弹出） */
  story: string;
  /** 章节末关故事 */
  bossStory: string;
  /** 该章复用哪一种关卡背景（bg/<id>），也是剧情插画的来源 */
  regionSystemId: string;
  /** 系统轮转起点：0 = 从 hull 开始，1 = 从 engine 开始…… */
  rotation: number;
}

/** 全部章节：10 章，每章 24 关，共 240 关 */
export const CHAPTERS: ChapterDef[] = [
  {
    id: 'chapter_1',
    index: 0,
    name: '坠落荒原',
    tagline: '归雁号断成八段，散落在荆棘丛生的荒原上。',
    story:
      '货运船「归雁号」被引力风暴撕开，坠落在未标注的棘原星。修船匠阿岚从残骸里爬出来，氧气只够撑三天。她必须把散落的船段一段段找回来。',
    bossStory: '荒原尽头，兽群循着反应堆的余温围了上来。修好最后一段船体，营地才能撑过今晚。',
    regionSystemId: 'hull',
    rotation: 0,
  },
  {
    id: 'chapter_2',
    index: 1,
    name: '熔火裂谷',
    tagline: '引擎掉进裂谷，岩层还在不断开裂。',
    story:
      '引擎的残骸掉进了熔火裂谷。热浪烤得人睁不开眼，脚下的岩层还在不断开裂。阿岚把湿布绑在脸上，顺着冷却管一路往下爬。',
    bossStory: '裂谷深处的熔岩兽被震动惊醒。修好引擎，用一次点火把它们逼退。',
    regionSystemId: 'engine',
    rotation: 1,
  },
  {
    id: 'chapter_3',
    index: 2,
    name: '冰封峡谷',
    tagline: '舱段冻在千年冰层里，连扳手都会粘手。',
    story:
      '生活舱冻在峡谷的冰层里，气温低到连扳手都会粘手。阿岚在冰壁上凿出一条窄道，把能拆的舱壁一块块运回营地。',
    bossStory: '冰层下的影子开始移动。把舱壁封死，别让它们钻进营地。',
    regionSystemId: 'cabin',
    rotation: 2,
  },
  {
    id: 'chapter_4',
    index: 3,
    name: '毒雾沼地',
    tagline: '燃料罐陷进沼地，绿雾正在腐蚀船壳。',
    story:
      '燃料罐陷进毒雾沼地，绿色的雾正一点点腐蚀船壳。阿岚用湿泥封住滤芯，在能见度不足五步的雾里摸到了第一根管线。',
    bossStory: '沼地里传来低沉的呼吸声。修好燃料系统，让净化塔转起来。',
    regionSystemId: 'fuel',
    rotation: 3,
  },
  {
    id: 'chapter_5',
    index: 4,
    name: '碎星环带',
    tagline: '装甲板像落叶一样漂在失重里。',
    story:
      '飞船被甩进小行星环带，装甲板像落叶一样漂在失重里。阿岚把自己拴在系绳上，一块一块把装甲拖回船身。',
    bossStory: '环带的阴影里藏着成群的噬光兽。把装甲拼回去，撑到下一次日出。',
    regionSystemId: 'armor',
    rotation: 4,
  },
  {
    id: 'chapter_6',
    index: 5,
    name: '幽紫穹顶',
    tagline: '舰桥卡在穹顶下，夜空发出低频嗡鸣。',
    story:
      '舰桥卡在一座紫色穹顶下，这里的夜空会发出低频的嗡鸣。阿岚发现穹顶会把声音放大，连自己的心跳都像战鼓。',
    bossStory: '穹顶的守护者苏醒了。重启舰桥，用探照灯划开黑暗。',
    regionSystemId: 'bridge',
    rotation: 5,
  },
  {
    id: 'chapter_7',
    index: 6,
    name: '共生花园',
    tagline: '维生舱落进发光森林，植物在夜里呼吸。',
    story:
      '维生舱落进一片发光的森林，植物在夜里缓慢地呼吸。阿岚借它们的根须固定舱体，也第一次在异星吃上了热饭。',
    bossStory: '森林开始合拢。修好维生系统，让花园重新亮起来。',
    regionSystemId: 'life',
    rotation: 6,
  },
  {
    id: 'chapter_8',
    index: 7,
    name: '观星高地',
    tagline: '导航阵列埋在石阵里，星图仪还在低鸣。',
    story:
      '导航阵列被埋在观星高地的石阵里，星图仪还在低声运转。阿岚爬上最高的一块石头，第一次看清了回家的方向。',
    bossStory: '暗潮从高地下方涌上来。把信号发出去，让救援队听见。',
    regionSystemId: 'nav',
    rotation: 7,
  },
  {
    id: 'chapter_9',
    index: 8,
    name: '暗潮巢穴',
    tagline: '信标把兽群引向巢穴，离开就得穿过去。',
    story:
      '信标把兽群引向了巢穴。要离开，就得从它们中间穿过去。阿岚把诱饵照明弹绑在船头，准备走一条最黑的路。',
    bossStory: '巢穴深处，暗潮之母睁开了眼睛。修好护盾，别停下。',
    regionSystemId: 'nest',
    rotation: 0,
  },
  {
    id: 'chapter_10',
    index: 9,
    name: '归途星门',
    tagline: '最后一艘接驳船，停在星门残骸旁。',
    story:
      '最后一艘接驳船停在星门残骸旁。回家的路只剩最后二十四次修复。阿岚把每一次拧紧螺栓的声音，都当成倒计时。',
    bossStory: '星门充能完毕。点火，离开棘原星。',
    regionSystemId: 'gate',
    rotation: 1,
  },
];

/** 总关卡数：10 × 24 = 240 */
export const TOTAL_LEVELS = CHAPTERS.length * LEVELS_PER_CHAPTER;

/** 关卡 id：level_1 … level_240（前 8 关与旧存档兼容） */
export function levelId(index: number): string {
  return `level_${index + 1}`;
}

/** 章节首关的全局序号 */
export function chapterStartIndex(chapterIndex: number): number {
  return chapterIndex * LEVELS_PER_CHAPTER;
}

/** 系统目标文案：普通关卡的短故事 */
export const SYSTEM_STORY: Record<string, string> = {
  hull: '船体还在漏风。把这一段骨架补回去，营地才不会在夜里失温。',
  engine: '引擎只剩一副空壳。重新接上管线，让反应堆再烧起来。',
  cabin: '舱壁裂着口子。把舷窗和舱门封好，给阿岚一个能睡觉的地方。',
  fuel: '燃料管一路滴漏。把这些接口重新封死，别让最后一点燃料白流。',
  armor: '裸露的船壳挡不住风沙。把装甲一块块扣回去。',
  bridge: '舰桥一片漆黑。接上控制台，飞船才会重新听人指挥。',
  life: '维生系统停摆。氧气、水、温度，一样都不能少。',
  nav: '导航失灵，星图空白。找到信号，也找到回家的方向。',
};

/** 野外日志：每隔几关穿插一次，给 240 关提供叙事变化 */
export const FIELD_LOGS: readonly string[] = [
  '阿岚在日志里写：今天又听见了兽群的叫声，比昨天更近。',
  '营地的灯闪了三次。她把手电绑在扳手柄上，继续干。',
  '远处的山脊上亮起两盏橙色的光。那不是星星。',
  '氧气表停在了 63%。她拍了拍表壳，数字跳回了 64%。',
  '她把最后一块压缩饼干分给了守夜的信标。信标不会吃，但她需要有人陪。',
  '无线电里只有雪花。她还是每天说一句：这里是归雁号，有人吗。',
  '兽群在营地外绕圈，像在等什么。她知道它们在等反应堆熄灭。',
  '她给每一段修好的船体都起了名字：老大、老二、还有最倔的老三。',
  '雨水带着铁锈味。她接了一桶，沉淀后还是决定留给冷却管。',
  '今晚的星星排成了一条线，像回家的航线。',
];

/**
 * 旧版本的前 8 关：零件保持原样，让老存档的解锁进度与图鉴无缝接上 240 关的新结构。
 *
 * 限时改成了 60→50 的平滑下降（旧版是 60,55,50,46,43,40,37,34）：
 * 旧版第 8 关只剩 34 秒 6 件，而第 9 关由生成器给到 64 秒 7 件，
 * 每件零件的预算从 5.7 秒跳到 9.1 秒，曲线是倒挂的。
 * 现在第 8 关 50 秒 6 件（8.3 秒/件），第 9 关 64 秒 7 件（9.1 秒/件），落差只有 10%。
 * 阶段 B 会把这 8 关整体改成教学关，届时这段旧版分支直接删除。
 */
interface LegacyLevel {
  systemId: string;
  partIds: string[];
  timeLimit: number;
  story: string;
}

const LEGACY_LEVELS: readonly LegacyLevel[] = [
  {
    systemId: 'hull',
    partIds: ['keel_beam', 'bow_cone', 'stern_block', 'rib_frame', 'hull_plate', 'hull_rivet'],
    timeLimit: 60,
    story: '飞船坠落在这颗陌生星球。龙骨断裂，船体千疮百孔，先把它扶正。',
  },
  {
    systemId: 'engine',
    partIds: ['engine_mount', 'engine_core', 'turbine', 'fuel_pipe', 'nozzle', 'exhaust_ring'],
    timeLimit: 59,
    story: '引擎熄火已久。重新点燃它，我们才有离开这里的可能。',
  },
  {
    systemId: 'cabin',
    partIds: ['cabin_panel', 'window_frame', 'porthole', 'hatch_door', 'airlock_seal', 'ladder'],
    timeLimit: 57,
    story: '舱门变形，舷窗碎裂。给船员一个能呼吸的空间。',
  },
  {
    systemId: 'fuel',
    partIds: ['fuel_tank', 'fuel_valve', 'fuel_pump', 'pressure_gauge', 'coolant_pipe', 'fuel_cap'],
    timeLimit: 56,
    story: '燃料泄漏了一路。封住每一个接口。',
  },
  {
    systemId: 'armor',
    partIds: ['armor_plate', 'shield_emitter', 'bumper', 'heat_shield', 'armor_bolt', 'wing_fin'],
    timeLimit: 54,
    story: '大气层会撕裂裸露的船体。披上装甲。',
  },
  {
    systemId: 'bridge',
    partIds: ['bridge_console', 'pilot_seat', 'monitor', 'control_lever', 'bridge_dome', 'antenna_mast'],
    timeLimit: 53,
    story: '舰桥一片漆黑。重新接上控制台，让飞船听你指挥。',
  },
  {
    systemId: 'life',
    partIds: ['oxygen_tank', 'air_filter', 'water_recycler', 'grow_light', 'med_pod', 'heater'],
    timeLimit: 51,
    story: '维生系统停摆。氧气、水、温暖，一样都不能少。',
  },
  {
    systemId: 'nav',
    partIds: ['radar_dish', 'nav_gyro', 'star_map', 'radio_unit', 'beacon', 'thruster_rcs'],
    timeLimit: 50,
    story: '导航失灵，星图空白。找到回家的方向。',
  },
];

/** 旧关卡数量：levelgen 对前 8 关走兼容分支 */
export const LEGACY_LEVEL_COUNT = LEGACY_LEVELS.length;

/**
 * 旧 8 关的星级阈值占限时的比例。
 * 0.45 / 0.22 是旧版手填阈值反推出来的（第 1 关 60 秒仍是 27 / 13 秒，与旧存档一致），
 * 限时改成平滑曲线后阈值跟着一起动，不再另存一份手填数字。
 * 存档只记录星级，不记录剩余秒数，所以阈值变化不会影响已有存档。
 */
const LEGACY_STAR3_RATIO = 0.45;
const LEGACY_STAR2_RATIO = 0.22;

/** 取旧关卡的生成结果（供 levelgen 使用，不在别处调用） */
export function legacyLevel(index: number): LevelDef {
  const legacy = LEGACY_LEVELS[index];
  const chapter = CHAPTERS[0];
  const system = SYSTEMS[legacy.systemId];
  const systemName = system === undefined ? legacy.systemId : system.name;
  return {
    id: levelId(index),
    index,
    chapterId: chapter.id,
    chapterIndex: chapter.index,
    systemId: legacy.systemId,
    title: `${systemName} · ${LEVEL_TIERS[index % LEVEL_TIERS.length]}`,
    partIds: legacy.partIds.slice(),
    slots: buildSlots(legacy.systemId, legacy.partIds, 1.14),
    timeLimit: legacy.timeLimit,
    star3: Math.round(legacy.timeLimit * LEGACY_STAR3_RATIO),
    star2: Math.round(legacy.timeLimit * LEGACY_STAR2_RATIO),
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    wrongPenalty: 2,
    slotTolerance: 1.14,
    scatter: 0.2,
    threat: 0.12,
    story: legacy.story,
    isChapterStart: index === 0,
    isBoss: false,
  };
}

/** 系统名（界面文案用） */
export function systemNameOf(systemId: string): string {
  const system = SYSTEMS[systemId];
  return system === undefined ? systemId : system.name;
}

/** 系统顺序里的第几个（生成器轮转用） */
export function systemIndex(systemId: string): number {
  return SYSTEM_ORDER.indexOf(systemId);
}
