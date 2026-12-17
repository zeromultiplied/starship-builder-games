/**
 * 玩法规则（scripts/core/rules.ts）
 *
 * 把「不依赖引擎」的玩法判定做成纯函数：连击推进、星级判定、放错扣时、
 * 托盘排布、洗牌、放置裁决。玩法层（game/LevelController、game/DragController）
 * 只负责把状态搬进搬出，公式全部在这里。
 *
 * 硬约定：禁止 import 'cc'，也禁止 import core/ 下其他模块（如 AssetService）——
 * 本文件必须能在 Node 里直接跑，单测见 tools/rules.test.ts。
 * 数值不在这里写死：连击步长、奖励秒数、扣时秒数由 LevelController 顶部的
 * 具名常量当参数传进来，保证同一个数值只有一个来源。
 */

/** 放置裁决：没落在槽位上就没有对错，其余只有「锁定」与「放错」两种 */
export type PlaceVerdict = 'lock' | 'wrong' | 'none';

/** 一次正确放置后的连击数 */
export function nextCombo(combo: number): number {
    return combo + 1;
}

/** 本次连击应奖励的秒数：连击数是 step 的整数倍才奖励，其余返回 0 */
export function comboTimeReward(combo: number, step: number, seconds: number): number {
    if (combo <= 0 || step <= 0 || combo % step !== 0) {
        return 0;
    }
    return seconds;
}

/**
 * 星级：剩余秒数达到 star3 得 3 星，达到 star2 得 2 星，否则 1 星（完成即 1 星）。
 * remaining 用的是对外显示的那个整秒数，HUD 与结算必须走同一个值。
 */
export function starsFor(remaining: number, star3: number, star2: number): number {
    if (remaining >= star3) {
        return 3;
    }
    if (remaining >= star2) {
        return 2;
    }
    return 1;
}

/** 放错扣时：结果不小于 0（扣光由调用方判失败） */
export function applyWrongPenalty(remaining: number, penalty: number): number {
    return Math.max(0, remaining - penalty);
}

/** Fisher-Yates 洗牌：不改动入参，随机源由调用方传入（单测传确定性序列） */
export function shuffle<T>(list: readonly T[], rand: () => number): T[] {
    const items = list.slice();
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const current = items[i];
        items[i] = items[j];
        items[j] = current;
    }
    return items;
}

/**
 * 放置裁决：slotPartId 为 null 表示没落在任何槽位；
 * 槽位已被别的零件占着时不交换不覆盖，即使零件本身对得上也算放错。
 */
export function judgePlacement(
    partId: string,
    slotPartId: string | null,
    slotOccupied: boolean,
): PlaceVerdict {
    if (slotPartId === null) {
        return 'none';
    }
    if (slotOccupied) {
        return 'wrong';
    }
    return partId === slotPartId ? 'lock' : 'wrong';
}

/** 结算评级：S 最好、B 为通关底线（没有 C 档，失败不进结算评级） */
export type LevelRating = 'S' | 'A' | 'B';

/** S 档要求剩余时间比例下限：只靠星级不够，还要留出余量 */
const RATING_S_TIME_RATIO = 0.25;
/** A 档要求剩余时间比例下限 */
const RATING_A_TIME_RATIO = 0.15;
/** A 档允许的错放次数上限 */
const RATING_A_MAX_WRONG = 2;

/**
 * 结算评级：用「星级 + 错放次数 + 剩余时间比例」三项真实数据算，
 * 不引入新的隐藏得分，也不依赖阶段 B 的整理度。
 *   星级本身由剩余时间判定（starsFor），所以三项一起用不会重复计分：
 *   星级看绝对阈值，时间比例看相对本关的余量。
 */
export function rateResult(
    stars: number,
    wrongCount: number,
    remaining: number,
    timeLimit: number,
): LevelRating {
    const ratio = timeLimit > 0 ? Math.min(1, Math.max(0, remaining / timeLimit)) : 0;
    if (stars >= 3 && wrongCount === 0 && ratio >= RATING_S_TIME_RATIO) {
        return 'S';
    }
    if (stars >= 2 && wrongCount <= RATING_A_MAX_WRONG && ratio >= RATING_A_TIME_RATIO) {
        return 'A';
    }
    return 'B';
}

/** 故事弹窗节流只需要关卡上的这三个字段 */
export interface StoryGateLevel {
    readonly index: number;
    readonly isChapterStart: boolean;
    readonly isBoss: boolean;
}

/** 每隔多少箱补一次故事（章首与抢修关之外） */
export const STORY_EVERY_BOXES = 7;

/**
 * 是否弹剧情：只在「章首 / 抢修关（章节末关）/ 每 7 箱」弹，
 * 普通关不打断节奏。抢修关即章节最后一关（Boss 关），由 levelgen 的 isBoss 标记。
 */
export function shouldShowStory(level: StoryGateLevel, every: number = STORY_EVERY_BOXES): boolean {
    if (level.isChapterStart || level.isBoss) {
        return true;
    }
    if (every <= 0) {
        return false;
    }
    return level.index % every === 0;
}
