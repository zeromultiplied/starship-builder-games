/**
 * 槽位节点（scripts/game/SlotNode.ts）
 *
 * 一个槽位 = 一个挂载在 board 下的普通节点，内含四层子节点：
 *   frame 底框（常显）/ mask 剪影（已停用，保留兼容）/ wrong 红色描边 / hint 提示描边
 * 框的大小由 SlotDef 的 hitW / hitH 决定，而 hitW / hitH 在 ship.ts 里由零件尺寸推导，
 * 所以框只透出「尺寸线索」，不再显示零件剪影：玩家要靠框装不装得下零件来推理。
 * 被放进槽位的零件由 DragController 挂到本节点下并置顶，零件始终盖在框之上。
 *
 * 槽位三种状态：empty 空、wrong 错误占用（红色描边）、locked 完成锁定。
 */

import { Color, isValid, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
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
/** 底框描边线宽 */
const FRAME_STROKE_WIDTH = 2;
/** 错误描边与提示描边的线宽 */
const ACCENT_STROKE_WIDTH = 4;
/** 底框填充的不透明度（0-255） */
const FRAME_FILL_OPACITY = 150;
/** 四角定位括号的长度与内缩距离 */
const FRAME_CORNER_LENGTH = 14;
const FRAME_CORNER_INSET = 5;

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
        const frameGraphics = addRoundedRect(
            frame,
            def.hitW,
            def.hitH,
            THEME.radius.slot,
            THEME.color.panel,
            {
                opacity: FRAME_FILL_OPACITY,
                strokeColor: THEME.color.textSecondary,
                strokeWidth: FRAME_STROKE_WIDTH,
            },
        );
        // 四角定位括号：让空槽看起来像装配板上的接口，而不是一个灰方块
        frameGraphics.strokeColor = new Color(63, 214, 224, 120);
        frameGraphics.lineWidth = 2;
        const cornerX = def.hitW / 2 - FRAME_CORNER_INSET;
        const cornerY = def.hitH / 2 - FRAME_CORNER_INSET;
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

        // 中心一个极小的菱形，暗示“这里是插座”
        frameGraphics.fillColor = new Color(63, 214, 224, 46);
        frameGraphics.moveTo(0, 4);
        frameGraphics.lineTo(4, 0);
        frameGraphics.lineTo(0, -4);
        frameGraphics.lineTo(-4, 0);
        frameGraphics.close();
        frameGraphics.fill();

        // 剪影只在关卡显式开启时才创建。8 关全部关闭后如果还无条件建节点，
        // 会把剪影贴图整张拉进显存（256×256 解码后约 256KB/张），而它根本不显示。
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
