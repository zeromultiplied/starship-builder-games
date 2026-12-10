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

/** 托盘排布结果 */
export interface TrayLayout {
    /** 每个托位的 x 坐标（托盘局部坐标，整体以 0 为中心） */
    xs: number[];
    /** 相邻托位的水平间距 */
    gap: number;
}

/** 二维托位：支持多行散乱摆放 */
export interface TraySlot {
    x: number;
    y: number;
}

/**
 * mulberry32 确定性随机源：同一 seed 永远给出同一串 [0,1) 随机数。
 * 关卡生成、托盘散乱都靠它保证「同一关每次进入完全一致」。
 */
export function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), 1 | t);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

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

/**
 * 托盘排布：count 个托位在 trayWidth 内横向均分。
 * 均分间距要扣掉最宽零件的半宽之和，否则两端的零件会溢出托盘；
 * 上限是 maxGap（最宽零件 + 一个间距），避免零件少时被拉得太散。
 */
export function trayLayout(
    count: number,
    trayWidth: number,
    maxPartSize: number,
    maxGap: number,
): TrayLayout {
    const capacity = Math.max(1, count);
    const gap = capacity > 1 ? Math.min(maxGap, (trayWidth - maxPartSize) / (capacity - 1)) : 0;
    const xs: number[] = [];
    for (let i = 0; i < capacity; i++) {
        xs.push((i - (capacity - 1) / 2) * gap);
    }
    return { xs, gap };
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
 * 托盘二维散乱排布：零件多于 4 个且高度允许时摆成两行，
 * 再按 scatter 加一点位置抖动。scatter = 0 时是整齐单行/双行。
 * 所有托位都会夹在托盘边界内（按最宽零件的半宽/半高留边）。
 */
export function trayLayout2D(
    count: number,
    trayWidth: number,
    trayHeight: number,
    maxPartSize: number,
    scatter: number,
    rand: () => number,
): TraySlot[] {
    const total = Math.max(1, count);
    const twoRows = total > 4 && maxPartSize * 2 + 16 <= trayHeight && scatter > 0.15;
    const rowCount = twoRows ? 2 : 1;
    const split: number[] = [];
    if (rowCount === 2) {
        const top = Math.ceil(total / 2);
        split.push(top, total - top);
    } else {
        split.push(total);
    }

    const yLimit = Math.max(0, trayHeight / 2 - maxPartSize / 2 - 6);
    const rowY: number[] = [];
    if (rowCount === 2) {
        const offset = Math.min(yLimit, maxPartSize * 0.55 + 8);
        rowY.push(offset, -offset);
    } else {
        rowY.push(0);
    }

    const xLimit = Math.max(0, trayWidth / 2 - maxPartSize / 2 - 6);
    const maxGap = maxPartSize + 14;
    const slots: TraySlot[] = [];
    const jitter = Math.max(0, Math.min(1, scatter)) * Math.min(8, maxPartSize * 0.1);
    for (let row = 0; row < rowCount; row++) {
        const rowCountItems = split[row];
        const gap =
            rowCountItems > 1
                ? Math.min(maxGap, (trayWidth - maxPartSize) / (rowCountItems - 1))
                : 0;
        for (let i = 0; i < rowCountItems; i++) {
            const baseX = (i - (rowCountItems - 1) / 2) * gap;
            const x = baseX + (rand() * 2 - 1) * jitter;
            const y = rowY[row] + (rand() * 2 - 1) * jitter;
            slots.push({
                x: Math.max(-xLimit, Math.min(xLimit, x)),
                y: Math.max(-yLimit, Math.min(yLimit, y)),
            });
        }
    }
    return slots;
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
