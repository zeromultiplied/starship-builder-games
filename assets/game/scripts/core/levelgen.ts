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
 *   - 零件：从该系统的 10 件零件池里按难度抽取 6~10 件，尺寸档位天然错开；
 *   - 数值：限时、星级阈值、放错扣时、槽位容差、托盘散乱、威胁强度随章节递增。
 *
 * 前 8 关走「旧版兼容」分支：零件、限时、星级与旧存档完全一致。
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

/** 本关零件数：随章节与层数从 6 涨到 10 */
function partCountFor(chapterIndex: number, tier: number): number {
  const chapterProgress = chapterIndex / Math.max(1, CHAPTERS.length - 1);
  const tierProgress = tier / Math.max(1, LEVELS_PER_CHAPTER - 1);
  const progress = chapterProgress * 0.55 + tierProgress * 0.45;
  return 6 + Math.min(4, Math.round(4 * progress));
}

/** 从系统零件池抽取本关零件：件数越多，整体尺寸越小（难度越高） */
function pickParts(systemId: string, count: number, rand: () => number): string[] {
  const system = SYSTEMS[systemId];
  if (system === undefined) {
    return [];
  }
  const pool = system.parts.slice().sort((a, b) => {
    const sizeA = PARTS[a] === undefined ? 0 : PARTS[a].size;
    const sizeB = PARTS[b] === undefined ? 0 : PARTS[b].size;
    return sizeB - sizeA;
  });
  const take = clamp(count, 6, Math.min(10, pool.length));
  const offset = Math.max(0, pool.length - take);
  const candidates = pool.slice(offset);
  // Fisher-Yates：直接内联，避免 levelgen 依赖 rules（保持模块单向）
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const current = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = current;
  }
  return candidates;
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
  const rotation = chapter.rotation % SYSTEM_ORDER.length;
  const systemId = SYSTEM_ORDER[(rotation + Math.floor(tier / 3)) % SYSTEM_ORDER.length];
  const system = SYSTEMS[systemId];
  const systemLabel = system === undefined ? systemId : system.name;

  const rand = mulberry32(seedFor(index));
  const count = partCountFor(chapterIndex, tier);
  const partIds = pickParts(systemId, count, rand);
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
