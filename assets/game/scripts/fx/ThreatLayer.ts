/**
 * 外星生物逼近层（scripts/fx/ThreatLayer.ts）
 *
 * 关卡背景之上、装配板之下的一层氛围演出：
 *   - 随时间推移，左右两侧的暗潮兽从屏幕外逼近；
 *   - 红色暗角随剩余时间减少而加深，紧迫时脉冲；
 *   - 进度过半后出现「暗潮逼近」警示字。
 *
 * 不依赖 update：LevelController 每秒推送 snapshot，本类按目标值做短补间。
 * 层级顺序由 GameView 保证（创建在背景之后、装配板之前）。
 */

import {
    Color,
    HorizontalTextAlignment,
    Node,
    Tween,
    tween,
    UIOpacity,
    Vec3,
    VerticalTextAlignment,
} from 'cc';
import { services } from '../core/Services';
import { THEME } from '../ui/theme';
import { addLabel, addSprite, createNode, setSize } from '../ui/UIKit';
import { createFullScreen, place, UI_ASSET } from '../ui/ViewRouter';

/** 兽影显示尺寸（原图 4:3） */
const ALIEN_WIDTH = 320;
const ALIEN_HEIGHT = 240;
/** 兽影初始/逼近后的设计稿坐标 */
const ALIEN_LEFT_FAR = -110;
const ALIEN_LEFT_NEAR = 92;
const ALIEN_RIGHT_FAR = 750;
const ALIEN_RIGHT_NEAR = 548;
const ALIEN_Y_FAR = 220;
const ALIEN_Y_NEAR = 300;
/** 出现进度阈值（还会被关卡威胁强度提前） */
const SHOW_PROGRESS = 0.48;
/** 警示字位置与字号：落在 HUD 下沿与装配板上沿之间的空档 */
const WARN_Y = 840;
const WARN_WIDTH = 260;
const WARN_HEIGHT = 26;
/** 补间时长 */
const SNAP = 0.7;
/** 警示字闪烁半周期 */
const WARN_BLINK = 0.55;

const WARN_COLOR = new Color(255, 90, 110, 255);

export class ThreatLayer {
    readonly node: Node;

    private readonly left: Node;
    private readonly right: Node;
    private readonly leftOpacity: UIOpacity;
    private readonly rightOpacity: UIOpacity;
    private readonly vignetteOpacity: UIOpacity;
    private readonly warn: Node;
    private readonly warnOpacity: UIOpacity;
    private warnActive = false;
    private lastUrgent = false;

    constructor(parent: Node) {
        const root = createFullScreen('ThreatLayer', parent);
        this.node = root;

        const vignetteNode = createFullScreen('vignette', root);
        addSprite(vignetteNode, services().assets.getSpriteFrame(UI_ASSET.threatVignette));
        this.vignetteOpacity = vignetteNode.addComponent(UIOpacity);
        this.vignetteOpacity.opacity = 0;

        const leftNode = createNode('alienLeft', root);
        setSize(leftNode, ALIEN_WIDTH, ALIEN_HEIGHT);
        addSprite(leftNode, services().assets.getSpriteFrame(UI_ASSET.threatAlien));
        place(leftNode, ALIEN_LEFT_FAR, ALIEN_Y_FAR);
        this.left = leftNode;
        this.leftOpacity = leftNode.addComponent(UIOpacity);
        this.leftOpacity.opacity = 0;

        const rightNode = createNode('alienRight', root);
        setSize(rightNode, ALIEN_WIDTH, ALIEN_HEIGHT);
        addSprite(rightNode, services().assets.getSpriteFrame(UI_ASSET.threatAlien));
        rightNode.setScale(-1, 1, 1);
        place(rightNode, ALIEN_RIGHT_FAR, ALIEN_Y_FAR);
        this.right = rightNode;
        this.rightOpacity = rightNode.addComponent(UIOpacity);
        this.rightOpacity.opacity = 0;

        const warnNode = createNode('threatWarn', root);
        setSize(warnNode, WARN_WIDTH, WARN_HEIGHT);
        place(warnNode, THEME.design.width / 2, WARN_Y);
        addLabel(warnNode, '暗潮逼近', {
            fontSize: THEME.fontSize.caption,
            color: WARN_COLOR,
            bold: true,
            hAlign: HorizontalTextAlignment.CENTER,
            vAlign: VerticalTextAlignment.CENTER,
            width: WARN_WIDTH,
            height: WARN_HEIGHT,
        });
        this.warn = warnNode;
        this.warnOpacity = warnNode.addComponent(UIOpacity);
        this.warn.active = false;
    }

    /**
     * 按剩余时间刷新压迫感。
     * intensity 为关卡威胁强度（0.3~1），会提前兽影出现并加深暗角。
     */
    apply(remaining: number, timeLimit: number, urgent: boolean, intensity: number): void {
        const safeLimit = Math.max(1, timeLimit);
        const progress = Math.min(1, Math.max(0, 1 - remaining / safeLimit));
        const threat = Math.min(1, Math.max(0, intensity));
        const showAt = SHOW_PROGRESS - threat * 0.16;
        const show = progress >= showAt;
        const approach = show ? Math.min(1, (progress - showAt) / Math.max(0.01, 1 - showAt)) : 0;

        const leftX = ALIEN_LEFT_FAR + (ALIEN_LEFT_NEAR - ALIEN_LEFT_FAR) * approach;
        const rightX = ALIEN_RIGHT_FAR + (ALIEN_RIGHT_NEAR - ALIEN_RIGHT_FAR) * approach;
        const y = ALIEN_Y_FAR + (ALIEN_Y_NEAR - ALIEN_Y_FAR) * approach;
        const alienOpacity = show ? Math.round((110 + 90 * approach) * (0.55 + 0.45 * threat)) : 0;

        this.move(this.left, this.leftOpacity, leftX, y, alienOpacity);
        this.move(this.right, this.rightOpacity, rightX, y, alienOpacity);

        const vignetteTarget = show
            ? Math.round(18 + 52 * progress + (urgent ? 38 : 0))
            : Math.round(progress * 22);
        Tween.stopAllByTarget(this.vignetteOpacity);
        tween(this.vignetteOpacity).to(SNAP, { opacity: Math.min(150, vignetteTarget) }).start();

        const warnVisible = progress >= showAt + 0.12;
        if (warnVisible !== this.warnActive) {
            this.warnActive = warnVisible;
            this.warn.active = warnVisible;
            if (warnVisible) {
                this.startWarnBlink();
            } else {
                Tween.stopAllByTarget(this.warnOpacity);
            }
        }

        if (urgent && !this.lastUrgent) {
            this.pulseUrgent();
        }
        this.lastUrgent = urgent;
    }

    reset(): void {
        Tween.stopAllByTarget(this.node);
        Tween.stopAllByTarget(this.left);
        Tween.stopAllByTarget(this.right);
        Tween.stopAllByTarget(this.leftOpacity);
        Tween.stopAllByTarget(this.rightOpacity);
        Tween.stopAllByTarget(this.vignetteOpacity);
        Tween.stopAllByTarget(this.warnOpacity);
        this.node.setScale(1, 1, 1);
        this.leftOpacity.opacity = 0;
        this.rightOpacity.opacity = 0;
        this.vignetteOpacity.opacity = 0;
        this.warn.active = false;
        this.warnActive = false;
        this.lastUrgent = false;
        place(this.left, ALIEN_LEFT_FAR, ALIEN_Y_FAR);
        place(this.right, ALIEN_RIGHT_FAR, ALIEN_Y_FAR);
    }

    dispose(): void {
        this.reset();
        this.node.destroy();
    }

    private move(
        node: Node,
        opacity: UIOpacity,
        x: number,
        y: number,
        value: number,
    ): void {
        Tween.stopAllByTarget(node);
        Tween.stopAllByTarget(opacity);
        const x0 = x - THEME.design.width / 2;
        const y0 = y - THEME.design.height / 2;
        tween(node)
            .to(SNAP, { position: new Vec3(x0, y0, 0) }, { easing: 'sineOut' })
            .start();
        tween(opacity).to(SNAP, { opacity: value }).start();
    }

    private startWarnBlink(): void {
        Tween.stopAllByTarget(this.warnOpacity);
        this.warnOpacity.opacity = 255;
        tween(this.warnOpacity)
            .to(WARN_BLINK, { opacity: 110 })
            .to(WARN_BLINK, { opacity: 255 })
            .union()
            .repeatForever()
            .start();
    }

    private pulseUrgent(): void {
        const node = this.node;
        Tween.stopAllByTarget(node);
        node.setScale(1, 1, 1);
        tween(node)
            .to(0.12, { scale: new Vec3(1.015, 1.015, 1) })
            .to(0.18, { scale: new Vec3(1, 1, 1) })
            .start();
    }
}
