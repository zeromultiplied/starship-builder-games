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
    rateResult,
    shouldShowStory,
    shuffle,
    starsFor,
} from '../assets/game/scripts/core/rules';
import {
    chapterStats,
    currentChapterIndex,
    hullRatio,
    overallStats,
    unlockedLevelIndex,
    ProgressSave,
} from '../assets/game/scripts/core/progress';
import {
    LEVELS,
    generateLevel,
    mulberry32,
    pickParts,
    raidBudget,
    starBudget,
} from '../assets/game/scripts/core/levelgen';
import { buildSlots, distributeRows, SYSTEMS } from '../assets/game/scripts/config/ship';
import { CHAPTERS, LEVELS_PER_CHAPTER, TOTAL_LEVELS } from '../assets/game/scripts/config/levels';
import { LEVEL_ART, levelArt } from '../assets/game/scripts/config/art';
import { PARTS, PART_IDS } from '../assets/game/scripts/config/parts';
import { PlatformAdapter } from '../assets/game/scripts/core/PlatformAdapter';

/** 每累计该数量的连击奖励一次时间（与 LevelController 的 COMBO_BONUS_STEP 一致） */
const COMBO_STEP = 3;
/** 每次连击奖励增加的秒数（与 COMBO_BONUS_SECONDS 一致） */
const COMBO_SECONDS = 1;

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

test('关卡：前 8 关限时从 60 平滑降到 50，零件与旧版一致', () => {
    const legacyTimes = [60, 59, 57, 56, 54, 53, 51, 50];
    for (let i = 0; i < legacyTimes.length; i++) {
        equal(LEVELS[i].timeLimit, legacyTimes[i]);
        equal(LEVELS[i].partIds.length, 6);
    }
    // 旧版第 8 关 34 秒 6 件、第 9 关 64 秒 7 件，每件预算从 5.7 秒跳到 9.1 秒
    ok(LEVELS[7].timeLimit > 34);
});

test('关卡：前 8 关限时严格递减，不会在第 8 关掉到 34 秒', () => {
    for (let i = 1; i < 8; i++) {
        ok(LEVELS[i].timeLimit < LEVELS[i - 1].timeLimit);
    }
});

test('关卡：第 9 关每件零件预算不比第 8 关多出 15%', () => {
    const before = LEVELS[7].timeLimit / LEVELS[7].partIds.length;
    const after = LEVELS[8].timeLimit / LEVELS[8].partIds.length;
    ok(after <= before * 1.15);
    ok(after / before < 1.1);
});

test('关卡：前 8 关星级阈值随限时等比缩放（三星 45%、二星 22%）', () => {
    for (let i = 0; i < 8; i++) {
        const level = LEVELS[i];
        equal(level.star3, Math.round(level.timeLimit * 0.45));
        equal(level.star2, Math.round(level.timeLimit * 0.22));
        ok(level.star3 > level.star2);
        ok(level.star3 < level.timeLimit);
    }
    // 第 1 关仍是旧存档里的 27 / 13 秒
    equal(LEVELS[0].star3, 27);
    equal(LEVELS[0].star2, 13);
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

// ---------------------------------------------------------------- 分层抽样

/** 系统零件池按尺寸降序（与 levelgen 内部口径一致）：前 4 大、中 3、小 3 */
function sizeOrdered(systemId: string): string[] {
    return SYSTEMS[systemId].parts
        .map((id, order) => ({ id, order, size: PARTS[id].size }))
        .sort((a, b) => b.size - a.size || a.order - b.order)
        .map((item) => item.id);
}

test('抽型：件数 6~10 与请求一致，不重复，只取本系统零件', () => {
    for (const systemId of Object.keys(SYSTEMS)) {
        const pool = SYSTEMS[systemId].parts;
        for (let count = 6; count <= 10; count++) {
            const picked = pickParts(systemId, count, 3, mulberry32(77));
            equal(picked.length, count);
            equal(new Set(picked).size, count);
            for (const id of picked) {
                ok(pool.indexOf(id) >= 0);
            }
        }
    }
});

test('抽型：大 / 中 / 小三档每档至少一件（不再只取最小件）', () => {
    for (const systemId of Object.keys(SYSTEMS)) {
        const ordered = sizeOrdered(systemId);
        const bands = [ordered.slice(0, 4), ordered.slice(4, 7), ordered.slice(7)];
        for (let count = 6; count <= 10; count++) {
            for (let visit = 0; visit < 6; visit++) {
                const picked = pickParts(systemId, count, visit, mulberry32(visit));
                for (const band of bands) {
                    ok(band.some((id) => picked.indexOf(id) >= 0));
                }
            }
        }
    }
});

test('抽型：锚点轮转，30 次出场能把整档零件都抽到', () => {
    for (const systemId of Object.keys(SYSTEMS)) {
        const seen = new Set<string>();
        for (let visit = 0; visit < 30; visit++) {
            for (const id of pickParts(systemId, 6, visit, mulberry32(visit))) {
                seen.add(id);
            }
        }
        equal(seen.size, SYSTEMS[systemId].parts.length);
    }
});

test('抽型：同一入参可复现，不同出场顺序组合不同', () => {
    deepStrictEqual(
        pickParts('engine', 7, 4, mulberry32(2026)),
        pickParts('engine', 7, 4, mulberry32(2026)),
    );
    notDeepStrictEqual(
        pickParts('engine', 7, 4, mulberry32(2026)),
        pickParts('engine', 7, 5, mulberry32(2026)),
    );
});

test('抽型：未知系统返回空数组', () => {
    deepStrictEqual(pickParts('not_a_system', 6, 0, mulberry32(1)), []);
});

test('关卡：80 件零件全部可遇到（含旧实现抽不到的 5 件）', () => {
    for (const id of PART_IDS) {
        ok(LEVELS.some((level) => level.partIds.indexOf(id) >= 0));
    }
    const previouslyMissing = [
        'igniter', 'bunk_frame', 'fuel_filter', 'ablative_tile', 'comm_panel',
    ];
    for (const id of previouslyMissing) {
        const hits = LEVELS.filter((level) => level.partIds.indexOf(id) >= 0).length;
        ok(hits > 0);
    }
});

test('关卡：240 关零件组合明显去重（集合数 ≥ 120，排列数 ≥ 200）', () => {
    const sets = new Set(LEVELS.map((level) => level.partIds.slice().sort().join(',')));
    const orders = new Set(LEVELS.map((level) => level.partIds.join(',')));
    ok(sets.size >= 120);
    ok(orders.size >= 200);
});

// ---------------------------------------------------------------- 预算公式

test('预算：S 预算 = 10 + 6N − (ch/9)(2 + 1.4N)', () => {
    equal(starBudget(6, 0), 46);
    equal(starBudget(10, 0), 70);
    equal(starBudget(6, 9), 36);
    equal(starBudget(8, 4), 52);
    equal(starBudget(10, 9), 54);
});

test('预算：零件越多预算越多，章越后预算越紧', () => {
    for (let chapter = 0; chapter < CHAPTERS.length - 1; chapter++) {
        ok(starBudget(8, chapter + 1) < starBudget(8, chapter));
    }
    ok(starBudget(9, 3) > starBudget(8, 3));
});

test('预算：夜袭抢修 = round(1.25 × S 预算)', () => {
    equal(raidBudget(46), 58);
    equal(raidBudget(52), 65);
    for (const chapter of [0, 4, 9]) {
        const base = starBudget(8, chapter);
        equal(raidBudget(base), Math.round(1.25 * base));
    }
});

// ---------------------------------------------------------------- 关卡美术

test('美术：第 9 / 10 章有独立背景 key，不再掉进太空兜底', () => {
    equal(LEVEL_ART['nest'].bg, 'bg/bg_nest/spriteFrame');
    equal(LEVEL_ART['gate'].bg, 'bg/bg_gate/spriteFrame');
    for (const chapter of CHAPTERS) {
        ok(LEVEL_ART[chapter.regionSystemId] !== undefined);
        equal(levelArt(chapter.regionSystemId), LEVEL_ART[chapter.regionSystemId]);
    }
});

test('美术：每个 key 都有合法色值与背景路径', () => {
    for (const key of Object.keys(LEVEL_ART)) {
        const art = LEVEL_ART[key];
        ok(/^#[0-9A-Fa-f]{6}$/.test(art.accent));
        ok(art.bg.startsWith('bg/bg_') && art.bg.endsWith('/spriteFrame'));
    }
});

// ---------------------------------------------------------------- 前后台生命周期

interface FakeLifecycleApi {
    hideHandlers: Array<() => void>;
    showHandlers: Array<() => void>;
    onHide(handler: () => void): void;
    offHide(handler: () => void): void;
    onShow(handler: () => void): void;
    offShow(handler: () => void): void;
}

function createFakeLifecycleApi(): FakeLifecycleApi {
    const api: FakeLifecycleApi = {
        hideHandlers: [],
        showHandlers: [],
        onHide(handler: () => void): void {
            api.hideHandlers.push(handler);
        },
        offHide(handler: () => void): void {
            const index = api.hideHandlers.indexOf(handler);
            if (index >= 0) {
                api.hideHandlers.splice(index, 1);
            }
        },
        onShow(handler: () => void): void {
            api.showHandlers.push(handler);
        },
        offShow(handler: () => void): void {
            const index = api.showHandlers.indexOf(handler);
            if (index >= 0) {
                api.showHandlers.splice(index, 1);
            }
        },
    };
    return api;
}

function globalHolder(): Record<string, unknown> {
    return globalThis as unknown as Record<string, unknown>;
}

test('生命周期：小游戏环境用 wx.onHide / onShow，取消订阅后不再回调', () => {
    const fake = createFakeLifecycleApi();
    globalHolder()['wx'] = fake;
    try {
        const adapter = new PlatformAdapter();
        ok(adapter.isMiniGame());

        let hides = 0;
        let shows = 0;
        const offHide = adapter.onHide(() => {
            hides += 1;
        });
        const offShow = adapter.onShow(() => {
            shows += 1;
        });
        equal(fake.hideHandlers.length, 1);
        equal(fake.showHandlers.length, 1);

        fake.hideHandlers[0]();
        fake.showHandlers[0]();
        equal(hides, 1);
        equal(shows, 1);

        offHide();
        offShow();
        equal(fake.hideHandlers.length, 0);
        equal(fake.showHandlers.length, 0);
    } finally {
        delete globalHolder()['wx'];
    }
});

test('生命周期：浏览器环境用 visibilitychange 兜底', () => {
    const listeners: Array<() => void> = [];
    const doc = {
        visibilityState: 'visible',
        addEventListener(_type: 'visibilitychange', listener: () => void): void {
            listeners.push(listener);
        },
        removeEventListener(_type: 'visibilitychange', listener: () => void): void {
            const index = listeners.indexOf(listener);
            if (index >= 0) {
                listeners.splice(index, 1);
            }
        },
    };
    globalHolder()['document'] = doc;
    try {
        const adapter = new PlatformAdapter();
        ok(!adapter.isMiniGame());

        let hides = 0;
        let shows = 0;
        adapter.onHide(() => {
            hides += 1;
        });
        adapter.onShow(() => {
            shows += 1;
        });
        equal(listeners.length, 2);

        // 切后台：只有 onHide 的回调被调用
        doc.visibilityState = 'hidden';
        for (const listener of listeners.slice()) {
            listener();
        }
        equal(hides, 1);
        equal(shows, 0);

        // 回前台：只有 onShow 的回调被调用
        doc.visibilityState = 'visible';
        for (const listener of listeners.slice()) {
            listener();
        }
        equal(hides, 1);
        equal(shows, 1);
    } finally {
        delete globalHolder()['document'];
    }
});

test('生命周期：既没有平台 API 也没有 document 时返回空订阅且不抛异常', () => {
    const adapter = new PlatformAdapter();
    const offHide = adapter.onHide(() => {
        throw new Error('不该被调用');
    });
    const offShow = adapter.onShow(() => {
        throw new Error('不该被调用');
    });
    offHide();
    offHide();
    offShow();
    ok(!adapter.isMiniGame());
});

// ---------------------------------------------------------------- 存档统计（core/progress）

function emptySave(): ProgressSave {
    return { stars: {}, unlockedIndex: 0 };
}

test('进度：空存档的所有统计都是 0', () => {
    const save = emptySave();
    deepStrictEqual(chapterStats(save, 0), { cleared: 0, stars: 0, threeStar: 0 });
    deepStrictEqual(overallStats(save), { cleared: 0, stars: 0, threeStar: 0 });
    equal(hullRatio(save), 0);
});

test('进度：章节统计只算本章，星章与三星箱位分开计', () => {
    const save: ProgressSave = {
        stars: {
            [LEVELS[0].id]: 3,
            [LEVELS[1].id]: 2,
            [LEVELS[LEVELS_PER_CHAPTER].id]: 3,
        },
        unlockedIndex: LEVELS_PER_CHAPTER + 1,
    };
    deepStrictEqual(chapterStats(save, 0), { cleared: 2, stars: 5, threeStar: 1 });
    deepStrictEqual(chapterStats(save, 1), { cleared: 1, stars: 3, threeStar: 1 });
});

test('进度：越界章节返回全 0，不抛异常', () => {
    const save = emptySave();
    deepStrictEqual(chapterStats(save, -1), { cleared: 0, stars: 0, threeStar: 0 });
    deepStrictEqual(chapterStats(save, CHAPTERS.length + 3), { cleared: 0, stars: 0, threeStar: 0 });
});

test('进度：全船统计与船体比例同源', () => {
    const save: ProgressSave = {
        stars: { [LEVELS[0].id]: 3, [LEVELS[1].id]: 1, [LEVELS[200].id]: 3 },
        unlockedIndex: 10,
    };
    const overall = overallStats(save);
    equal(overall.cleared, 3);
    equal(overall.stars, 7);
    equal(overall.threeStar, 2);
    equal(hullRatio(save), 3 / TOTAL_LEVELS);
});

test('进度：当前箱与当前章节收敛到合法范围', () => {
    equal(unlockedLevelIndex({ stars: {}, unlockedIndex: -5 }), 0);
    equal(unlockedLevelIndex({ stars: {}, unlockedIndex: TOTAL_LEVELS + 99 }), TOTAL_LEVELS - 1);
    equal(currentChapterIndex({ stars: {}, unlockedIndex: 0 }), 0);
    equal(currentChapterIndex({ stars: {}, unlockedIndex: LEVELS_PER_CHAPTER }), 1);
    equal(
        currentChapterIndex({ stars: {}, unlockedIndex: TOTAL_LEVELS + 99 }),
        CHAPTERS[CHAPTERS.length - 1].index,
    );
});

// ---------------------------------------------------------------- 结算评级

test('评级：三星且零错放 = S', () => {
    equal(rateResult(3, 0), 'S');
});

test('评级：三星但有错放降到 A', () => {
    equal(rateResult(3, 1), 'A');
    equal(rateResult(3, 2), 'A');
});

test('评级：两星错放少是 A，错放多或一星落 B', () => {
    equal(rateResult(2, 1), 'A');
    equal(rateResult(2, 3), 'B');
    equal(rateResult(1, 0), 'B');
});

test('评级：错放超过 2 次的两星也只能是 B', () => {
    equal(rateResult(2, 2), 'A');
    equal(rateResult(2, 99), 'B');
});

// ---------------------------------------------------------------- 剧情节流

test('剧情节流：首次通关时章首、每 7 箱、抢修关弹，普通关不弹', () => {
    ok(shouldShowStory({ index: 0, isChapterStart: true, isBoss: false }, false));
    ok(shouldShowStory({ index: 7, isChapterStart: false, isBoss: false }, false));
    ok(shouldShowStory({ index: 23, isChapterStart: false, isBoss: true }, false));
    ok(!shouldShowStory({ index: 5, isChapterStart: false, isBoss: false }, false));
    ok(!shouldShowStory({ index: 6, isChapterStart: false, isBoss: false }, false));
});

test('剧情节流：已通关的箱子（重玩 / 刷星）一律不弹', () => {
    for (const level of LEVELS) {
        if (!shouldShowStory(level, false)) {
            continue;
        }
        ok(!shouldShowStory(level, true), `第 ${level.index} 箱重玩时不该弹剧情`);
    }
});

test('剧情节流：真实 240 关里章首与抢修关必弹，整体比例低于 30%', () => {
    let shown = 0;
    for (const level of LEVELS) {
        if (shouldShowStory(level, false)) {
            shown += 1;
        }
        if (level.isChapterStart || level.isBoss) {
            ok(shouldShowStory(level, false));
        }
    }
    ok(shown < LEVELS.length * 0.3);
});
