/**
 * 文案表（scripts/config/strings.ts）
 *
 * 纯数据，禁止 import 'cc'，禁止写逻辑代码。
 * key 用英文小写下划线，值用中文；动态数字由界面层自行拼接，这里只放静态文案。
 */

/** 全部文案 */
export const STRINGS: Record<string, string> = {
  // ---- 游戏名与界面标题 ----
  game_name: '星际修船匠',
  title_home: '星际修船匠',
  home_subtitle: '深空打捞 · 第七修船站',
  home_footer: '一艘船，八段航程',
  home_continue: '继续修船',
  home_nav_levels: '关卡',
  home_nav_codex: '图鉴',
  home_nav_settings: '设置',
  home_o2: '氧气',
  home_signal: '信号',
  home_parts: '零件',
  threat_warning: '暗潮逼近',
  title_level_select: '选择关卡',
  title_codex: '零件图鉴',
  title_pause: '暂停',
  title_settings: '设置',
  title_loading: '正在加载',
  loading_desc: '正在打捞星舰残骸 · 请稍候',

  // ---- 主界面按钮 ----
  btn_start: '开始游戏',
  btn_continue: '继续游戏',
  btn_levels: '选择关卡',
  btn_codex: '图鉴',
  btn_settings: '设置',

  // ---- 营地主页（阶段 A 设计语言） ----
  home_gauge_hull: '船体完整度',
  home_gauge_codex: '手册进度',
  home_gauge_stamp: '今日印章',
  home_stamp_pending: '—',
  home_crate_tip: '点击打捞箱进入选关',
  home_crate_count: '打捞进度',
  home_journal_title: '阿岚的日志 · 第',
  home_nav_home: '营地',

  // ---- 关卡内按钮 ----
  btn_pause: '暂停',
  btn_resume: '继续',
  btn_restart: '重新开始',
  btn_quit: '退出',
  btn_skip_story: '跳过',
  story_tap_continue: '点击继续',
  btn_confirm: '确定',
  btn_cancel: '取消',

  // ---- 结算 ----
  result_win_title: '修复完成',
  result_remaining_time: '剩余时间',
  result_stars: '星级',
  result_new_parts: '本关新解锁零件',
  result_no_new_parts: '本关没有新解锁零件',
  result_wrong_count: '错放',
  result_max_combo_label: '最高连击',
  result_manual_label: '手册',
  result_tidy_title: '整理度',
  result_tidy_pending: '待整理层接入',
  result_compare_title: '修复前后对比',
  result_compare_hint: '阶段 B 接入后显示',
  btn_next_level: '下一关',
  btn_replay: '重玩',
  btn_back: '返回',

  // ---- 失败 ----
  fail_title: '时间耗尽',
  fail_desc: '飞船还没修好，再试一次吧。',
  fail_revive_desc: '复活后继续本关',
  fail_revive_used: '本关复活次数已用完',
  btn_revive: '复活',
  btn_retry: '重试',

  // ---- 道具 ----
  powerup_hint: '提示',
  powerup_add_time: '加时',
  powerup_assist: '协助安装',
  powerup_revive: '复活',
  powerup_empty: '额度已用完，看广告可补充',
  powerup_sold_out: '已用完',
  powerup_ad_badge: 'AD',

  // ---- 广告 ----
  ad_watching: '广告播放中',
  ad_rewarded: '已获得奖励',
  ad_cancelled: '广告已取消，未发放奖励',
  ad_failed: '广告加载失败，请稍后再试',

  // ---- 图鉴 ----
  codex_locked: '???',
  codex_locked_desc: '安装后解锁',
  codex_empty: '还没有解锁任何零件',
  codex_system: '所属系统',
  codex_prev_page: '‹',
  codex_next_page: '›',
  codex_unlocked: '已解锁',

  // ---- 关卡选择 ----
  level_locked: '未解锁',
  level_locked_desc: '通关上一关后解锁',
  level_step: '工序',
  level_time_left: '剩余时间',
  level_progress: '修复进度',
  level_stars: '星章',
  select_overall: '船体',
  select_chapter_boxes: '箱位',
  select_obj_boxes: '打捞箱位',
  select_obj_stars: '收集星章',
  select_obj_three: '三星箱位',

  // ---- 设置 ----
  settings_bgm: '背景音乐',
  settings_sfx: '音效',
  settings_vibrate: '振动',
  settings_volume: '音量',
  settings_volume_low: '低',
  settings_volume_mid: '中',
  settings_volume_high: '高',
  settings_on: '开',
  settings_off: '关',
  settings_health_title: '健康游戏忠告',
  settings_health_body:
    '抵制不良游戏，拒绝盗版游戏。\n注意自我保护，谨防受骗上当。\n适度游戏益脑，沉迷游戏伤身。\n合理安排时间，享受健康生活。',

  // ---- 加载 ----
  loading_failed_title: '资源加载失败',
  loading_failed_desc: '请检查网络后重试。',
  btn_retry_loading: '重试',

  // ---- 起飞演出与结语 ----
  takeoff_ready: '准备起飞',
  takeoff_ignition: '点火',
  story_epilogue: '引擎轰鸣，飞船离开地面。无论前方是什么，我们已经在路上。',
};
