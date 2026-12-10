/**
 * 系统与槽位布局（scripts/config/ship.ts）
 *
 * 纯数据 + 类型，禁止 import 'cc'，禁止写逻辑代码。
 *
 * 每个系统一块独立装配板，板中心为坐标原点，3 列 × 2 行：
 *   槽位 1/2/3 在上排 y = 95，槽位 4/5/6 在下排 y = -95；x 依次为 -160 / 0 / 160。
 * 槽位 id 固定为 <systemId>_slot_1 … <systemId>_slot_6，partId 按槽位 1→6 对应零件表顺序。
 *
 * 槽位框（= 命中区）不再统一尺寸，而是由零件显示尺寸推导：
 *   框边长 = 零件显示边长 × SLOT_HIT_SCALE
 * 因此小零件配小框，玩家只能靠「框装得下这么大的零件吗」推理，同时也自然更难点准。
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
  slots: SlotDef[];
}

/** 槽位框相对零件显示尺寸的留边比例（留一点容差，框边长 = 零件边长 × 该系数） */
export const SLOT_HIT_SCALE = 1.1;

/** 按零件尺寸推导槽位框边长（像素） */
function hitSize(partId: string): number {
  const part = PARTS[partId];
  return part === undefined ? 0 : Math.round(part.size * SLOT_HIT_SCALE);
}

/** 建一个槽位：框与命中区的大小一律由零件尺寸推导，不手写 */
function slot(id: string, partId: string, x: number, y: number): SlotDef {
  const size = hitSize(partId);
  return { id, partId, x, y, hitW: size, hitH: size };
}

/** 全部系统，key = 系统 id */
export const SYSTEMS: Record<string, SystemDef> = {
  hull: {
    id: 'hull',
    name: '龙骨与船体',
    desc: '飞船的骨架，决定它能飞多稳',
    slots: [
      slot('hull_slot_1', 'keel_beam', -160, 95),
      slot('hull_slot_2', 'bow_cone', 0, 95),
      slot('hull_slot_3', 'stern_block', 160, 95),
      slot('hull_slot_4', 'rib_frame', -160, -95),
      slot('hull_slot_5', 'hull_plate', 0, -95),
      slot('hull_slot_6', 'hull_rivet', 160, -95),
    ],
  },
  engine: {
    id: 'engine',
    name: '推进引擎',
    desc: '飞船的动力来源',
    slots: [
      slot('engine_slot_1', 'engine_mount', -160, 95),
      slot('engine_slot_2', 'engine_core', 0, 95),
      slot('engine_slot_3', 'turbine', 160, 95),
      slot('engine_slot_4', 'fuel_pipe', -160, -95),
      slot('engine_slot_5', 'nozzle', 0, -95),
      slot('engine_slot_6', 'exhaust_ring', 160, -95),
    ],
  },
  cabin: {
    id: 'cabin',
    name: '舷窗与舱门',
    desc: '船员生活和进出的空间',
    slots: [
      slot('cabin_slot_1', 'cabin_panel', -160, 95),
      slot('cabin_slot_2', 'window_frame', 0, 95),
      slot('cabin_slot_3', 'porthole', 160, 95),
      slot('cabin_slot_4', 'hatch_door', -160, -95),
      slot('cabin_slot_5', 'airlock_seal', 0, -95),
      slot('cabin_slot_6', 'ladder', 160, -95),
    ],
  },
  fuel: {
    id: 'fuel',
    name: '燃料系统',
    desc: '远航的底气所在',
    slots: [
      slot('fuel_slot_1', 'fuel_tank', -160, 95),
      slot('fuel_slot_2', 'fuel_valve', 0, 95),
      slot('fuel_slot_3', 'fuel_pump', 160, 95),
      slot('fuel_slot_4', 'pressure_gauge', -160, -95),
      slot('fuel_slot_5', 'coolant_pipe', 0, -95),
      slot('fuel_slot_6', 'fuel_cap', 160, -95),
    ],
  },
  armor: {
    id: 'armor',
    name: '装甲外壳',
    desc: '抵御撞击与高温的屏障',
    slots: [
      slot('armor_slot_1', 'armor_plate', -160, 95),
      slot('armor_slot_2', 'shield_emitter', 0, 95),
      slot('armor_slot_3', 'bumper', 160, 95),
      slot('armor_slot_4', 'heat_shield', -160, -95),
      slot('armor_slot_5', 'armor_bolt', 0, -95),
      slot('armor_slot_6', 'wing_fin', 160, -95),
    ],
  },
  bridge: {
    id: 'bridge',
    name: '舰桥',
    desc: '指挥飞船的大脑',
    slots: [
      slot('bridge_slot_1', 'bridge_console', -160, 95),
      slot('bridge_slot_2', 'pilot_seat', 0, 95),
      slot('bridge_slot_3', 'monitor', 160, 95),
      slot('bridge_slot_4', 'control_lever', -160, -95),
      slot('bridge_slot_5', 'bridge_dome', 0, -95),
      slot('bridge_slot_6', 'antenna_mast', 160, -95),
    ],
  },
  life: {
    id: 'life',
    name: '维生系统',
    desc: '让人活下来的保障',
    slots: [
      slot('life_slot_1', 'oxygen_tank', -160, 95),
      slot('life_slot_2', 'air_filter', 0, 95),
      slot('life_slot_3', 'water_recycler', 160, 95),
      slot('life_slot_4', 'grow_light', -160, -95),
      slot('life_slot_5', 'med_pod', 0, -95),
      slot('life_slot_6', 'heater', 160, -95),
    ],
  },
  nav: {
    id: 'nav',
    name: '导航与通信',
    desc: '带我们找到回家的路',
    slots: [
      slot('nav_slot_1', 'radar_dish', -160, 95),
      slot('nav_slot_2', 'nav_gyro', 0, 95),
      slot('nav_slot_3', 'star_map', 160, 95),
      slot('nav_slot_4', 'radio_unit', -160, -95),
      slot('nav_slot_5', 'beacon', 0, -95),
      slot('nav_slot_6', 'thruster_rcs', 160, -95),
    ],
  },
};

/** 8 个系统的解锁顺序（同时是关卡顺序） */
export const SYSTEM_ORDER: string[] = ['hull', 'engine', 'cabin', 'fuel', 'armor', 'bridge', 'life', 'nav'];
