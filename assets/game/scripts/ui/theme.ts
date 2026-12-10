import { Color } from 'cc';

function hex(value: string): Color {
    return Color.fromHEX(new Color(), value);
}

/**
 * 布局与视觉常量的唯一集中地。其他文件不得再出现布局魔法数字。
 * 坐标系：设计分辨率 640×960，原点在屏幕左下角，y 轴向上。
 */
export const THEME = {
    design: { width: 640, height: 960 },

    color: {
        bg: hex('#0B1026'),
        panel: hex('#141C3D'),
        panelDeep: hex('#0A1224'),
        panelRaised: hex('#1B2A50'),
        line: hex('#2A4570'),
        primary: hex('#3FD6E0'),
        primaryDeep: hex('#177F92'),
        accent: hex('#FFB84D'),
        accentDeep: hex('#8A5A18'),
        gold: hex('#FFD98A'),
        violet: hex('#8A7BFF'),
        correct: hex('#4BE38A'),
        wrong: hex('#FF5A6E'),
        textPrimary: hex('#EAF2FF'),
        textSecondary: hex('#8FA3C8'),
        textDim: hex('#5E7296'),
        shadow: hex('#050A18'),
    },

    fontSize: {
        hero: 56,
        display: 48,
        title: 36,
        heading: 28,
        body: 22,
        caption: 18,
        tiny: 14,
        micro: 12,
    },

    radius: {
        panel: 20,
        button: 28,
        slot: 14,
        chip: 10,
    },

    spacing: {
        xs: 8,
        sm: 12,
        md: 20,
        lg: 32,
        xl: 48,
    },

    hud: { x: 320, y: 912, width: 640, height: 96 },
    board: { x: 320, y: 520, width: 560, height: 460 },
    tray: { x: 320, y: 130, width: 600, height: 200 },
    dragLayer: { x: 320, y: 480, width: 640, height: 960 },

    /**
     * 关卡选择的飞船进度图：分区自上而下排列，topHalf / bottomHalf 是分区主体上沿 / 下沿的半宽，
     * 逐段变化拼出船形（船首尖顶 → 逐段加宽 → 带侧翼的最宽处 → 收窄的尾部）。
     * tip 是分区顶部的船首尖顶高度，fin 是侧翼向外伸出的宽度，0 表示没有。
     */
    shipMap: {
        sections: [
            { systemId: 'hull', height: 90, topHalf: 70, bottomHalf: 120, tip: 44, fin: 0 },
            { systemId: 'cabin', height: 78, topHalf: 120, bottomHalf: 150, tip: 0, fin: 0 },
            { systemId: 'bridge', height: 78, topHalf: 150, bottomHalf: 176, tip: 0, fin: 0 },
            { systemId: 'nav', height: 78, topHalf: 176, bottomHalf: 192, tip: 0, fin: 0 },
            { systemId: 'armor', height: 88, topHalf: 192, bottomHalf: 200, tip: 0, fin: 40 },
            { systemId: 'life', height: 78, topHalf: 200, bottomHalf: 190, tip: 0, fin: 0 },
            { systemId: 'fuel', height: 78, topHalf: 190, bottomHalf: 160, tip: 0, fin: 0 },
            { systemId: 'engine', height: 86, topHalf: 160, bottomHalf: 128, tip: 0, fin: 0 },
        ],
    },

    // 3.8 的 Node 没有 zIndex，这里是 setSiblingIndex 用的层级顺序约定
    zIndex: {
        bg: 0,
        content: 10,
        hud: 20,
        popup: 100,
        drag: 200,
        toast: 300,
    },
};
