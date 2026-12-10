/**
 * 零件表（scripts/config/parts.ts）
 *
 * 纯数据 + 类型，禁止 import 'cc'，禁止写逻辑代码。
 *
 * 如何新增一个零件：
 * 1. 把零件原图放到 assets/game/res/parts/，命名为 part_<id>.png
 * 2. 跑一次素材流水线：python tools/process_parts.py
 *    （产出 part_<id>.png 与纯色剪影 part_<id>_mask.png，校验不通过会报错退出）
 * 3. 在 PARTS 里加一条记录（id / name / systemId / desc / size），并在 PART_IDS
 *    末尾按图鉴顺序补上这个 id
 * 4. 在 ship.ts 对应系统的 slots 里加一个槽位（partId 指向这个零件）
 *    之后 levels.ts 的工序按槽位顺序取零件，记得同步检查
 *
 * 尺寸是玩法的一部分：零件按 size 真实显示，槽位框按 size 推导，
 * 因此「框装得下这么大的零件吗」就是玩家唯一的推理线索。
 * 同一关的 6 个零件的尺寸要拉开档位差异，越靠后的关卡整体越小。
 */

/** 零件定义 */
export interface PartDef {
  id: string;
  name: string;
  systemId: string;
  desc: string;
  /** 实际显示边长（像素），托盘与装配板共用同一个值 */
  size: number;
}

/** 零件显示边长基准（像素）：尺寸档位 p100 即 104 */
export const PART_BASE_SIZE = 104;

/**
 * 显示尺寸档位（像素）：key 表示相对基准的百分比，值即实际显示边长。
 * 全部档位集中在这里，零件只引用档位，不写裸数字。
 */
export const PART_SIZES = {
  p100: 104,
  p95: 99,
  p90: 94,
  p85: 88,
  p80: 83,
  p75: 78,
  p70: 73,
  p65: 68,
  p60: 62,
  p55: 57,
  p50: 52,
} as const;

/** 尺寸档位名 */
export type PartSizeLevel = keyof typeof PART_SIZES;

/** 全部零件，key = 零件 id；每关 6 个零件的档位见 levels.ts 说明 */
export const PARTS: Record<string, PartDef> = {
  // ---- hull 龙骨与船体（第 1 关：p100 / p90 / p85 / p80 / p70 / p60）----
  keel_beam: { id: 'keel_beam', name: '龙骨梁', systemId: 'hull', desc: '支撑整艘飞船的主梁', size: PART_SIZES.p100 },
  bow_cone: { id: 'bow_cone', name: '船首锥', systemId: 'hull', desc: '顶在最前面破开气流', size: PART_SIZES.p90 },
  stern_block: { id: 'stern_block', name: '船尾段', systemId: 'hull', desc: '收住船身的后半截', size: PART_SIZES.p85 },
  rib_frame: { id: 'rib_frame', name: '肋框', systemId: 'hull', desc: '给船体撑出一圈骨架', size: PART_SIZES.p80 },
  hull_plate: { id: 'hull_plate', name: '船体蒙皮', systemId: 'hull', desc: '盖住骨架的外层铁皮', size: PART_SIZES.p70 },
  hull_rivet: { id: 'hull_rivet', name: '铆接板', systemId: 'hull', desc: '把蒙皮钉牢在骨架上', size: PART_SIZES.p60 },

  // ---- engine 推进引擎（第 2 关：p100 / p90 / p80 / p75 / p65 / p55）----
  engine_mount: { id: 'engine_mount', name: '引擎支架', systemId: 'engine', desc: '把引擎牢牢托在船尾', size: PART_SIZES.p100 },
  engine_core: { id: 'engine_core', name: '引擎核心', systemId: 'engine', desc: '整艘飞船的动力心脏', size: PART_SIZES.p90 },
  turbine: { id: 'turbine', name: '涡轮', systemId: 'engine', desc: '高速旋转把推力拉满', size: PART_SIZES.p80 },
  fuel_pipe: { id: 'fuel_pipe', name: '燃料管', systemId: 'engine', desc: '给引擎源源不断送燃料', size: PART_SIZES.p75 },
  nozzle: { id: 'nozzle', name: '喷口', systemId: 'engine', desc: '把燃气猛力喷向后方', size: PART_SIZES.p65 },
  exhaust_ring: { id: 'exhaust_ring', name: '排气环', systemId: 'engine', desc: '稳住喷出的高温气流', size: PART_SIZES.p55 },

  // ---- cabin 舷窗与舱门（第 3 关：p95 / p85 / p80 / p70 / p60 / p55）----
  cabin_panel: { id: 'cabin_panel', name: '舱壁板', systemId: 'cabin', desc: '隔出一间间舱室的内墙', size: PART_SIZES.p95 },
  window_frame: { id: 'window_frame', name: '窗框', systemId: 'cabin', desc: '把舷窗稳稳嵌进舱壁', size: PART_SIZES.p85 },
  porthole: { id: 'porthole', name: '舷窗', systemId: 'cabin', desc: '看看外面星海的小窗', size: PART_SIZES.p80 },
  hatch_door: { id: 'hatch_door', name: '舱门', systemId: 'cabin', desc: '船员进出的那扇门', size: PART_SIZES.p70 },
  airlock_seal: { id: 'airlock_seal', name: '气密圈', systemId: 'cabin', desc: '堵住门缝不让空气跑掉', size: PART_SIZES.p60 },
  ladder: { id: 'ladder', name: '舷梯', systemId: 'cabin', desc: '上下舱室踩的梯子', size: PART_SIZES.p55 },

  // ---- fuel 燃料系统（第 4 关：p95 / p85 / p75 / p70 / p60 / p50）----
  fuel_tank: { id: 'fuel_tank', name: '燃料罐', systemId: 'fuel', desc: '存着远航要用的燃料', size: PART_SIZES.p95 },
  fuel_valve: { id: 'fuel_valve', name: '阀门', systemId: 'fuel', desc: '管住燃料的开关', size: PART_SIZES.p85 },
  fuel_pump: { id: 'fuel_pump', name: '燃料泵', systemId: 'fuel', desc: '把燃料压进引擎里', size: PART_SIZES.p75 },
  pressure_gauge: { id: 'pressure_gauge', name: '压力表', systemId: 'fuel', desc: '盯着管路里的压力', size: PART_SIZES.p70 },
  coolant_pipe: { id: 'coolant_pipe', name: '冷却管', systemId: 'fuel', desc: '给发烫的管路降温', size: PART_SIZES.p60 },
  fuel_cap: { id: 'fuel_cap', name: '加油口', systemId: 'fuel', desc: '补充燃料时的入口', size: PART_SIZES.p50 },

  // ---- armor 装甲外壳（第 5 关：p90 / p80 / p75 / p65 / p60 / p50）----
  armor_plate: { id: 'armor_plate', name: '装甲板', systemId: 'armor', desc: '挡下撞击的厚铁板', size: PART_SIZES.p90 },
  shield_emitter: { id: 'shield_emitter', name: '护盾发生器', systemId: 'armor', desc: '撑起一层能量护盾', size: PART_SIZES.p80 },
  bumper: { id: 'bumper', name: '缓冲块', systemId: 'armor', desc: '硬着陆时吸收冲击', size: PART_SIZES.p75 },
  heat_shield: { id: 'heat_shield', name: '隔热罩', systemId: 'armor', desc: '挡住再入时的高温', size: PART_SIZES.p65 },
  armor_bolt: { id: 'armor_bolt', name: '装甲螺栓', systemId: 'armor', desc: '把装甲拧紧在船体上', size: PART_SIZES.p60 },
  wing_fin: { id: 'wing_fin', name: '尾翼', systemId: 'armor', desc: '让飞船飞得更稳', size: PART_SIZES.p50 },

  // ---- bridge 舰桥（第 6 关：p90 / p80 / p70 / p65 / p55 / p50）----
  bridge_console: { id: 'bridge_console', name: '控制台', systemId: 'bridge', desc: '舰桥上的全部开关', size: PART_SIZES.p90 },
  pilot_seat: { id: 'pilot_seat', name: '驾驶座椅', systemId: 'bridge', desc: '驾驶员坐的位置', size: PART_SIZES.p80 },
  monitor: { id: 'monitor', name: '显示屏', systemId: 'bridge', desc: '一眼看清飞船状态', size: PART_SIZES.p70 },
  control_lever: { id: 'control_lever', name: '操纵杆', systemId: 'bridge', desc: '推拉之间控制航向', size: PART_SIZES.p65 },
  bridge_dome: { id: 'bridge_dome', name: '舰桥穹顶', systemId: 'bridge', desc: '罩住舰桥的透明顶', size: PART_SIZES.p55 },
  antenna_mast: { id: 'antenna_mast', name: '天线桅', systemId: 'bridge', desc: '把信号送向远方', size: PART_SIZES.p50 },

  // ---- life 维生系统（第 7 关：p85 / p80 / p70 / p60 / p55 / p50）----
  oxygen_tank: { id: 'oxygen_tank', name: '氧气罐', systemId: 'life', desc: '存着呼吸用的氧气', size: PART_SIZES.p85 },
  air_filter: { id: 'air_filter', name: '空气滤芯', systemId: 'life', desc: '滤掉空气里的脏东西', size: PART_SIZES.p80 },
  water_recycler: { id: 'water_recycler', name: '水循环器', systemId: 'life', desc: '把用过的水变干净', size: PART_SIZES.p70 },
  grow_light: { id: 'grow_light', name: '植物灯', systemId: 'life', desc: '给小菜园补足光照', size: PART_SIZES.p60 },
  med_pod: { id: 'med_pod', name: '医疗舱', systemId: 'life', desc: '受伤了就进来处理', size: PART_SIZES.p55 },
  heater: { id: 'heater', name: '加热器', systemId: 'life', desc: '让舱里不再冷', size: PART_SIZES.p50 },

  // ---- nav 导航与通信（第 8 关：p85 / p75 / p65 / p60 / p55 / p50）----
  radar_dish: { id: 'radar_dish', name: '雷达天线', systemId: 'nav', desc: '扫出前方的障碍物', size: PART_SIZES.p85 },
  nav_gyro: { id: 'nav_gyro', name: '陀螺仪', systemId: 'nav', desc: '告诉飞船哪边是上', size: PART_SIZES.p75 },
  star_map: { id: 'star_map', name: '星图仪', systemId: 'nav', desc: '标出回家的航线', size: PART_SIZES.p65 },
  radio_unit: { id: 'radio_unit', name: '电台', systemId: 'nav', desc: '和外界通话的设备', size: PART_SIZES.p60 },
  beacon: { id: 'beacon', name: '信标', systemId: 'nav', desc: '让搜救队找得到我们', size: PART_SIZES.p55 },
  thruster_rcs: { id: 'thruster_rcs', name: '姿态推进器', systemId: 'nav', desc: '微调飞船的朝向', size: PART_SIZES.p50 },
};

/** 图鉴顺序：按系统解锁顺序、每个系统按槽位 1→6 顺序 */
export const PART_IDS: string[] = [
  'keel_beam', 'bow_cone', 'stern_block', 'rib_frame', 'hull_plate', 'hull_rivet',
  'engine_mount', 'engine_core', 'turbine', 'fuel_pipe', 'nozzle', 'exhaust_ring',
  'cabin_panel', 'window_frame', 'porthole', 'hatch_door', 'airlock_seal', 'ladder',
  'fuel_tank', 'fuel_valve', 'fuel_pump', 'pressure_gauge', 'coolant_pipe', 'fuel_cap',
  'armor_plate', 'shield_emitter', 'bumper', 'heat_shield', 'armor_bolt', 'wing_fin',
  'bridge_console', 'pilot_seat', 'monitor', 'control_lever', 'bridge_dome', 'antenna_mast',
  'oxygen_tank', 'air_filter', 'water_recycler', 'grow_light', 'med_pod', 'heater',
  'radar_dish', 'nav_gyro', 'star_map', 'radio_unit', 'beacon', 'thruster_rcs',
];

/** 零件彩色贴图路径（相对 Bundle game-assets 根目录） */
export function partSpritePath(id: string): string {
  return `parts/part_${id}/spriteFrame`;
}

/** 零件纯色剪影路径（相对 Bundle game-assets 根目录） */
export function partMaskPath(id: string): string {
  return `parts/part_${id}_mask/spriteFrame`;
}
