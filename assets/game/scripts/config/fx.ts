/**
 * 特效雪碧图配置（config/fx.ts）
 *
 * 图由 pixelfx 生成，再用 tools/bake_fx.py 缩到一半、重排成单行：
 * 单行总宽 < 2048，低端机不会超纹理上限；运行时按 2 倍最近邻放大，保住像素颗粒。
 * 帧数 / 列数写成常量，运行时按矩形切帧，不额外引入 JSON 资源。
 * 数值必须与 assets/game/res/fx/*.png 的实际网格一致。
 */

export const FX = {
    /** 零件正确落位：青色星尘爆点 */
    place: {
        path: 'fx/fx_place/spriteFrame',
        frameW: 56,
        frameH: 54,
        frames: 21,
        columns: 21,
        fps: 15,
        loop: false,
        displayScale: 2,
    },
    /** 零件放错：红色烟团 */
    wrong: {
        path: 'fx/fx_wrong/spriteFrame',
        frameW: 56,
        frameH: 46,
        frames: 25,
        columns: 25,
        fps: 15,
        loop: false,
        displayScale: 2,
    },
    /** 通关：金色爆闪，垫在星级后面 */
    win: {
        path: 'fx/fx_win/spriteFrame',
        frameW: 108,
        frameH: 68,
        frames: 15,
        columns: 15,
        fps: 15,
        loop: false,
        displayScale: 2,
    },
} as const;

export type FxId = keyof typeof FX;
