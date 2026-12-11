/**
 * 系统、零件池与槽位布局（scripts/config/ship.ts）
 *
 * 纯数据 + 类型，禁止 import 'cc'，禁止写逻辑代码。
 *
 * 每个系统提供一个 10 件零件池，关卡生成器（core/levelgen.ts）按难度抽取
 * 6~10 件，再按零件数选择槽位布局。槽位坐标以装配板中心为原点，
 * 布局只描述「行列排布」，具体框大小一律由零件尺寸与关卡容差推导：
 *   框边长 = 零件显示边长 × slotTolerance
 *
 * 这样做的好处：新增关卡不需要新增布局代码，只要改章节配置；
 * 240 关共用 4 种布局，不存在「一关一份布局」。
 */

import { PARTS } from './parts';

/** 槽位定义 */
export interface SlotDef {
  id: string;
  partId: string;
  x: number;
  y: number;
  /** 命中区宽 = 槽位框宽 */
  hitW: number;
  /** 命中区高 = 槽位框高 */
  hitH: number;
}

/** 飞船系统定义 */
export interface SystemDef {
  id: string;
  name: string;
  desc: string;
  /** 本系统可抽取的零件池（顺序即图鉴顺序） */
  parts: string[];
}

/** 槽位布局：按行从上往下填充，每行内水平居中 */
export interface SlotLayout {
  id: string;
  /** 每行最多几个 */
  columns: number;
  /** 相邻列 / 行的间距 */
  xStep: number;
  /** 每行的 y 坐标（从上往下） */
  rowY: number[];
}

/** 全部槽位布局，key = 布局 id */
export const SLOT_LAYOUTS: Record<string, SlotLayout> = {
  grid_3x2: { id: 'grid_3x2', columns: 3, xStep: 165, rowY: [100, -100] },
  grid_4x2: { id: 'grid_4x2', columns: 4, xStep: 132, rowY: [100, -100] },
  grid_3x3: { id: 'grid_3x3', columns: 3, xStep: 170, rowY: [150, 0, -150] },
  grid_4x3: { id: 'grid_4x3', columns: 4, xStep: 135, rowY: [150, 0, -150] },
};

/** 零件数 → 布局：6 件沿用最初的 3×2，之后逐步加密 */
export function slotLayoutFor(count: number): SlotLayout {
  if (count <= 6) {
    return SLOT_LAYOUTS.grid_3x2;
  }
  if (count <= 8) {
    return SLOT_LAYOUTS.grid_4x2;
  }
  if (count === 9) {
    return SLOT_LAYOUTS.grid_3x3;
  }
  return SLOT_LAYOUTS.grid_4x3;
}

/**
 * 把 count 个零件均匀分到若干行：10 件 4/3/3、9 件 3/3/3、8 件 4/4、7 件 4/3。
 * 逐行均分而不是「排满再换行」，避免最后一行只剩一两个孤零零的槽位。
 */
export function distributeRows(count: number, maxColumns: number): number[] {
  const columns = Math.max(1, maxColumns);
  const rowCount = Math.max(1, Math.ceil(count / columns));
  const base = Math.floor(count / rowCount);
  const remainder = count % rowCount;
  const rows: number[] = [];
  for (let i = 0; i < rowCount; i++) {
    rows.push(base + (i < remainder ? 1 : 0));
  }
  return rows;
}

/** 按零件池与关卡容差生成槽位：框大小只由零件尺寸推导，不手写 */
export function buildSlots(
  systemId: string,
  partIds: readonly string[],
  tolerance: number,
): SlotDef[] {
  const layout = slotLayoutFor(partIds.length);
  const rows = distributeRows(partIds.length, layout.columns);
  const slots: SlotDef[] = [];
  let cursor = 0;
  for (let row = 0; row < rows.length; row++) {
    const rowCount = rows[row];
    const y = layout.rowY[row] ?? 0;
    for (let column = 0; column < rowCount; column++) {
      const partId = partIds[cursor];
      const part = PARTS[partId];
      const size = part === undefined ? 0 : Math.round(part.size * tolerance);
      slots.push({
        id: `${systemId}_slot_${cursor + 1}`,
        partId,
        x: (column - (rowCount - 1) / 2) * layout.xStep,
        y,
        hitW: size,
        hitH: size,
      });
      cursor += 1;
    }
  }
  return slots;
}

/** 全部系统，key = 系统 id；parts 顺序与 parts.ts 的 PART_IDS 一致 */
export const SYSTEMS: Record<string, SystemDef> = {
  hull: {
    id: 'hull',
    name: '龙骨与船体',
    desc: '飞船的骨架，决定它能飞多稳',
    parts: [
      'keel_beam', 'bow_cone', 'stern_block', 'rib_frame', 'hull_plate', 'hull_rivet',
      'hull_brace', 'hull_strut', 'cargo_clamp', 'nose_light',
    ],
  },
  engine: {
    id: 'engine',
    name: '推进引擎',
    desc: '飞船的动力来源',
    parts: [
      'engine_mount', 'engine_core', 'turbine', 'fuel_pipe', 'nozzle', 'exhaust_ring',
      'igniter', 'plasma_coil', 'coolant_vent', 'thrust_deflector',
    ],
  },
  cabin: {
    id: 'cabin',
    name: '舷窗与舱门',
    desc: '船员生活和进出的空间',
    parts: [
      'cabin_panel', 'window_frame', 'porthole', 'hatch_door', 'airlock_seal', 'ladder',
      'bunk_frame', 'cabin_lamp', 'escape_hatch', 'view_screen',
    ],
  },
  fuel: {
    id: 'fuel',
    name: '燃料系统',
    desc: '远航的底气所在',
    parts: [
      'fuel_tank', 'fuel_valve', 'fuel_pump', 'pressure_gauge', 'coolant_pipe', 'fuel_cap',
      'fuel_filter', 'fuel_manifold', 'drain_cock', 'level_probe',
    ],
  },
  armor: {
    id: 'armor',
    name: '装甲外壳',
    desc: '抵御撞击与高温的屏障',
    parts: [
      'armor_plate', 'shield_emitter', 'bumper', 'heat_shield', 'armor_bolt', 'wing_fin',
      'ablative_tile', 'armor_rib', 'spike_bumper', 'tether_reel',
    ],
  },
  bridge: {
    id: 'bridge',
    name: '舰桥',
    desc: '指挥飞船的大脑',
    parts: [
      'bridge_console', 'pilot_seat', 'monitor', 'control_lever', 'bridge_dome', 'antenna_mast',
      'comm_panel', 'holo_table', 'nav_chair', 'switch_bank',
    ],
  },
  life: {
    id: 'life',
    name: '维生系统',
    desc: '让人活下来的保障',
    parts: [
      'oxygen_tank', 'air_filter', 'water_recycler', 'grow_light', 'med_pod', 'heater',
      'co2_scrubber', 'hydroponics', 'seed_vault', 'waste_processor',
    ],
  },
  nav: {
    id: 'nav',
    name: '导航与通信',
    desc: '带我们找到回家的路',
    parts: [
      'radar_dish', 'nav_gyro', 'star_map', 'radio_unit', 'beacon', 'thruster_rcs',
      'deep_scanner', 'signal_decoder', 'signal_flare', 'star_chart',
    ],
  },
};

/** 8 个系统的轮转顺序（章节内按此顺序推进） */
export const SYSTEM_ORDER: string[] = ['hull', 'engine', 'cabin', 'fuel', 'armor', 'bridge', 'life', 'nav'];
