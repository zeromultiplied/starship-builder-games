/**
 * 槽位节点（scripts/game/SlotNode.ts）
 *
 * 一个槽位 = 一个挂载在 board 下的普通节点，内含四层子节点：
 *   frame 定位括号（无底色）/ mask 剪影（已停用，保留兼容）/ wrong 红色描边 / hint 提示描边
 * 框的大小由 SlotDef 的 hitW / hitH 决定，而 hitW / hitH 在 levelgen 里由零件尺寸推导。
 *
 * 视觉上不再画黑底方块：只保留极淡的整框线与四角定位括号，
 * 玩家看到的是装配板本身，槽位框退成一层“接口标记”，难度更高也更干净。
 *
 * 槽位三种状态：empty 空、wrong 错误占用（红色描边）、locked 完成锁定。
 */

import { Color, Graphics, isValid, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import { PARTS, partMaskPath } from '../config/parts';
import { SlotDef } from '../config/ship';
import { services } from '../core/Services';
import { THEME } from '../ui/theme';
import { addRoundedRect, addSprite, createNode, setPos, setSize } from '../ui/UIKit';

export type SlotState = 'empty' | 'wrong' | 'locked';

/** UIOpacity 的取值上限（0-255） */
const OPACITY_MAX = 255;
/** 提示高亮闪烁的半周期（秒） */
const HINT_BLINK_INTERVAL = 0.3;
/** 提示高亮闪烁到最暗时的不透明度（0-255） */
const HINT_BLINK_MIN_OPACITY = 70;
/** 整框细线的线宽与透明度（0-255） */
const FRAME_LINE_WIDTH = 1;
const FRAME_LINE_OPACITY = 38;
/** 四角括号的长度、内缩距离、线宽与透明度 */
const FRAME_CORNER_LENGTH = 13;
const FRAME_CORNER_INSET = 4;
const FRAME_CORNER_WIDTH = 2;
const FRAME_CORNER_OPACITY = 150;
/** 错误描边与提示描边的线宽 */
const ACCENT_STROKE_WIDTH = 4;
/** 中心定位菱形的透明度 */
const FRAME_MARK_OPACITY = 34;

/** 只描边不填充用的全透明色 */
const TRANSPARENT = new Color(0, 0, 0, 0);

export class SlotNode {
    readonly def: SlotDef;
    readonly node: Node;

    private state: SlotState = 'empty';
    private readonly maskNode: Node | null;
    private readonly wrongNode: Node;
    private readonly hintNode: Node;
    private disposed = false;

    constructor(parent: Node, def: SlotDef, showMask: boolean, maskOpacity: number) {
        this.def = def;

        const node = createNode(def.id, parent);
        setPos(node, def.x, def.y);
        setSize(node, def.hitW, def.hitH);
        this.node = node;

        const frame = createNode('frame', node);
        setSize(frame, def.hitW, def.hitH);
        const frameGraphics = frame.addComponent(Graphics);
        const halfW = def.hitW / 2;
        const halfH = def.hitH / 2;

        // 整框只留一条极淡的线：不再有黑色底块，装配板本身透出来
        frameGraphics.strokeColor = new Color(63, 214, 224, FRAME_LINE_OPACITY);
        frameGraphics.lineWidth = FRAME_LINE_WIDTH;
        frameGraphics.roundRect(-halfW, -halfH, def.hitW, def.hitH, THEME.radius.slot);
        frameGraphics.stroke();

        // 四角定位括号：让空槽看起来像装配板上的接口，而不是一个灰方块
        frameGraphics.strokeColor = new Color(63, 214, 224, FRAME_CORNER_OPACITY);
        frameGraphics.lineWidth = FRAME_CORNER_WIDTH;
        const cornerX = halfW - FRAME_CORNER_INSET;
        const cornerY = halfH - FRAME_CORNER_INSET;
        const arm = Math.min(FRAME_CORNER_LENGTH, Math.min(def.hitW, def.hitH) / 4);
        for (const sx of [-1, 1]) {
            for (const sy of [-1, 1]) {
                frameGraphics.moveTo(sx * cornerX, sy * cornerY);
                frameGraphics.lineTo(sx * (cornerX - arm), sy * cornerY);
                frameGraphics.moveTo(sx * cornerX, sy * cornerY);
                frameGraphics.lineTo(sx * cornerX, sy * (cornerY - arm));
            }
        }
        frameGraphics.stroke();

        // 中心一个很小的菱形，暗示“这里是插座”
        frameGraphics.fillColor = new Color(63, 214, 224, FRAME_MARK_OPACITY);
        frameGraphics.moveTo(0, 3.5);
        frameGraphics.lineTo(3.5, 0);
        frameGraphics.lineTo(0, -3.5);
        frameGraphics.lineTo(-3.5, 0);
        frameGraphics.close();
        frameGraphics.fill();

        // 剪影只在关卡显式开启时才创建。当前所有关卡都关闭 showMask，
        // 如果还无条件建节点，会把剪影贴图整张拉进显存（256×256 解码后约 256KB/张）。
        const wantMask = showMask && maskOpacity > 0;
        if (wantMask) {
            const partDef = PARTS[def.partId];
            const maskSize = partDef !== undefined ? partDef.size : Math.min(def.hitW, def.hitH);
            const mask = createNode('mask', node);
            setSize(mask, maskSize, maskSize);
            addSprite(mask, services().assets.getSpriteFrame(partMaskPath(def.partId)), {
                color: THEME.color.primary,
                opacity: Math.round(Math.min(1, Math.max(0, maskOpacity)) * OPACITY_MAX),
            });
            this.maskNode = mask;
        } else {
            this.maskNode = null;
        }

        const wrong = createNode('wrong', node);
        addRoundedRect(wrong, def.hitW, def.hitH, THEME.radius.slot, TRANSPARENT, {
            strokeColor: THEME.color.wrong,
            strokeWidth: ACCENT_STROKE_WIDTH,
        });
        wrong.active = false;
        this.wrongNode = wrong;

        const hint = createNode('hint', node);
        addRoundedRect(hint, def.hitW, def.hitH, THEME.radius.slot, TRANSPARENT, {
            strokeColor: THEME.color.accent,
            strokeWidth: ACCENT_STROKE_WIDTH,
        });
        hint.active = false;
        this.hintNode = hint;
    }

    getState(): SlotState {
        return this.state;
    }

    isLocked(): boolean {
        return this.state === 'locked';
    }

    /** 错误占用时显示红色描边；已锁定的槽位不再变化 */
    setWrong(value: boolean): void {
        if (this.disposed || this.state === 'locked') {
            return;
        }
        this.state = value ? 'wrong' : 'empty';
        if (isValid(this.wrongNode)) {
            this.wrongNode.active = value;
        }
    }

    /** 短暂亮一下红色描边：零件弹回托盘（不在槽位里）时也要有「放错了」的视觉反馈 */
    flashWrong(duration: number): void {
        if (this.disposed || this.state === 'locked' || !isValid(this.wrongNode)) {
            return;
        }
        Tween.stopAllByTarget(this.wrongNode);
        this.setWrong(true);
        tween(this.wrongNode)
            .delay(duration)
            .call(() => {
                this.setWrong(false);
            })
            .start();
    }

    /** 零件正确锁定：隐藏剪影（若开启过）与错误描边，进入完成锁定状态 */
    lock(): void {
        if (this.disposed) {
            return;
        }
        this.state = 'locked';
        this.stopHighlight();
        if (isValid(this.wrongNode)) {
            this.wrongNode.active = false;
        }
        if (isValid(this.maskNode)) {
            this.maskNode.active = false;
        }
    }

    /** 命中判定：pointInBoard 为 board 局部坐标，命中范围就是框本身（= 零件尺寸 × 容差） */
    contains(pointInBoard: Readonly<Vec3>): boolean {
        const dx = Math.abs(pointInBoard.x - this.def.x);
        const dy = Math.abs(pointInBoard.y - this.def.y);
        return dx <= this.def.hitW / 2 && dy <= this.def.hitH / 2;
    }

    /** 提示高亮：描边闪烁 duration 秒后自动熄灭 */
    highlight(duration: number): void {
        if (this.disposed || !isValid(this.hintNode)) {
            return;
        }
        this.stopHighlight();
        const opacity = this.hintNode.getComponent(UIOpacity);
        if (opacity === null) {
            return;
        }
        this.hintNode.active = true;
        opacity.opacity = OPACITY_MAX;
        tween(opacity)
            .to(HINT_BLINK_INTERVAL, { opacity: HINT_BLINK_MIN_OPACITY })
            .to(HINT_BLINK_INTERVAL, { opacity: OPACITY_MAX })
            .union()
            .repeatForever()
            .start();
        tween(this.hintNode)
            .delay(duration)
            .call(() => {
                this.stopHighlight();
            })
            .start();
    }

    stopHighlight(): void {
        const opacity = this.hintNode.getComponent(UIOpacity);
        if (opacity !== null) {
            Tween.stopAllByTarget(opacity);
        }
        if (isValid(this.hintNode)) {
            Tween.stopAllByTarget(this.hintNode);
            this.hintNode.active = false;
        }
    }

    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        if (isValid(this.node)) {
            Tween.stopAllByTarget(this.node);
            this.node.destroy();
        }
    }
}
