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
    trayLayout2D,
} from '../assets/game/scripts/core/rules';
import { LEVEL_COUNT, levelAt, LEVEL_PLANS } from '../assets/game/scripts/core/levelgen';
import { CHAPTERS, LEVELS_PER_CHAPTER } from '../assets/game/scripts/config/levels';
import { PARTS, PART_IDS } from '../assets/game/scripts/config/parts';
import { SYSTEMS, SYSTEM_ORDER } from '../assets/game/scripts/config/ship';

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

// ---------------------------------------------------------------- 托盘二维散乱

test('托盘二维：同一 seed 结果可复现', () => {
    const a = trayLayout2D(8, 600, 270, 104, 0.8, seeded(42));
    const b = trayLayout2D(8, 600, 270, 104, 0.8, seeded(42));
    deepStrictEqual(a, b);
});

test('托盘二维：多零件摆成两行且都在托盘边界内', () => {
    const slots = trayLayout2D(8, 600, 270, 104, 0.7, seeded(7));
    equal(slots.length, 8);
    let top = 0;
    let bottom = 0;
    for (const slot of slots) {
        ok(Math.abs(slot.x) + 104 / 2 <= 600 / 2 + 1e-9, `托位 x 越界：${slot.x}`);
        ok(Math.abs(slot.y) + 104 / 2 <= 270 / 2 + 1e-9, `托位 y 越界：${slot.y}`);
        if (slot.y > 0) {
            top += 1;
        } else if (slot.y < 0) {
            bottom += 1;
        }
    }
    ok(top > 0 && bottom > 0, '8 个零件应分成上下两行');
});

test('托盘二维：scatter 为 0 时整齐单行（放得下时）', () => {
    const slots = trayLayout2D(4, 600, 270, 104, 0, seeded(9));
    for (const slot of slots) {
        equal(slot.y, 0);
    }
});

// ---------------------------------------------------------------- 关卡生成

test('关卡生成：总数支持 200+，id 唯一', () => {
    ok(LEVEL_COUNT >= 200, `关卡总数 ${LEVEL_COUNT} 少于 200`);
    equal(LEVEL_COUNT, CHAPTERS.length * LEVELS_PER_CHAPTER);
    const ids = new Set<string>();
    for (const plan of LEVEL_PLANS) {
        ok(!ids.has(plan.def.id), `关卡 id 重复：${plan.def.id}`);
        ids.add(plan.def.id);
    }
    equal(ids.size, LEVEL_COUNT);
});

test('关卡生成：同一关号永远生成同一份计划', () => {
    deepStrictEqual(levelAt(37), levelAt(37));
    deepStrictEqual(levelAt(239), levelAt(239));
});

test('关卡生成：前 8 关保持旧版零件与限时（旧存档兼容）', () => {
    const expected = [
        ['keel_beam', 'bow_cone', 'stern_block', 'rib_frame', 'hull_plate', 'hull_rivet'],
        ['engine_mount', 'engine_core', 'turbine', 'fuel_pipe', 'nozzle', 'exhaust_ring'],
        ['cabin_panel', 'window_frame', 'porthole', 'hatch_door', 'airlock_seal', 'ladder'],
        ['fuel_tank', 'fuel_valve', 'fuel_pump', 'pressure_gauge', 'coolant_pipe', 'fuel_cap'],
        ['armor_plate', 'shield_emitter', 'bumper', 'heat_shield', 'armor_bolt', 'wing_fin'],
        ['bridge_console', 'pilot_seat', 'monitor', 'control_lever', 'bridge_dome', 'antenna_mast'],
        ['oxygen_tank', 'air_filter', 'water_recycler', 'grow_light', 'med_pod', 'heater'],
        ['radar_dish', 'nav_gyro', 'star_map', 'radio_unit', 'beacon', 'thruster_rcs'],
    ];
    const times = [60, 55, 50, 46, 43, 40, 37, 34];
    for (let i = 0; i < 8; i++) {
        const def = levelAt(i).def;
        equal(def.id, `level_${i + 1}`);
        deepStrictEqual(def.partIds, expected[i]);
        equal(def.timeLimit, times[i]);
    }
});

test('关卡生成：每关 6~10 个零件、零件存在且不重复', () => {
    for (const plan of LEVEL_PLANS) {
        const count = plan.def.partIds.length;
        ok(count >= 6 && count <= 10, `${plan.def.id} 零件数 ${count} 越界`);
        const seen = new Set<string>();
        for (const partId of plan.def.partIds) {
            ok(PARTS[partId] !== undefined, `${plan.def.id} 引用了不存在的零件 ${partId}`);
            ok(!seen.has(partId), `${plan.def.id} 零件重复：${partId}`);
            seen.add(partId);
        }
    }
});

test('关卡生成：槽位数量与零件一致，且不超出装配板范围', () => {
    for (const plan of LEVEL_PLANS) {
        equal(plan.slots.length, plan.def.partIds.length);
        const ids = new Set<string>();
        for (const slot of plan.slots) {
            equal(slot.partId, plan.def.partIds[plan.slots.indexOf(slot)]);
            ok(!ids.has(slot.id), `${plan.def.id} 槽位 id 重复：${slot.id}`);
            ids.add(slot.id);
            ok(Math.abs(slot.x) + slot.hitW / 2 <= 282, `${plan.def.id} 槽位 x 越界`);
            ok(Math.abs(slot.y) + slot.hitH / 2 <= 232, `${plan.def.id} 槽位 y 越界`);
        }
    }
});

test('关卡生成：章节首关有完整故事，普通关有目标文案', () => {
    for (const chapter of CHAPTERS) {
        const start = planOfChapter(chapter.index, 0);
        equal(start.def.story, chapter.story);
        ok(start.def.isChapterStart);
    }
    for (const plan of LEVEL_PLANS) {
        ok(plan.def.story.length > 0, `${plan.def.id} 故事为空`);
    }
});

test('关卡生成：后期零件更多、限时更紧、容差更小', () => {
    const early = levelAt(LEVELS_PER_CHAPTER - 1).def;
    const late = levelAt(LEVEL_COUNT - 1).def;
    ok(late.partIds.length >= early.partIds.length, '后期零件数没有增加');
    ok(late.timeLimit <= levelAt(8).def.timeLimit, '后期限时没有收紧');
    ok(late.slotTolerance <= early.slotTolerance, '后期槽位容差没有收紧');
    ok(late.threat >= early.threat, '后期威胁强度没有提高');
});

test('关卡生成：每章覆盖全部 8 个系统', () => {
    for (let chapter = 0; chapter < CHAPTERS.length; chapter++) {
        const systems = new Set<string>();
        for (let i = 0; i < LEVELS_PER_CHAPTER; i++) {
            systems.add(planOfChapter(chapter, i).def.systemId);
        }
        equal(systems.size, Object.keys(SYSTEMS).length, `第 ${chapter + 1} 章没有覆盖全部系统`);
    }
});

test('零件库：80 个零件，8 个系统各 10 件，池与零件表一致', () => {
    equal(PART_IDS.length, 80);
    equal(Object.keys(PARTS).length, 80);
    for (const systemId of SYSTEM_ORDER) {
        const pool = SYSTEMS[systemId].parts;
        equal(pool.length, 10, `${systemId} 零件池不是 10 件`);
        for (const partId of pool) {
            ok(PARTS[partId] !== undefined, `${systemId} 池里有无记录零件 ${partId}`);
            equal(PARTS[partId].systemId, systemId, `${partId} 的 systemId 不一致`);
        }
    }
});

function planOfChapter(chapterIndex: number, localIndex: number) {
    return levelAt(chapterIndex * LEVELS_PER_CHAPTER + localIndex);
}
