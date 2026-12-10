/**
 * 关卡表（scripts/config/levels.ts）
 *
 * 纯数据 + 类型，禁止 import 'cc'，禁止写逻辑代码。
 *
 * 如何新增一关：
 * 1. 在 LEVELS 里加一条配置：系统（systemId）、零件批（steps，本关固定 1 批 6 个）、
 *    限时（timeLimit）、星级阈值（star3 / star2）、复活次数（reviveLimit）、
 *    剪影显示（showMask / maskOpacity）、错放处理（wrongPlacement），
 *    故事文本（story），再在 LEVEL_ORDER 末尾补上新关卡的 id。
 *    只需要改配置，不需要修改任何逻辑代码。
 * 2. 确认本关用到的零件在 parts.ts 的 PARTS 里都有记录，且素材已按流水线处理过。
 *
 * star3 / star2 是「剩余秒数阈值」：通关时剩余秒数 >= star3 得三星，
 * 剩余秒数 >= star2 得二星，否则一星（一星即完成）。
 *
 * 节奏约定：每关 6 个零件一次性全部投到托盘并打乱顺序，steps 里只留一批；
 * 槽位不再显示剪影（showMask 全关关闭），玩家只靠槽位框的大小推理，
 * 所以零件的显示尺寸档位（见 parts.ts 的 PART_SIZES）就是本关难度的主要来源：
 * 越靠后的关卡零件整体越小、框越紧，限时也越短。
 */

/** 零件批：一次性投放到托盘的全部零件 */
export interface LevelStep {
  partIds: string[];
}

/** 关卡定义 */
export interface LevelDef {
  id: string;
  index: number;
  systemId: string;
  steps: LevelStep[];
  timeLimit: number;
  star3: number;
  star2: number;
  reviveLimit: number;
  showMask: boolean;
  maskOpacity: number;
  wrongPlacement: 'stay' | 'bounce';
  story: string;
}

/** 全部关卡，index 从 0 起 */
export const LEVELS: LevelDef[] = [
  {
    id: 'level_1',
    index: 0,
    systemId: 'hull',
    steps: [
      { partIds: ['keel_beam', 'bow_cone', 'stern_block', 'rib_frame', 'hull_plate', 'hull_rivet'] },
    ],
    timeLimit: 60,
    star3: 27,
    star2: 13,
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    story: '飞船坠落在这颗陌生星球。龙骨断裂，船体千疮百孔，先把它扶正。',
  },
  {
    id: 'level_2',
    index: 1,
    systemId: 'engine',
    steps: [
      { partIds: ['engine_mount', 'engine_core', 'turbine', 'fuel_pipe', 'nozzle', 'exhaust_ring'] },
    ],
    timeLimit: 55,
    star3: 24,
    star2: 12,
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    story: '引擎熄火已久。重新点燃它，我们才有离开这里的可能。',
  },
  {
    id: 'level_3',
    index: 2,
    systemId: 'cabin',
    steps: [
      { partIds: ['cabin_panel', 'window_frame', 'porthole', 'hatch_door', 'airlock_seal', 'ladder'] },
    ],
    timeLimit: 50,
    star3: 22,
    star2: 11,
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    story: '舱门变形，舷窗碎裂。给船员一个能呼吸的空间。',
  },
  {
    id: 'level_4',
    index: 3,
    systemId: 'fuel',
    steps: [
      { partIds: ['fuel_tank', 'fuel_valve', 'fuel_pump', 'pressure_gauge', 'coolant_pipe', 'fuel_cap'] },
    ],
    timeLimit: 46,
    star3: 20,
    star2: 10,
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    story: '燃料泄漏了一路。封住每一个接口。',
  },
  {
    id: 'level_5',
    index: 4,
    systemId: 'armor',
    steps: [
      { partIds: ['armor_plate', 'shield_emitter', 'bumper', 'heat_shield', 'armor_bolt', 'wing_fin'] },
    ],
    timeLimit: 43,
    star3: 19,
    star2: 9,
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    story: '大气层会撕裂裸露的船体。披上装甲。',
  },
  {
    id: 'level_6',
    index: 5,
    systemId: 'bridge',
    steps: [
      { partIds: ['bridge_console', 'pilot_seat', 'monitor', 'control_lever', 'bridge_dome', 'antenna_mast'] },
    ],
    timeLimit: 40,
    star3: 18,
    star2: 9,
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    story: '舰桥一片漆黑。重新接上控制台，让飞船听你指挥。',
  },
  {
    id: 'level_7',
    index: 6,
    systemId: 'life',
    steps: [
      { partIds: ['oxygen_tank', 'air_filter', 'water_recycler', 'grow_light', 'med_pod', 'heater'] },
    ],
    timeLimit: 37,
    star3: 16,
    star2: 8,
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    story: '维生系统停摆。氧气、水、温暖，一样都不能少。',
  },
  {
    id: 'level_8',
    index: 7,
    systemId: 'nav',
    steps: [
      { partIds: ['radar_dish', 'nav_gyro', 'star_map', 'radio_unit', 'beacon', 'thruster_rcs'] },
    ],
    timeLimit: 34,
    star3: 15,
    star2: 7,
    reviveLimit: 1,
    showMask: false,
    maskOpacity: 0,
    wrongPlacement: 'bounce',
    story: '导航失灵，星图空白。找到回家的方向。',
  },
];

/** 关卡解锁与展示顺序 */
export const LEVEL_ORDER: string[] = [
  'level_1',
  'level_2',
  'level_3',
  'level_4',
  'level_5',
  'level_6',
  'level_7',
  'level_8',
];
