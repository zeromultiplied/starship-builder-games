/**
 * 关卡 HUD（scripts/ui/GameHud.ts）
 *
 * 顶部计时（紧迫时变警示色）+ 四个道具按钮（显示剩余额度）+ 暂停按钮，
 * 装配板上沿与 HUD 之间的空档放连击计数（「连击 ×N」，连击上涨时缩放弹入）。
 * 道具点击直接调 LevelController.usePowerup；暂停回调由 GameView 传入。
 * HUD 只占 THEME.hud 区域与连击那一行，不会遮挡装配板与托盘。
 * 界面上不出现「该把哪个零件放到哪」的引导，全部靠槽位框的大小推理。
 */

import {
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
import { THEME } from './theme';
import {
    addButton,
    addLabel,
    addNineSliceSprite,
    addRoundedRect,
    addSprite,
    createNode,
    setPos,
    setSize,
} from './UIKit';
import { createFullScreen, formatClock, place, UI_ASSET, UI_SQUARE_INSET } from './ViewRouter';

const POWERUP_ORDER: readonly PowerupId[] = ['hint', 'addTime', 'assist', 'skip'];

const POWERUP_ICON: Record<PowerupId, string> = {
    hint: UI_ASSET.iconHint,
    addTime: UI_ASSET.iconAddTime,
    assist: UI_ASSET.iconAssist,
    skip: UI_ASSET.iconSkip,
};

const ROW_Y = THEME.hud.y;
const BUTTON_SIZE = THEME.hud.height - THEME.spacing.md * 2;
const ICON_SIZE = BUTTON_SIZE - THEME.spacing.xs * 2;
const BADGE_SIZE = THEME.spacing.md;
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
const REVIVE_HEIGHT = THEME.fontSize.tiny;
const REVIVE_Y = ROW_Y - TIMER_HEIGHT / 2 - THEME.spacing.xs - REVIVE_HEIGHT / 2;
const PULSE_SCALE = 1.25;
const PULSE_DURATION = TUNING.snapDuration;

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
    readonly sprite: Sprite;
    readonly count: Label;
}

export class GameHud {
    readonly node: Node;

    private readonly handlers: HudHandlers;
    private readonly timer: Label;
    private readonly revive: Label;
    private readonly combo: Label;
    private readonly pauseSprite: Sprite;
    private readonly powerups: Record<PowerupId, PowerupButton>;

    private controller: LevelController | null = null;
    /** 上一次显示的连击数：用来判断连击是否上涨，从而决定要不要弹一下 */
    private lastCombo = 0;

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
        place(clock, TIMER_X - 66, ROW_Y + 2);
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

        const reviveNode = createNode('revive', root);
        this.revive = addLabel(reviveNode, '', {
            fontSize: THEME.fontSize.tiny,
            color: THEME.color.textSecondary,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: TIMER_WIDTH,
            height: REVIVE_HEIGHT,
        });
        place(reviveNode, TIMER_X, REVIVE_Y);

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
            skip: this.createPowerupButton('skip'),
        };
    }

    /** 绑定本关控制器；传 null 表示当前没有进行中的关卡 */
    bind(controller: LevelController | null): void {
        this.controller = controller;
        this.resetCombo();
        this.refreshIcons();
    }

    /** 按 LevelController 推送的快照刷新计时、紧迫色、连击、道具额度与复活次数 */
    apply(snapshot: LevelSnapshot): void {
        this.timer.string = formatClock(snapshot.remaining);
        this.timer.color = snapshot.urgent ? THEME.color.wrong : THEME.color.textPrimary;
        this.applyCombo(snapshot.combo);

        for (const id of POWERUP_ORDER) {
            this.powerups[id].count.string = String(Math.max(0, Math.floor(snapshot.powerups[id])));
        }
        this.revive.string = `${STRINGS.powerup_revive} ×${Math.max(0, Math.floor(snapshot.reviveLeft))}`;
    }

    /** 提示道具的 HUD 反馈：提示图标脉冲一下（槽位与零件高亮由玩法层负责） */
    flashHint(): void {
        const icon = this.powerups.hint.sprite.node;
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

        const badge = createNode('badge', node);
        setSize(badge, BADGE_SIZE, BADGE_SIZE);
        setPos(badge, BUTTON_SIZE / 2 - BADGE_SIZE / 2, -BUTTON_SIZE / 2 + BADGE_SIZE / 2);
        addRoundedRect(badge, BADGE_SIZE, BADGE_SIZE, BADGE_SIZE / 2, THEME.color.accent);
        const count = addLabel(badge, '0', {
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

        return { node, sprite, count };
    }

    private onPowerupClick(id: PowerupId): void {
        const controller = this.controller;
        if (controller === null) {
            return;
        }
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
