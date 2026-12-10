/**
 * 关卡生成器（scripts/core/levelgen.ts）
 *
 * 纯逻辑，禁止 import 'cc'。240 关全部在模块加载时确定性生成：
 *
 *   章节（10 个） × 关卡序号（24）
 *   → 系统 = 章节轮转起点 + 序号 % 8
 *   → 层级 = 序号 / 8（外层 / 内舱 / 核心）
 *   → 零件数、限时、容差、扣时、威胁强度按章节与层级推进
 *   → 零件组合由 mulberry32(seed) 从系统 10 件池里按尺寸分桶抽取
 *
 * 同一关号永远得到同一份 LevelPlan；换关只换输入，不新增一份代码。
 * 前 8 关保持旧版的系统、零件、限时与星级阈值，旧存档的星数继续有效。
 */

import {
    CHAPTERS,
    ChapterDef,
    FIELD_LOGS,
    LEVEL_TIERS,
    LEVELS_PER_CHAPTER,
    LevelDef,
    SYSTEM_STORY,
    TOTAL_LEVELS,
    chapterStartIndex,
    levelId,
} from '../config/levels';
import { PARTS } from '../config/parts';
import { SYSTEMS, SYSTEM_ORDER, SlotDef, slotLayoutFor } from '../config/ship';
import { mulberry32, shuffle } from './rules';

export interface LevelPlan {
    readonly def: LevelDef;
    readonly slots: SlotDef[];
}

/** 单关最少 / 最多零件数（零件池每系统 10 件，必须始终够用） */
export const MIN_PARTS = 6;
export const MAX_PARTS = 10;

/** 前 8 关的旧版零件组合（与旧存档、旧关卡一一对应） */
const TUTORIAL_PARTS: readonly (readonly string[])[] = [
    ['keel_beam', 'bow_cone', 'stern_block', 'rib_frame', 'hull_plate', 'hull_rivet'],
    ['engine_mount', 'engine_core', 'turbine', 'fuel_pipe', 'nozzle', 'exhaust_ring'],
    ['cabin_panel', 'window_frame', 'porthole', 'hatch_door', 'airlock_seal', 'ladder'],
    ['fuel_tank', 'fuel_valve', 'fuel_pump', 'pressure_gauge', 'coolant_pipe', 'fuel_cap'],
    ['armor_plate', 'shield_emitter', 'bumper', 'heat_shield', 'armor_bolt', 'wing_fin'],
    ['bridge_console', 'pilot_seat', 'monitor', 'control_lever', 'bridge_dome', 'antenna_mast'],
    ['oxygen_tank', 'air_filter', 'water_recycler', 'grow_light', 'med_pod', 'heater'],
    ['radar_dish', 'nav_gyro', 'star_map', 'radio_unit', 'beacon', 'thruster_rcs'],
];

const TUTORIAL_TIME: readonly number[] = [60, 55, 50, 46, 43, 40, 37, 34];
const TUTORIAL_STAR3: readonly number[] = [27, 24, 22, 20, 19, 18, 16, 15];
const TUTORIAL_STAR2: readonly number[] = [13, 12, 11, 10, 9, 9, 8, 7];
const TUTORIAL_STORY: readonly string[] = [
    '飞船坠落在这颗陌生星球。龙骨断裂，船体千疮百孔，先把它扶正。',
    '引擎熄火已久。重新点燃它，我们才有离开这里的可能。',
    '舱门变形，舷窗碎裂。给船员一个能呼吸的空间。',
    '燃料泄漏了一路。封住每一个接口。',
    '大气层会撕裂裸露的船体。披上装甲。',
    '舰桥一片漆黑。重新接上控制台，让飞船听你指挥。',
    '维生系统停摆。氧气、水、温暖，一样都不能少。',
    '导航失灵，星图空白。找到回家的方向。',
];

/** 数值曲线常量：改难度先改这里 */
const TIME_BASE = 44;
const TIME_PER_CHAPTER = 1.8;
const TIME_PER_TIER = 3;
const TIME_PER_PART = 1.6;
const TIME_MIN = 30;
const TIME_MAX = 58;
const STAR3_RATIO = 0.42;
const STAR2_RATIO = 0.2;
const TOLERANCE_BASE = 1.14;
const TOLERANCE_PER_CHAPTER = 0.006;
const TOLERANCE_PER_TIER = 0.008;
const TOLERANCE_MIN = 1.06;
const WRONG_BASE = 2;
const THREAT_BASE = 0.3;
const SCATTER_BASE = 0.25;

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

/** 关卡在本章内的序号（0..23） */
function slotInChapter(index: number): number {
    return index % LEVELS_PER_CHAPTER;
}

/** 层级：0 外层 / 1 内舱 / 2 核心 */
function tierOf(index: number): number {
    return Math.floor(slotInChapter(index) / 8);
}

/** 本章的系统轮转表：从 rotation 开始，依次排 8 个系统 */
function systemOf(index: number, chapter: ChapterDef): string {
    const offset = chapter.rotation % SYSTEM_ORDER.length;
    return SYSTEM_ORDER[(offset + slotInChapter(index)) % SYSTEM_ORDER.length];
}

/** 零件数：章节越靠后基础越多，同一章里 外层→核心 逐层 +1 */
function partCountFor(chapterIndex: number, tier: number): number {
    const base = MIN_PARTS + Math.floor(chapterIndex / 2);
    return clamp(base + tier, MIN_PARTS, MAX_PARTS);
}

/** 限时：零件越多给得越多，但章节/层级推进后整体收紧 */
function timeLimitFor(chapterIndex: number, tier: number, count: number): number {
    const raw =
        TIME_BASE - chapterIndex * TIME_PER_CHAPTER - tier * TIME_PER_TIER + count * TIME_PER_PART;
    return clamp(Math.round(raw), TIME_MIN, TIME_MAX);
}

/** 槽位容差：章节越靠后框越贴零件，越难放准 */
function toleranceFor(chapterIndex: number, tier: number): number {
    const raw =
        TOLERANCE_BASE - chapterIndex * TOLERANCE_PER_CHAPTER - tier * TOLERANCE_PER_TIER;
    return Math.max(TOLERANCE_MIN, Math.round(raw * 100) / 100);
}

/** 放错扣时：后期一错更疼 */
function wrongPenaltyFor(chapterIndex: number, tier: number): number {
    return clamp(WRONG_BASE + Math.floor(chapterIndex / 3) + (tier === 2 ? 1 : 0), 2, 5);
}

/** 外星威胁强度：后期生物更近、压迫感更强 */
function threatFor(chapterIndex: number, tier: number): number {
    return clamp(
        Math.round((THREAT_BASE + chapterIndex * 0.06 + tier * 0.08) * 100) / 100,
        0.3,
        1,
    );
}

/** 托盘散乱程度：后期零件更多、位置更乱 */
function scatterFor(chapterIndex: number, tier: number): number {
    return clamp(
        Math.round((SCATTER_BASE + chapterIndex * 0.05 + tier * 0.08) * 100) / 100,
        0.25,
        1,
    );
}

/**
 * 从系统零件池里挑 count 件：先按尺寸排序分成 count 个桶，每桶随机取一件，
 * 再打乱顺序。这样一关里的大/中/小零件都有，玩家不能只靠“越小越靠后”猜。
 */
function pickParts(pool: readonly string[], count: number, rand: () => number): string[] {
    if (count >= pool.length) {
        return shuffle(pool, rand);
    }
    const sorted = pool.slice().sort((a, b) => {
        const sizeA = PARTS[a] === undefined ? 0 : PARTS[a].size;
        const sizeB = PARTS[b] === undefined ? 0 : PARTS[b].size;
        return sizeB - sizeA;
    });
    const picked: string[] = [];
    for (let i = 0; i < count; i++) {
        const start = Math.floor((i * sorted.length) / count);
        const end = Math.floor(((i + 1) * sorted.length) / count);
        const bucket = sorted.slice(start, Math.max(start + 1, end));
        picked.push(bucket[Math.floor(rand() * bucket.length)]);
    }
    return shuffle(picked, rand);
}

/** 按零件数与容差生成槽位坐标（布局来自 config/ship.ts） */
function buildSlots(
    systemId: string,
    partIds: readonly string[],
    tolerance: number,
): SlotDef[] {
    const layout = slotLayoutFor(partIds.length);
    const slots: SlotDef[] = [];
    // 逐行均分：10 件在 4 列 × 3 行里排成 4/3/3，而不是 4/4/2
    const rowCounts: number[] = [];
    let remaining = partIds.length;
    for (let row = 0; row < layout.rowY.length; row++) {
        const rowsLeft = layout.rowY.length - row;
        const take = Math.min(layout.columns, Math.ceil(remaining / Math.max(1, rowsLeft)));
        rowCounts.push(take);
        remaining -= take;
    }

    let cursor = 0;
    for (let row = 0; row < rowCounts.length; row++) {
        const rowCount = rowCounts[row];
        for (let i = 0; i < rowCount; i++) {
            const partId = partIds[cursor];
            const part = PARTS[partId];
            const size = part === undefined ? 80 : part.size;
            slots.push({
                id: `${systemId}_slot_${cursor + 1}`,
                partId,
                x: Math.round((i - (rowCount - 1) / 2) * layout.xStep),
                y: layout.rowY[row],
                hitW: Math.round(size * tolerance),
                hitH: Math.round(size * tolerance),
            });
            cursor += 1;
        }
    }
    return slots;
}

/** 普通关故事：系统目标 + 偶尔穿插野外日志 */
function storyFor(index: number, chapter: ChapterDef, systemId: string, boss: boolean): string {
    if (index === chapterStartIndex(chapter.index)) {
        return chapter.story;
    }
    if (index < 8) {
        return TUTORIAL_STORY[index];
    }
    if (boss) {
        return chapter.bossStory;
    }
    const objective = SYSTEM_STORY[systemId] ?? '把这一段船体修好。';
    if (slotInChapter(index) % 6 === 5) {
        return `${objective}\n${FIELD_LOGS[index % FIELD_LOGS.length]}`;
    }
    return objective;
}

function buildPlan(index: number): LevelPlan {
    const chapterIndex = Math.floor(index / LEVELS_PER_CHAPTER);
    const chapter = CHAPTERS[Math.min(chapterIndex, CHAPTERS.length - 1)];
    const tier = tierOf(index);
    const boss = slotInChapter(index) === LEVELS_PER_CHAPTER - 1;
    const chapterStart = slotInChapter(index) === 0;
    const systemId = index < 8 ? SYSTEM_ORDER[index] : systemOf(index, chapter);
    const system = SYSTEMS[systemId];

    const rand = mulberry32(0x9e3779b9 ^ Math.imul(index + 1, 2654435761));
    let partIds: string[];
    if (index < 8) {
        partIds = TUTORIAL_PARTS[index].slice();
    } else {
        const count = partCountFor(chapterIndex, tier);
        partIds = pickParts(system.parts, count, rand);
    }

    const timeLimit = index < 8 ? TUTORIAL_TIME[index] : timeLimitFor(chapterIndex, tier, partIds.length);
    const star3 = index < 8 ? TUTORIAL_STAR3[index] : Math.max(8, Math.round(timeLimit * STAR3_RATIO));
    const star2 = index < 8 ? TUTORIAL_STAR2[index] : Math.max(4, Math.round(timeLimit * STAR2_RATIO));
    const tolerance = index < 8 ? 1.1 : toleranceFor(chapterIndex, tier);
    const title = `${system.name} · ${LEVEL_TIERS[tier]}`;

    const def: LevelDef = {
        id: levelId(index),
        index,
        chapterId: chapter.id,
        chapterIndex: chapter.index,
        systemId,
        title,
        partIds,
        timeLimit,
        star3,
        star2,
        reviveLimit: 1,
        showMask: false,
        maskOpacity: 0,
        wrongPlacement: 'bounce',
        wrongPenalty: index < 8 ? WRONG_BASE : wrongPenaltyFor(chapterIndex, tier),
        slotTolerance: tolerance,
        scatter: index < 8 ? 0.3 : scatterFor(chapterIndex, tier),
        threat: index < 8 ? THREAT_BASE : threatFor(chapterIndex, tier),
        story: storyFor(index, chapter, systemId, boss),
        isChapterStart: chapterStart,
        isBoss: boss,
    };

    return { def, slots: buildSlots(systemId, partIds, tolerance) };
}

/** 全部关卡（模块加载时一次性生成，240 条） */
export const LEVEL_PLANS: readonly LevelPlan[] = Array.from(
    { length: TOTAL_LEVELS },
    (_unused, index) => buildPlan(index),
);

export const LEVEL_COUNT = LEVEL_PLANS.length;

/** 按全局序号取关卡；越界时夹到有效范围 */
export function levelAt(index: number): LevelPlan {
    const clamped = clamp(Math.round(index), 0, LEVEL_COUNT - 1);
    return LEVEL_PLANS[clamped];
}

/** 按 id 取关卡；id 不合法时返回 null */
export function levelById(id: string): LevelPlan | null {
    const match = /^level_(\d+)$/.exec(id);
    if (match === null) {
        return null;
    }
    const index = Number(match[1]) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= LEVEL_COUNT) {
        return null;
    }
    const plan = LEVEL_PLANS[index];
    return plan.def.id === id ? plan : null;
}

/** 关卡所属章节 */
export function chapterForLevel(index: number): ChapterDef {
    const chapterIndex = clamp(Math.floor(index / LEVELS_PER_CHAPTER), 0, CHAPTERS.length - 1);
    return CHAPTERS[chapterIndex];
}
