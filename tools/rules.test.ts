/**
 * core/rules.ts 的单测（tools/rules.test.ts）
 *
 * 只覆盖纯逻辑，不碰 Cocos：用 Node 自带的 node:test + node:assert 跑，
 * 一条命令见 tools/test-rules.ps1（编译到系统临时目录再执行，不进游戏包）。
 *
 * 数值口径与 LevelController 顶部的具名常量一致（连击步长 3、奖励 1 秒、扣时 2 秒）；
 * 这里不 import 那个文件，因为它依赖 cc，Node 里跑不起来。
 *
 * 工程里没有 node_modules（也就没有 @types/node），编辑器可能把 node:test / node:assert
 * 标红，不影响运行：tools/test-rules.ps1 编译时会补一份最小声明。
 */

import { deepStrictEqual, equal, notDeepStrictEqual, ok } from 'node:assert';
import { test } from 'node:test';
import {
    applyWrongPenalty,
    comboTimeReward,
    judgePlacement,
    nextCombo,
    shuffle,
    starsFor,
    trayLayout,
} from '../assets/game/scripts/core/rules';
import { generateLevel, LEVELS, mulberry32 } from '../assets/game/scripts/core/levelgen';
import { buildSlots, distributeRows } from '../assets/game/scripts/config/ship';
import { CHAPTERS, LEVELS_PER_CHAPTER, TOTAL_LEVELS } from '../assets/game/scripts/config/levels';

/** 每累计该数量的连击奖励一次时间（与 LevelController 的 COMBO_BONUS_STEP 一致） */
const COMBO_STEP = 3;
/** 每次连击奖励增加的秒数（与 COMBO_BONUS_SECONDS 一致） */
const COMBO_SECONDS = 1;

/** 托盘中相邻零件允许的最大间距来源：最宽零件 + THEME.spacing.md */
function maxGapOf(maxPartSize: number): number {
    return maxPartSize + 20;
}

/** 浮点比较：托盘的间距是除出来的，不能直接用 === 判等 */
function closeTo(actual: number, expected: number, message: string): void {
    ok(Math.abs(actual - expected) < 1e-9, `${message}：期望 ${expected}，实际 ${actual}`);
}

/** 确定性随机源（mulberry32）：同一个种子必须给出同一串数，洗牌才可复现 */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), 1 | t);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ---------------------------------------------------------------- 连击

test('连击：第一次放对从 0 变 1', () => {
    equal(nextCombo(0), 1);
});

test('连击：累计到第 3 次（奖励点）奖励 1 秒', () => {
    equal(nextCombo(2), 3);
    equal(comboTimeReward(3, COMBO_STEP, COMBO_SECONDS), COMBO_SECONDS);
});

test('连击：第 4、5 次不在奖励点，不奖励', () => {
    equal(comboTimeReward(4, COMBO_STEP, COMBO_SECONDS), 0);
    equal(comboTimeReward(5, COMBO_STEP, COMBO_SECONDS), 0);
});

test('连击：第 6 次（第二个奖励点）再奖励 1 秒', () => {
    equal(comboTimeReward(6, COMBO_STEP, COMBO_SECONDS), COMBO_SECONDS);
});

test('连击：放错清零后要重新累计满 3 次才奖励', () => {
    let combo = 0;
    let bonus = 0;
    const place = (): void => {
        combo = nextCombo(combo);
        bonus += comboTimeReward(combo, COMBO_STEP, COMBO_SECONDS);
    };
    place();
    place();
    equal(bonus, 0);
    // 放错：连击归零，已拿到的奖励不收回
    combo = 0;
    place();
    place();
    equal(bonus, 0);
    place();
    equal(combo, COMBO_STEP);
    equal(bonus, COMBO_SECONDS);
});

// ---------------------------------------------------------------- 星级

test('星级：剩余秒数正好等于 star3 给 3 星', () => {
    equal(starsFor(27, 27, 13), 3);
});

test('星级：比 star3 差 1 秒只给 2 星', () => {
    equal(starsFor(26, 27, 13), 2);
});

test('星级：剩余秒数正好等于 star2 给 2 星', () => {
    equal(starsFor(13, 27, 13), 2);
});

test('星级：低于 star2 给 1 星', () => {
    equal(starsFor(12, 27, 13), 1);
});

test('星级：高出一大截仍是 3 星（封顶）', () => {
    equal(starsFor(120, 27, 13), 3);
});

// ---------------------------------------------------------------- 放错扣时

test('放错扣时：正常扣 2 秒', () => {
    equal(applyWrongPenalty(10, 2), 8);
});

test('放错扣时：扣成负数被夹到 0', () => {
    equal(applyWrongPenalty(1, 2), 0);
    equal(applyWrongPenalty(0, 2), 0);
});

// ---------------------------------------------------------------- 托盘排布

test('托盘：只有 1 个零件时居中且没有间距', () => {
    const layout = trayLayout(1, 600, 104, maxGapOf(104));
    equal(layout.gap, 0);
    deepStrictEqual(layout.xs, [0]);
});

test('托盘：6 个零件按托盘宽度均分，整体居中', () => {
    const layout = trayLayout(6, 600, 104, maxGapOf(104));
    equal(layout.xs.length, 6);
    // (600 - 104) / 5 = 99.2，小于上限 124，所以取均分结果
    closeTo(layout.gap, 99.2, '6 个零件的间距');
    closeTo(layout.xs[0], -248, '最左托位');
    closeTo(layout.xs[5], 248, '最右托位');
    for (let i = 1; i < layout.xs.length; i++) {
        closeTo(layout.xs[i] - layout.xs[i - 1], layout.gap, `第 ${i} 个间隔`);
    }
});

test('托盘：零件少时间距被上限压住', () => {
    // 2 个零件均分会算出 496，但上限是「最宽零件 + 一个间距」= 124
    const layout = trayLayout(2, 600, 104, maxGapOf(104));
    equal(layout.gap, maxGapOf(104));
    deepStrictEqual(layout.xs, [-62, 62]);
});

test('托盘：零件宽度接近托盘宽时贴边不溢出', () => {
    const trayWidth = 600;
    const maxPartSize = 592;
    const layout = trayLayout(6, trayWidth, maxPartSize, maxGapOf(maxPartSize));
    closeTo(layout.gap, 1.6, '几乎没有余量时的间距');
    closeTo(layout.xs[0], -4, '最左托位');
    closeTo(layout.xs[5], 4, '最右托位');
    ok(
        Math.abs(layout.xs[0]) + maxPartSize / 2 <= trayWidth / 2 + 1e-9,
        '最左托位的零件越过了托盘边界',
    );
});

// ---------------------------------------------------------------- 洗牌

test('洗牌：同一个种子结果可复现', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    deepStrictEqual(shuffle(list, seeded(2026)), shuffle(list, seeded(2026)));
});

test('洗牌：元素不丢失不重复', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f'];
    const result = shuffle(list, seeded(7));
    equal(result.length, list.length);
    deepStrictEqual(result.slice().sort(), list.slice().sort());
});

test('洗牌：不同种子给出不同顺序', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    notDeepStrictEqual(shuffle(list, seeded(1)), shuffle(list, seeded(2)));
});

test('洗牌：不改动入参数组', () => {
    const list = ['a', 'b', 'c', 'd', 'e'];
    const snapshot = list.slice();
    shuffle(list, seeded(99));
    deepStrictEqual(list, snapshot);
});

// ---------------------------------------------------------------- 放置裁决

test('放置裁决：零件与槽位对得上就锁定', () => {
    equal(judgePlacement('keel_beam', 'keel_beam', false), 'lock');
});

test('放置裁决：零件与槽位对不上算放错', () => {
    equal(judgePlacement('keel_beam', 'bow_cone', false), 'wrong');
});

test('放置裁决：槽位被别的零件占着时，对得上也算放错', () => {
    equal(judgePlacement('keel_beam', 'keel_beam', true), 'wrong');
});

test('放置裁决：没落在槽位上不判对错', () => {
    equal(judgePlacement('keel_beam', null, false), 'none');
});

// ---------------------------------------------------------------- 行列均分

test('分行：10 个槽位按 4 列排成 4/3/3', () => {
    deepStrictEqual(distributeRows(10, 4), [4, 3, 3]);
});

test('分行：9 / 8 / 7 个槽位分别排成 3/3/3、4/4、4/3', () => {
    deepStrictEqual(distributeRows(9, 3), [3, 3, 3]);
    deepStrictEqual(distributeRows(8, 4), [4, 4]);
    deepStrictEqual(distributeRows(7, 4), [4, 3]);
});

test('分行：每行数量之和等于总数', () => {
    for (let count = 6; count <= 10; count++) {
        const rows = distributeRows(count, count <= 8 ? 4 : count === 9 ? 3 : 4);
        equal(rows.reduce((sum, value) => sum + value, 0), count);
    }
});

// ---------------------------------------------------------------- 关卡生成

test('关卡：总量等于章节数 × 每章关卡数', () => {
    equal(LEVELS.length, TOTAL_LEVELS);
    equal(TOTAL_LEVELS, CHAPTERS.length * LEVELS_PER_CHAPTER);
    equal(LEVELS.length, 240);
});

test('关卡：同一关号生成结果完全一致', () => {
    deepStrictEqual(generateLevel(137), generateLevel(137));
    deepStrictEqual(LEVELS[137], generateLevel(137));
});

test('关卡：不同关号零件组合不同', () => {
    notDeepStrictEqual(LEVELS[137].partIds, LEVELS[138].partIds);
});

test('关卡：每关 6~10 个零件且不重复', () => {
    for (const level of LEVELS) {
        ok(level.partIds.length >= 6 && level.partIds.length <= 10);
        equal(new Set(level.partIds).size, level.partIds.length);
    }
});

test('关卡：前 8 关沿用旧版限时，老存档不跳变', () => {
    const legacyTimes = [60, 55, 50, 46, 43, 40, 37, 34];
    for (let i = 0; i < legacyTimes.length; i++) {
        equal(LEVELS[i].timeLimit, legacyTimes[i]);
        equal(LEVELS[i].partIds.length, 6);
    }
});

test('关卡：槽位数量与零件数量一致，且坐标不重叠', () => {
    for (const level of LEVELS) {
        equal(level.slots.length, level.partIds.length);
        const keys = new Set(level.slots.map((slot) => `${slot.x},${slot.y}`));
        equal(keys.size, level.slots.length);
    }
});

test('关卡：章节首关使用章节故事（第 1 章首关保留旧版教学故事）', () => {
    // 第 1 章第 1 关是旧版兼容关，故事保持原样；其余章节首关用章节故事
    ok(LEVELS[0].isChapterStart);
    for (let chapter = 1; chapter < CHAPTERS.length; chapter++) {
        const first = LEVELS[chapter * LEVELS_PER_CHAPTER];
        ok(first.isChapterStart);
        equal(first.story, CHAPTERS[chapter].story);
    }
});

test('关卡：每章最后一关是 Boss 关', () => {
    for (let chapter = 0; chapter < CHAPTERS.length; chapter++) {
        const last = LEVELS[chapter * LEVELS_PER_CHAPTER + LEVELS_PER_CHAPTER - 1];
        ok(last.isBoss);
        equal(last.story, CHAPTERS[chapter].bossStory);
    }
});

test('关卡：难度随章节收紧（容差下降、扣时上升、威胁上升）', () => {
    const firstChapter = LEVELS[LEVELS_PER_CHAPTER];
    const lastChapter = LEVELS[LEVELS.length - 1];
    ok(firstChapter.slotTolerance >= lastChapter.slotTolerance);
    ok(firstChapter.wrongPenalty <= lastChapter.wrongPenalty);
    ok(firstChapter.threat <= lastChapter.threat);
});

test('关卡：生成器使用确定性随机源', () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    for (let i = 0; i < 5; i++) {
        equal(a(), b());
    }
});

test('槽位：框大小由零件尺寸与容差推导，10 件按 4/3/3 分布', () => {
    const parts = ['keel_beam', 'bow_cone', 'stern_block', 'rib_frame', 'hull_plate', 'hull_rivet',
        'hull_brace', 'hull_strut', 'cargo_clamp', 'nose_light'];
    const slots = buildSlots('hull', parts, 1.1);
    equal(slots.length, 10);
    // 上排 4 个 / 中排 3 个 / 下排 3 个
    equal(slots.filter((slot) => slot.y === 150).length, 4);
    equal(slots.filter((slot) => slot.y === 0).length, 3);
    equal(slots.filter((slot) => slot.y === -150).length, 3);
    equal(slots[0].hitW, Math.round(104 * 1.1));
});
