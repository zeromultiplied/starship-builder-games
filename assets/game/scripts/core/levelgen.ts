/**
 * 关卡生成器（scripts/core/levelgen.ts）
 *
 * 纯逻辑，禁止 import 'cc'：可脱离编辑器在 Node 里直接跑（tools/test-rules.ps1 覆盖）。
 *
 * 10 章 × 24 关 = 240 关全部在这里生成。同一关号永远得到同一份计划：
 * 随机源是「关卡序号派生的种子 + mulberry32」，不依赖 Math.random，
 * 因此可以复现、可以单测，也不会因为设备不同而出现两种关卡。
 *
 * 每关的构成：
 *   - 章节：决定背景、故事与难度档位；
 *   - 系统：章节内按 8 个系统轮转，每个系统连续 3 关（外层 / 内舱 / 核心）；
 *   - 零件：从该系统的 10 件零件池里分层抽取 6~10 件（大 / 中 / 小每档至少一件，
 *           轮转起点随该系统出场次数前移），尺寸档位天然错开；
 *   - 数值：限时、星级阈值、放错扣时、槽位容差、托盘散乱、威胁强度随章节递增。
 *
 * 前 8 关走「旧版兼容」分支：零件与旧存档完全一致，限时改成 60→50 平滑下降
 * （旧版 60→34 会在第 9 关突然涨到 64 秒，造成曲线倒挂）；阶段 B 会把这 8 关改成教学关。
 */

import {
  CHAPTERS,
  FIELD_LOGS,
  LEVEL_TIERS,
  LEVELS_PER_CHAPTER,
  LEGACY_LEVEL_COUNT,
  LevelDef,
  SYSTEM_STORY,
  TOTAL_LEVELS,
  legacyLevel,
  levelId,
} from '../config/levels';
import { PARTS } from '../config/parts';
import { SYSTEM_ORDER, SYSTEMS, buildSlots } from '../config/ship';

/** 限时基准（秒） */
const TIME_BASE = 66;
/** 每推进一章减少的秒数 */
const TIME_PER_CHAPTER = 2.2;
/** 章内每推进一层减少的秒数 */
const TIME_PER_TIER = 0.25;
/** 限时下限 */
const TIME_MIN = 34;
/** 三星阈值占限时的比例 */
const STAR3_RATIO = 0.42;
/** 二星阈值占限时的比例 */
const STAR2_RATIO = 0.2;

/** 槽位容差基准（越大越容易放） */
const TOLERANCE_BASE = 1.14;
/** 每推进一章收紧的容差 */
const TOLERANCE_PER_CHAPTER = 0.009;
/** 章内每推进一层收紧的容差 */
const TOLERANCE_PER_TIER = 0.0008;
/** 容差下限：再小就几乎放不进去 */
const TOLERANCE_MIN = 1.06;

/** 放错扣时基准（秒） */
const WRONG_BASE = 2;
/** 每几章增加 1 秒扣时 */
const WRONG_CHAPTER_STEP = 3;

/** 托盘散乱基准与每章增量 */
const SCATTER_BASE = 0.18;
const SCATTER_PER_CHAPTER = 0.085;

/** 威胁强度基准与每章增量 */
const THREAT_BASE = 0.08;
const THREAT_PER_CHAPTER = 0.1;

/** 每隔多少关穿插一次野外日志 */
const FIELD_LOG_EVERY = 7;

/** 单关零件数下限 / 上限 */
const PART_PICK_MIN = 6;
const PART_PICK_MAX = 10;

/** 零件池按尺寸分成几档抽取：大 / 中 / 小 */
const SIZE_BAND_COUNT = 3;

/**
 * 整理挑战 / 夜袭抢修的 S 预算（秒）：T_S = 10 + 6N − (ch / 9) × (2 + 1.4N)
 *   N  = 本关零件数，ch = 章节序号（0 起，0~9）
 * 阶段 A 只提供公式与单测，关卡计时仍走 TIME_BASE 那条曲线；
 * 阶段 B 的整理挑战 / 夜袭抢修改用它算预算，届时删掉 TIME_BASE。
 */
const STAR_BUDGET_BASE = 10;
const STAR_BUDGET_PER_PART = 6;
const STAR_BUDGET_RAMP = 2;
const STAR_BUDGET_RAMP_PER_PART = 1.4;
/** 夜袭抢修预算 = round(1.25 × T_S) */
const RAID_BUDGET_RATIO = 1.25;

/** 确定性随机数：mulberry32 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 关卡序号 → 随机种子（乘一个奇数常量打散相邻关号） */
function seedFor(index: number): number {
  return ((index + 1) * 2654435761) >>> 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 整理挑战 / 夜袭抢修的 S 预算（秒），阶段 B 的计时来源。
 *
 * T_S = 10 + 6N − (ch / 9)(2 + 1.4N)：零件越多预算越多，越往后章节越紧。
 * 例：第 1 章 6 件 = 46 秒，第 10 章 10 件 = 52 秒。
 *
 * @param partCount 本关零件数 N
 * @param chapterIndex 章节序号（0 起，0~9）
 */
export function starBudget(partCount: number, chapterIndex: number): number {
  const span = Math.max(1, CHAPTERS.length - 1);
  const progress = clamp(chapterIndex, 0, span) / span;
  const raw = STAR_BUDGET_BASE +
    STAR_BUDGET_PER_PART * partCount -
    progress * (STAR_BUDGET_RAMP + STAR_BUDGET_RAMP_PER_PART * partCount);
  return Math.max(1, Math.round(raw));
}

/**
 * 夜袭抢修关的限时（秒）：在整段 S 预算上多给 25%，用来抵消夜袭的额外干扰。
 * @param starBudgetSeconds starBudget() 的结果
 */
export function raidBudget(starBudgetSeconds: number): number {
  return Math.round(RAID_BUDGET_RATIO * starBudgetSeconds);
}

/** 本关零件数：随章节与层数从 6 涨到 10 */
function partCountFor(chapterIndex: number, tier: number): number {
  const chapterProgress = chapterIndex / Math.max(1, CHAPTERS.length - 1);
  const tierProgress = tier / Math.max(1, LEVELS_PER_CHAPTER - 1);
  const progress = chapterProgress * 0.55 + tierProgress * 0.45;
  return PART_PICK_MIN + Math.min(PART_PICK_MAX - PART_PICK_MIN, Math.round(4 * progress));
}

/** 按尺寸从大到小排列零件池；尺寸相同时保持零件池顺序，保证结果确定 */
function sizeOrderedPool(systemId: string): string[] {
  const system = SYSTEMS[systemId];
  if (system === undefined) {
    return [];
  }
  return system.parts
    .map((id, order) => ({
      id,
      order,
      size: PARTS[id] === undefined ? 0 : PARTS[id].size,
    }))
    .sort((a, b) => b.size - a.size || a.order - b.order)
    .map((item) => item.id);
}

/** 把有序零件池切成 SIZE_BAND_COUNT 档，除不尽的余数补给大档：10 件 → 4 / 3 / 3 */
function splitBands(ordered: readonly string[]): string[][] {
  const bands: string[][] = [];
  const base = Math.floor(ordered.length / SIZE_BAND_COUNT);
  const remainder = ordered.length % SIZE_BAND_COUNT;
  let cursor = 0;
  for (let band = 0; band < SIZE_BAND_COUNT; band++) {
    const width = base + (band < remainder ? 1 : 0);
    bands.push(ordered.slice(cursor, cursor + width));
    cursor += width;
  }
  return bands;
}

/**
 * 每档抽几件：像发牌一样在档之间轮流派件（6 件 → 2/2/2，10 件 → 4/3/3）。
 * 只有「每档至少 1 件」才能保证大尺寸零件不会因为件数少而永远抽不到；
 * 余数那张牌从 rotate 指定的档开始发，让不同关号的配额分配也不一样。
 */
function bandQuotas(bands: readonly string[][], take: number, rotate: number): number[] {
  const quotas = bands.map(() => 0);
  let remaining = take;
  while (remaining > 0) {
    let dealt = false;
    for (let step = 0; step < bands.length && remaining > 0; step++) {
      const band = (rotate + step) % bands.length;
      if (quotas[band] >= bands[band].length) {
        continue;
      }
      quotas[band] += 1;
      remaining -= 1;
      dealt = true;
    }
    if (!dealt) {
      break;
    }
  }
  return quotas;
}

/**
 * 从系统零件池分层抽样本关零件（纯函数，可单测）。
 *
 * 做法：零件池先按尺寸降序排好，再切成「大 / 中 / 小」三档：
 *   1. 每档先钉一个锚点：锚点按出场次数轮转（锚点 = visit + 档序号），
 *      每出场一次前移一件，连续 3~4 次出场就能把整档轮遍，
 *      任何一件零件都不会被永久挤掉；
 *   2. 剩下的配额从该档里随机补齐（rand 由关号派生），保证不同关号的组合不同。
 *
 * 旧实现直接取「尺寸最小的 N 件」，件数 < 10 时尺寸最大的几件永远进不了关卡，
 * igniter / bunk_frame / fuel_filter / ablative_tile / comm_panel 就是这样丢失的。
 *
 * @param systemId 系统 id（ship.ts 的 SYSTEMS）
 * @param count 本关零件数，夹到 [PART_PICK_MIN, PART_PICK_MAX]
 * @param visit 该系统在本局流程里的第几次出场（0 起，单调递增，决定锚点轮转）
 * @param rand 确定性随机源（mulberry32）：补齐与落位顺序
 */
export function pickParts(
  systemId: string,
  count: number,
  visit: number,
  rand: () => number,
): string[] {
  const ordered = sizeOrderedPool(systemId);
  if (ordered.length === 0) {
    return [];
  }

  const take = clamp(count, PART_PICK_MIN, Math.min(PART_PICK_MAX, ordered.length));
  const bands = splitBands(ordered);
  const quotas = bandQuotas(bands, take, visit % bands.length);
  const picked: string[] = [];

  for (let band = 0; band < bands.length; band++) {
    const members = bands[band];
    const quota = quotas[band];
    if (quota <= 0) {
      continue;
    }
    // 锚点：轮转取件，保证每档内的每一件都会轮到
    const anchorIndex = ((visit + band) % members.length + members.length) % members.length;
    const anchor = members[anchorIndex];
    picked.push(anchor);
    if (quota === 1) {
      continue;
    }
    // 其余配额随机补齐：先打散去掉锚点后的成员，再按顺序取
    const rest = members.filter((id) => id !== anchor);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const current = rest[i];
      rest[i] = rest[j];
      rest[j] = current;
    }
    for (let i = 0; i < quota - 1 && i < rest.length; i++) {
      picked.push(rest[i]);
    }
  }

  // Fisher-Yates 打散落位顺序：同一批零件在不同关号下摆进不同槽位
  // 直接内联，避免 levelgen 依赖 rules（保持模块单向）
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const current = picked[i];
    picked[i] = picked[j];
    picked[j] = current;
  }
  return picked;
}

/** 生成单个关卡（index 从 0 起） */
export function generateLevel(index: number): LevelDef {
  if (index < LEGACY_LEVEL_COUNT) {
    return legacyLevel(index);
  }

  const chapterIndex = Math.min(
    CHAPTERS.length - 1,
    Math.floor(index / LEVELS_PER_CHAPTER),
  );
  const chapter = CHAPTERS[chapterIndex];
  const tier = index - chapterIndex * LEVELS_PER_CHAPTER;
  // 章内每 3 关换一个系统（外层 / 内舱 / 核心）
  const blockIndex = Math.floor(tier / 3);
  const rotation = chapter.rotation % SYSTEM_ORDER.length;
  const systemId = SYSTEM_ORDER[(rotation + blockIndex) % SYSTEM_ORDER.length];
  const system = SYSTEMS[systemId];
  const systemLabel = system === undefined ? systemId : system.name;

  const rand = mulberry32(seedFor(index));
  const count = partCountFor(chapterIndex, tier);
  // 该系统在本局流程里的第几次出场：决定分层抽样的轮转起点
  const visit = chapterIndex * 3 + (tier % 3);
  const partIds = pickParts(systemId, count, visit, rand);
  const tolerance = clamp(
    TOLERANCE_BASE - chapterIndex * TOLERANCE_PER_CHAPTER - tier * TOLERANCE_PER_TIER,
    TOLERANCE_MIN,
    TOLERANCE_BASE,
  );
  const timeLimit = Math.max(
    TIME_MIN,
    Math.round(TIME_BASE - chapterIndex * TIME_PER_CHAPTER - tier * TIME_PER_TIER),
  );

  const isChapterStart = tier === 0;
  const isBoss = tier === LEVELS_PER_CHAPTER - 1;
  let story: string;
  if (isChapterStart) {
    story = chapter.story;
  } else if (isBoss) {
    story = chapter.bossStory;
  } else if (index % FIELD_LOG_EVERY === 3) {
    story = FIELD_LOGS[Math.floor(rand() * FIELD_LOGS.length)];
  } else {
    story = SYSTEM_STORY[systemId] ?? chapter.tagline;
  }

  return {
    id: levelId(index),
    index,
    chapterId: chapter.id,
    chapterIndex,
    systemId,
    title: `${systemLabel} · ${LEVEL_TIERS[tier % LEVEL_TIERS.length]}`,
    partIds,
    slots: buildSlots(systemId, partIds, tolerance),
    timeLimit,
    star3: Math.round(timeLimit * STAR3_RATIO),
    star2: Math.round(timeLimit * STAR2_RATIO),
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    wrongPenalty: WRONG_BASE + Math.floor(chapterIndex / WRONG_CHAPTER_STEP),
    slotTolerance: tolerance,
    scatter: Math.min(1, SCATTER_BASE + chapterIndex * SCATTER_PER_CHAPTER),
    threat: Math.min(1, THREAT_BASE + chapterIndex * THREAT_PER_CHAPTER),
    story,
    isChapterStart,
    isBoss,
  };
}

/** 全部 240 关（模块加载时一次性生成，纯数据、无副作用） */
export const LEVELS: LevelDef[] = Array.from({ length: TOTAL_LEVELS }, (_, index) =>
  generateLevel(index),
);

/** 按序号取关卡，越界返回 undefined */
export function levelAt(index: number): LevelDef | undefined {
  return LEVELS[index];
}

/** 按 id 取关卡，找不到返回 undefined */
export function levelById(id: string): LevelDef | undefined {
  return LEVELS.find((level) => level.id === id);
}
