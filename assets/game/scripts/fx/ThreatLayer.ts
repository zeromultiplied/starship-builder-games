/**
 * 威胁层（scripts/fx/ThreatLayer.ts）
 *
 * 叠在关卡背景与装配板之间的一层压迫感演出：
 *   - 外星生物剪影随进度从画面两侧探出，越接近时限探得越多；
 *   - 暗角随剩余时间收紧、变红；
 *   - 进入紧迫状态时闪烁「暗潮逼近」警告，并播放一次低频威胁音效。
 *
 * 本层只读快照，不改玩法状态；创建在 GameView 里、位于背景之后装配板之前。
 */

import {
    HorizontalTextAlignment,
    isValid,
    Node,
    Tween,
    tween,
    UIOpacity,
    VerticalTextAlignment,
} from 'cc';
import { services } from '../core/Services';
import { STRINGS } from '../config/strings';
import { THEME } from '../ui/theme';
import { addLabel, addSprite, createNode, setSize } from '../ui/UIKit';
import { createFullScreen, place, UI_ASSET } from '../ui/ViewRouter';

/** 外星生物贴图的显示边长 */
const ALIEN_SIZE = 210;
/** 完全躲起来时的 x（屏幕外） */
const ALIEN_HIDE_X = 400;
/** 探到头时的 x（露出大半个身子） */
const ALIEN_PEEK_X = 232;
/** 左右两只的纵向位置 */
const ALIEN_Y = 640;
const ALIEN_Y_OFFSET = 90;
/** 生物不透明度下限 / 上限（0-255） */
const ALIEN_MIN_OPACITY = 90;
const ALIEN_MAX_OPACITY = 230;
/** 暗角不透明度下限 / 上限（0-255） */
const VIGNETTE_MIN_OPACITY = 40;
const VIGNETTE_MAX_OPACITY = 200;
/** 警告文字的位置与闪烁周期（放在装配板上沿与 HUD 之间，避开连击行） */
const WARNING_Y = 776;
const WARNING_HEIGHT = THEME.fontSize.heading + THEME.spacing.xs;
const WARNING_BLINK = 0.42;
const WARNING_MIN_OPACITY = 70;
/** 紧迫阈值：剩余秒数低于它算紧迫（与 TUNING.urgentThreshold 同口径，由快照传入） */

export interface ThreatSnapshot {
    remaining: number;
    timeLimit: number;
    urgent: boolean;
}

export class ThreatLayer {
    readonly node: Node;

    private readonly alienLeft: Node;
    private readonly alienRight: Node;
    private readonly alienLeftOpacity: UIOpacity;
    private readonly alienRightOpacity: UIOpacity;
    private readonly vignetteOpacity: UIOpacity;
    private readonly warning: Node;
    private readonly warningOpacity: UIOpacity;
    /** 威胁音效每关只播一次 */
    private threatPlayed = false;
    private disposed = false;

    constructor(parent: Node) {
        const root = createFullScreen('ThreatLayer', parent);
        this.node = root;

        // 暗角：整屏一张，透明度随进度变化
        const vignetteNode = createFullScreen('vignette', root);
        const vignetteSprite = addSprite(
            vignetteNode,
            services().assets.getSpriteFrame(UI_ASSET.threatVignette),
        );
        vignetteSprite.color = THEME.color.wrong;
        this.vignetteOpacity = vignetteNode.addComponent(UIOpacity);
        this.vignetteOpacity.opacity = VIGNETTE_MIN_OPACITY;

        // 左右各一只外星生物，右边那只水平翻转，看起来像两面包抄
        const left = createNode('alienLeft', root);
        setSize(left, ALIEN_SIZE, ALIEN_SIZE);
        place(left, ALIEN_HIDE_X, ALIEN_Y);
        addSprite(left, services().assets.getSpriteFrame(UI_ASSET.threatAlien));
        this.alienLeftOpacity = left.addComponent(UIOpacity);
        this.alienLeftOpacity.opacity = ALIEN_MIN_OPACITY;
        this.alienLeft = left;

        const right = createNode('alienRight', root);
        setSize(right, ALIEN_SIZE, ALIEN_SIZE);
        place(right, -ALIEN_HIDE_X, ALIEN_Y + ALIEN_Y_OFFSET);
        addSprite(right, services().assets.getSpriteFrame(UI_ASSET.threatAlien));
        right.setScale(-1, 1, 1);
        this.alienRightOpacity = right.addComponent(UIOpacity);
        this.alienRightOpacity.opacity = ALIEN_MIN_OPACITY;
        this.alienRight = right;

        // 警告文字：紧迫时才出现
        const warningNode = createNode('warning', root);
        this.warning = warningNode;
        addLabel(warningNode, STRINGS.threat_warning, {
            fontSize: THEME.fontSize.heading,
            color: THEME.color.wrong,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: THEME.design.width,
            height: WARNING_HEIGHT,
        });
        place(warningNode, THEME.design.width / 2, WARNING_Y);
        this.warningOpacity = warningNode.addComponent(UIOpacity);
        this.warningOpacity.opacity = 255;
        warningNode.active = false;
    }

    /** 按关卡快照推进威胁演出；threat 为本关固定强度（0~1） */
    update(snapshot: ThreatSnapshot, threat: number): void {
        if (this.disposed || !isValid(this.node)) {
            return;
        }
        const timeLimit = Math.max(1, snapshot.timeLimit);
        const progress = Math.min(1, Math.max(0, 1 - snapshot.remaining / timeLimit));
        const intensity = Math.min(1, Math.max(0, threat));

        // 剩余时间越少，生物探得越出来；威胁强度高的章节整体更靠前
        const revealed = Math.min(1, progress * 0.75 + intensity * 0.35 + (snapshot.urgent ? 0.25 : 0));
        const leftX = ALIEN_HIDE_X + (ALIEN_PEEK_X - ALIEN_HIDE_X) * revealed;
        const rightX = -leftX;
        this.alienLeft.setPosition(leftX, ALIEN_Y, 0);
        this.alienRight.setPosition(rightX, ALIEN_Y + ALIEN_Y_OFFSET, 0);

        const alienOpacity = Math.round(
            ALIEN_MIN_OPACITY + (ALIEN_MAX_OPACITY - ALIEN_MIN_OPACITY) * revealed,
        );
        this.alienLeftOpacity.opacity = alienOpacity;
        this.alienRightOpacity.opacity = alienOpacity;

        // 暗角：进度 + 强度 + 紧迫共同决定深度
        const vignette = Math.min(
            VIGNETTE_MAX_OPACITY,
            Math.round(
                VIGNETTE_MIN_OPACITY +
                    (VIGNETTE_MAX_OPACITY - VIGNETTE_MIN_OPACITY) *
                        Math.min(1, progress * 0.7 + intensity * 0.3 + (snapshot.urgent ? 0.25 : 0)),
            ),
        );
        this.vignetteOpacity.opacity = vignette;

        this.applyUrgent(snapshot.urgent);
    }

    /** 紧迫状态：警告文字闪烁 + 只播一次的威胁音效 */
    private applyUrgent(urgent: boolean): void {
        if (urgent === this.warning.active) {
            return;
        }
        Tween.stopAllByTarget(this.warningOpacity);
        if (urgent) {
            this.warning.active = true;
            this.warningOpacity.opacity = 255;
            tween(this.warningOpacity)
                .to(WARNING_BLINK, { opacity: WARNING_MIN_OPACITY })
                .to(WARNING_BLINK, { opacity: 255 })
                .union()
                .repeatForever()
                .start();
            if (!this.threatPlayed) {
                this.threatPlayed = true;
                services().audio.playSfx('threat');
            }
        } else {
            this.warning.active = false;
            this.warningOpacity.opacity = 255;
        }
    }

    /** 重开关卡：回到初始压迫强度 */
    reset(): void {
        if (this.disposed) {
            return;
        }
        this.threatPlayed = false;
        Tween.stopAllByTarget(this.warningOpacity);
        this.warning.active = false;
        this.warningOpacity.opacity = 255;
        this.alienLeft.setPosition(ALIEN_HIDE_X, ALIEN_Y, 0);
        this.alienRight.setPosition(-ALIEN_HIDE_X, ALIEN_Y + ALIEN_Y_OFFSET, 0);
        this.alienLeftOpacity.opacity = ALIEN_MIN_OPACITY;
        this.alienRightOpacity.opacity = ALIEN_MIN_OPACITY;
        this.vignetteOpacity.opacity = VIGNETTE_MIN_OPACITY;
    }

    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        if (isValid(this.node)) {
            Tween.stopAllByTarget(this.warningOpacity);
            this.node.destroy();
        }
    }
}
