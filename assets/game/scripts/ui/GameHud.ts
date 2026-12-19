/**
 * 关卡 HUD（scripts/ui/GameHud.ts）
 *
 * 顶部计时（紧迫时变警示色）+ 三个道具按钮 + 暂停按钮，
 * 计时下方显示「修复进度 x/y」，装配板上沿与 HUD 之间的空档放连击计数。
 *
 * 道具按钮的外观完全由 LevelController.powerupState(id) 决定，HUD 不自己组合判断：
 *   ready      正常亮起，角标显示额度
 *   ad         正常亮起，角标显示 AD（额度为 0，点击看广告补充）
 *   sold_out   置灰，角标隐藏，按钮上显示「已用完」（广告不可用时不再请求）
 *   no_target  置灰，仍显示额度（关卡未开始 / 已暂停 / 没有目标）
 * 暂停回调由 GameView 传入。HUD 只占 THEME.hud 区域与连击那一行，不会遮挡装配板与托盘。
 * 界面上不出现「该把哪个零件放到哪」的引导，全部靠槽位框的大小推理。
 */

import {
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    Sprite,
    Tween,
    tween,
    Vec3,
    VerticalTextAlignment,
} from 'cc';
import { services } from '../core/Services';
import { STRINGS } from '../config/strings';
import { PowerupId, TUNING } from '../config/tuning';
import type { LevelController, LevelSnapshot } from '../game/LevelController';
import type { PowerupEntryState } from '../game/PowerupService';
import { THEME } from './theme';
import {
    addButton,
    addLabel,
    addNineSliceSprite,
    addSprite,
    createNode,
    setOpacity,
    setPos,
    setSize,
} from './UIKit';
import { createFullScreen, formatClock, place, UI_ASSET, UI_SQUARE_INSET } from './ViewRouter';

const POWERUP_ORDER: readonly PowerupId[] = ['hint', 'addTime', 'assist'];

const POWERUP_ICON: Record<PowerupId, string> = {
    hint: UI_ASSET.iconHint,
    addTime: UI_ASSET.iconAddTime,
    assist: UI_ASSET.iconAssist,
};

const ROW_Y = THEME.hud.y;
/** 按钮最小 72×72 设计像素（触控下限），HUD 行高 96 放得下 */
const BUTTON_SIZE = THEME.hud.height - THEME.spacing.sm * 2;
const ICON_SIZE = BUTTON_SIZE - THEME.spacing.md;
/** sold_out 时图标缩小上移，给「已用完」让位 */
const SOLD_OUT_ICON_SCALE = 0.64;
const SOLD_OUT_ICON_Y = 12;
const BADGE_SIZE = 26;
const BUTTON_STEP = BUTTON_SIZE + THEME.spacing.md;
const RIGHT_EDGE = THEME.design.width - THEME.spacing.md;
const POWERUP_FIRST_X =
    RIGHT_EDGE - BUTTON_SIZE / 2 - (POWERUP_ORDER.length - 1) * BUTTON_STEP;
const PAUSE_X = THEME.spacing.md + BUTTON_SIZE / 2;
const TIMER_LEFT = PAUSE_X + BUTTON_SIZE / 2 + THEME.spacing.xs;
const TIMER_RIGHT = POWERUP_FIRST_X - BUTTON_SIZE / 2 - THEME.spacing.xs;
const TIMER_WIDTH = TIMER_RIGHT - TIMER_LEFT;
const TIMER_X = (TIMER_LEFT + TIMER_RIGHT) / 2;
const TIMER_HEIGHT = THEME.fontSize.title;
const PROGRESS_HEIGHT = THEME.fontSize.tiny;
const PROGRESS_Y = ROW_Y - TIMER_HEIGHT / 2 - THEME.spacing.xs - PROGRESS_HEIGHT / 2;
const PULSE_SCALE = 1.25;
const PULSE_DURATION = TUNING.snapDuration;
/** 不可用状态的置灰透明度 */
const DISABLED_POWERUP_OPACITY = 130;

/** 连击文案前缀，数字由 HUD 拼接 */
const COMBO_LABEL_PREFIX = '连击 ×';
/** 连击文字的容器宽（整行居中，只有一行文字，不挡装配板） */
const COMBO_WIDTH = THEME.design.width;
/** 连击文字行高 */
const COMBO_HEIGHT = THEME.fontSize.heading + THEME.spacing.xs;
/** 连击行落在装配板上沿与 HUD 下沿之间的空档中心 */
const COMBO_Y =
    (THEME.board.y + THEME.board.height / 2 + THEME.hud.y - THEME.hud.height / 2) / 2;
/** 连击上涨时从放大状态弹回 1 倍 */
const COMBO_POP_FROM = 1.7;
const COMBO_POP_DURATION = 0.22;

export interface HudHandlers {
    onPause: () => void;
}

interface PowerupButton {
    readonly node: Node;
    /** 图标容器：sold_out 时要缩放上移 */
    readonly icon: Node;
    readonly sprite: Sprite;
    readonly badge: Node;
    readonly badgeMark: Graphics;
    readonly count: Label;
    readonly stateText: Label;
}

function badgeColor(state: PowerupEntryState): Color {
    if (state === 'ready') {
        return THEME.color.accent;
    }
    if (state === 'ad') {
        return THEME.color.primary;
    }
    return THEME.color.line;
}

/** 角标圆底：Graphics 是立即绘制的，改颜色必须重画 */
function paintBadge(graphics: Graphics, size: number, color: Color): void {
    graphics.clear();
    graphics.fillColor = color;
    graphics.circle(0, 0, size / 2);
    graphics.fill();
}

export class GameHud {
    readonly node: Node;

    private readonly handlers: HudHandlers;
    private readonly timer: Label;
    private readonly progress: Label;
    private readonly combo: Label;
    private readonly pauseSprite: Sprite;
    private readonly powerups: Record<PowerupId, PowerupButton>;

    private controller: LevelController | null = null;
    /** 上一次显示的连击数：用来判断连击是否上涨，从而决定要不要弹一下 */
    private lastCombo = 0;
    /** 上一次的道具入口状态：只有状态变化时才重画角标与图标（S-3） */
    private readonly lastPowerupStates: Partial<Record<PowerupId, PowerupEntryState>> = {};

    constructor(parent: Node, handlers: HudHandlers) {
        this.handlers = handlers;

        const root = createFullScreen('GameHud', parent);
        this.node = root;

        const bar = createNode('bar', root);
        setSize(bar, THEME.hud.width, THEME.hud.height);
        place(bar, THEME.hud.x, THEME.hud.y);
        addSprite(bar, services().assets.getSpriteFrame(UI_ASSET.hudBar));

        const clock = createNode('clock', root);
        setSize(clock, 22, 22);
        place(clock, TIMER_X - 78, ROW_Y + 2);
        addSprite(clock, services().assets.getSpriteFrame(UI_ASSET.iconClock));

        const timerNode = createNode('timer', root);
        this.timer = addLabel(timerNode, formatClock(0), {
            fontSize: THEME.fontSize.title,
            color: THEME.color.textPrimary,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TIMER_WIDTH,
            height: TIMER_HEIGHT,
        });
        place(timerNode, TIMER_X, ROW_Y);

        const progressNode = createNode('progress', root);
        this.progress = addLabel(progressNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TIMER_WIDTH,
            height: PROGRESS_HEIGHT,
        });
        place(progressNode, TIMER_X, PROGRESS_Y);

        const comboNode = createNode('combo', root);
        this.combo = addLabel(comboNode, '', {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.accent,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: COMBO_WIDTH,
            height: COMBO_HEIGHT,
        });
        place(comboNode, THEME.design.width / 2, COMBO_Y);
        comboNode.active = false;

        const pauseNode = createNode('pause', root);
        setSize(pauseNode, BUTTON_SIZE, BUTTON_SIZE);
        place(pauseNode, PAUSE_X, ROW_Y);
        addNineSliceSprite(
            pauseNode,
            services().assets.getSpriteFrame(UI_ASSET.btnSquare),
            UI_SQUARE_INSET,
        );
        const pauseIcon = createNode('icon', pauseNode);
        setSize(pauseIcon, ICON_SIZE, ICON_SIZE);
        this.pauseSprite = addSprite(pauseIcon, null);
        addButton(pauseNode, () => {
            this.handlers.onPause();
        }, { scaleOnPress: true });

        this.powerups = {
            hint: this.createPowerupButton('hint'),
            addTime: this.createPowerupButton('addTime'),
            assist: this.createPowerupButton('assist'),
        };
    }

    /** 绑定本关控制器；传 null 表示当前没有进行中的关卡 */
    bind(controller: LevelController | null): void {
        this.controller = controller;
        this.resetCombo();
        // 换关卡后强制重画一次道具状态：额度与是否可看广告都可能变了
        for (const id of POWERUP_ORDER) {
            delete this.lastPowerupStates[id];
        }
        this.refreshIcons();
        this.refreshPowerups(null);
    }

    /** 按 LevelController 推送的快照刷新计时、紧迫色、连击、道具额度与复活次数 */
    apply(snapshot: LevelSnapshot): void {
        this.timer.string = formatClock(snapshot.remaining);
        this.timer.color = snapshot.urgent ? THEME.color.wrong : THEME.color.textPrimary;
        this.applyCombo(snapshot.combo);
        this.progress.string = `${STRINGS.level_progress} ${snapshot.placedCount}/${snapshot.partTotal}`;
        this.refreshPowerups(snapshot);
    }

    /** 提示道具的 HUD 反馈：提示图标脉冲一下（槽位与零件高亮由玩法层负责） */
    flashHint(): void {
        const icon = this.powerups.hint.icon;
        Tween.stopAllByTarget(icon);
        tween(icon)
            .to(PULSE_DURATION, { scale: new Vec3(PULSE_SCALE, PULSE_SCALE, 1) })
            .to(PULSE_DURATION, { scale: new Vec3(1, 1, 1) })
            .start();
    }

    /**
     * 连击显示：0 连击整行隐藏；连击上涨时从放大状态弹回 1 倍做一次「弹入」，
     * 连击清零（放错）时直接隐藏，不做动画。
     */
    private applyCombo(combo: number): void {
        const previous = this.lastCombo;
        this.lastCombo = combo;
        const node = this.combo.node;
        Tween.stopAllByTarget(node);
        if (combo <= 0) {
            node.active = false;
            node.setScale(1, 1, 1);
            return;
        }
        this.combo.string = `${COMBO_LABEL_PREFIX}${combo}`;
        node.active = true;
        if (combo <= previous) {
            node.setScale(1, 1, 1);
            return;
        }
        node.setScale(COMBO_POP_FROM, COMBO_POP_FROM, 1);
        tween(node).to(COMBO_POP_DURATION, { scale: new Vec3(1, 1, 1) }).start();
    }

    /** 换关卡时清掉上一局的连击显示 */
    private resetCombo(): void {
        this.lastCombo = 0;
        Tween.stopAllByTarget(this.combo.node);
        this.combo.node.setScale(1, 1, 1);
        this.combo.node.active = false;
    }

    dispose(): void {
        this.controller = null;
        this.node.destroy();
    }

    /**
     * 三个道具按钮的外观与角标。
     * 状态是瞬时的：每次快照都重算；只有状态真正变化时才重画 Graphics 角标。
     * snapshot 为 null 表示还没绑关卡。
     */
    private refreshPowerups(snapshot: LevelSnapshot | null): void {
        for (const id of POWERUP_ORDER) {
            const button = this.powerups[id];
            const controller = this.controller;
            const state: PowerupEntryState =
                controller === null ? 'no_target' : controller.powerupState(id);
            const quota = snapshot === null ? 0 : Math.max(0, Math.floor(snapshot.powerups[id]));

            // 角标文案每次都写（额度会变），角标圆底只在状态变化时重画
            button.count.string = state === 'ad' ? STRINGS.powerup_ad_badge : String(quota);
            button.count.color = state === 'ad' ? THEME.color.panelDeep : THEME.color.bg;

            const changed = this.lastPowerupStates[id] !== state;
            if (!changed) {
                continue;
            }
            this.lastPowerupStates[id] = state;

            const dimmed = state === 'sold_out' || state === 'no_target';
            paintBadge(button.badgeMark, BADGE_SIZE, badgeColor(state));
            button.badge.active = state !== 'sold_out';

            // 按钮与图标的可用性
            setOpacity(button.node, dimmed ? DISABLED_POWERUP_OPACITY : 255);
            button.sprite.color = dimmed ? THEME.color.textDim : THEME.color.textPrimary;

            // sold_out：图标缩小上移，底部显示「已用完」
            const soldOut = state === 'sold_out';
            button.stateText.node.active = soldOut;
            button.icon.setScale(
                soldOut ? SOLD_OUT_ICON_SCALE : 1,
                soldOut ? SOLD_OUT_ICON_SCALE : 1,
                1,
            );
            button.icon.setPosition(0, soldOut ? SOLD_OUT_ICON_Y : 0, 0);
        }
    }

    private createPowerupButton(id: PowerupId): PowerupButton {
        const index = POWERUP_ORDER.indexOf(id);
        const node = createNode(`powerup_${id}`, this.node);
        setSize(node, BUTTON_SIZE, BUTTON_SIZE);
        place(node, POWERUP_FIRST_X + index * BUTTON_STEP, ROW_Y);
        addNineSliceSprite(
            node,
            services().assets.getSpriteFrame(UI_ASSET.btnSquare),
            UI_SQUARE_INSET,
        );

        const icon = createNode('icon', node);
        setSize(icon, ICON_SIZE, ICON_SIZE);
        const sprite = addSprite(icon, null);

        // sold_out 文案：贴在按钮下沿，替代角标
        const stateNode = createNode('state', node);
        const stateText = addLabel(stateNode, STRINGS.powerup_sold_out, {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: BUTTON_SIZE - THEME.spacing.xs,
            height: THEME.fontSize.tiny + THEME.spacing.xs,
        });
        setPos(stateNode, 0, -BUTTON_SIZE / 2 + THEME.spacing.md);
        stateNode.active = false;

        const badge = createNode('badge', node);
        setSize(badge, BADGE_SIZE, BADGE_SIZE);
        setPos(badge, BUTTON_SIZE / 2 - BADGE_SIZE / 2, -BUTTON_SIZE / 2 + BADGE_SIZE / 2);
        // 一个节点只能挂一个渲染组件：圆底与数字必须分在不同节点，数字在后 → 压在上面
        const badgeMarkNode = createNode('mark', badge);
        setSize(badgeMarkNode, BADGE_SIZE, BADGE_SIZE);
        const badgeMark = badgeMarkNode.addComponent(Graphics);
        paintBadge(badgeMark, BADGE_SIZE, THEME.color.accent);
        const countNode = createNode('count', badge);
        const count = addLabel(countNode, '0', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.bg,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: BADGE_SIZE,
            height: BADGE_SIZE,
        });

        addButton(node, () => {
            this.onPowerupClick(id);
        }, { scaleOnPress: true });

        return { node, icon, sprite, badge, badgeMark, count, stateText };
    }

    private onPowerupClick(id: PowerupId): void {
        const controller = this.controller;
        if (controller === null) {
            return;
        }
        // sold_out / no_target 时 use() 内部直接返回：不发广告、不消耗、不弹提示
        controller.usePowerup(id);
    }

    /** 图标在启动预加载之后才可取，绑定关卡时统一赋值一次 */
    private refreshIcons(): void {
        const assets = services().assets;
        for (const id of POWERUP_ORDER) {
            this.powerups[id].sprite.spriteFrame = assets.getSpriteFrame(POWERUP_ICON[id]);
        }
        this.pauseSprite.spriteFrame = assets.getSpriteFrame(UI_ASSET.iconPause);
    }
}
