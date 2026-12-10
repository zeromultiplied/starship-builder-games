/**
 * 系统、零件池与槽位布局（scripts/config/ship.ts）
 *
 * 纯数据 + 类型，禁止 import 'cc'，禁止写逻辑代码。
 *
 * 每个系统提供一个 10 件零件池，关卡生成器（core/levelgen.ts）按难度
 * 抽取 6~10 件，再按零件数选择槽位布局。槽位坐标以装配板中心为原点，
 * 布局只描述「行列排布」，具体框大小一律由零件尺寸推导。
 *
 * 这样做的好处：新增关卡不需要新增布局代码，只要改章节配置；
 * 200+ 关共用 4 种布局，不存在「一关一份布局」。
 */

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
  /** 相邻列/行的间距 */
  xStep: number;
  /** 每行的 y 坐标（从上往下） */
  rowY: number[];
}

/** 全部槽位布局，key = 布局 id */
export const SLOT_LAYOUTS: Record<string, SlotLayout> = {
  grid_3x2: { id: 'grid_3x2', columns: 3, xStep: 160, rowY: [95, -95] },
  grid_4x2: { id: 'grid_4x2', columns: 4, xStep: 140, rowY: [95, -95] },
  grid_3x3: { id: 'grid_3x3', columns: 3, xStep: 170, rowY: [150, 0, -150] },
  grid_4x3: { id: 'grid_4x3', columns: 4, xStep: 145, rowY: [150, 0, -150] },
};

/** 零件数 → 布局 id：6 件沿用最初的 3×2，之后逐步加密 */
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

/** 全部系统，key = 系统 id；parts 顺序与 parts.ts 的 PART_IDS 一致 */
export const SYSTEMS: Record<string, SystemDef> = {
  hull: {
    id: 'hull',
    name: '龙骨与船体',
    desc: '飞船的骨架，决定它能飞多稳',
    parts: [
      'keel_beam', 'bow_cone', 'stern_block', 'rib_frame', 'hull_plate', 'hull_rivet',
      'hull_strut', 'cargo_clamp', 'nose_light', 'hull_brace',
    ],
  },
  engine: {
    id: 'engine',
    name: '推进引擎',
    desc: '飞船的动力来源',
    parts: [
      'engine_mount', 'engine_core', 'turbine', 'fuel_pipe', 'nozzle', 'exhaust_ring',
      'plasma_coil', 'coolant_vent', 'igniter', 'thrust_deflector',
    ],
  },
  cabin: {
    id: 'cabin',
    name: '舷窗与舱门',
    desc: '船员生活和进出的空间',
    parts: [
      'cabin_panel', 'window_frame', 'porthole', 'hatch_door', 'airlock_seal', 'ladder',
      'bunk_frame', 'cabin_lamp', 'view_screen', 'escape_hatch',
    ],
  },
  fuel: {
    id: 'fuel',
    name: '燃料系统',
    desc: '远航的底气所在',
    parts: [
      'fuel_tank', 'fuel_valve', 'fuel_pump', 'pressure_gauge', 'coolant_pipe', 'fuel_cap',
      'fuel_manifold', 'level_probe', 'drain_cock', 'fuel_filter',
    ],
  },
  armor: {
    id: 'armor',
    name: '装甲外壳',
    desc: '抵御撞击与高温的屏障',
    parts: [
      'armor_plate', 'shield_emitter', 'bumper', 'heat_shield', 'armor_bolt', 'wing_fin',
      'ablative_tile', 'spike_bumper', 'signal_flare', 'armor_rib',
    ],
  },
  bridge: {
    id: 'bridge',
    name: '舰桥',
    desc: '指挥飞船的大脑',
    parts: [
      'bridge_console', 'pilot_seat', 'monitor', 'control_lever', 'bridge_dome', 'antenna_mast',
      'nav_chair', 'holo_table', 'switch_bank', 'comm_panel',
    ],
  },
  life: {
    id: 'life',
    name: '维生系统',
    desc: '让人活下来的保障',
    parts: [
      'oxygen_tank', 'air_filter', 'water_recycler', 'grow_light', 'med_pod', 'heater',
      'hydroponics', 'co2_scrubber', 'seed_vault', 'waste_processor',
    ],
  },
  nav: {
    id: 'nav',
    name: '导航与通信',
    desc: '带我们找到回家的路',
    parts: [
      'radar_dish', 'nav_gyro', 'star_map', 'radio_unit', 'beacon', 'thruster_rcs',
      'deep_scanner', 'signal_decoder', 'tether_reel', 'star_chart',
    ],
  },
};

/** 8 个系统的解锁顺序（同时是章节内的轮转顺序） */
export const SYSTEM_ORDER: string[] = ['hull', 'engine', 'cabin', 'fuel', 'armor', 'bridge', 'life', 'nav'];
