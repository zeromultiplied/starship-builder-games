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
    board: { x: 320, y: 540, width: 560, height: 460 },
    tray: { x: 320, y: 150, width: 600, height: 270 },
    dragLayer: { x: 320, y: 480, width: 640, height: 960 },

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
