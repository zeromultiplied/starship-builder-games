/**
 * 零件（scripts/game/PartItem.ts）
 *
 * 一个零件 = 一个根节点（只负责命中区与拖动）+ 三层子节点：
 *   image 零件贴图 / flash 正确锁定的绿色闪光 / hint 提示高亮描边
 * 触摸监听由 DragController 注册在根节点上；已锁定的零件不响应任何拖动。
 *
 * 状态：tray 托盘态、dragging 拖拽态、placed 已放置（错误）、locked 已锁定（正确）。
 */

import { isValid, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import { PARTS, partSpritePath } from '../config/parts';
import { TUNING } from '../config/tuning';
import { services } from '../core/Services';
import { THEME } from '../ui/theme';
import { addRoundedRect, addSprite, createNode, setSize } from '../ui/UIKit';

export type PartState = 'tray' | 'dragging' | 'placed' | 'locked';

/** UIOpacity 的取值上限（0-255） */
const OPACITY_MAX = 255;
/** 正确锁定绿色闪光的起始不透明度（0-255） */
const FLASH_START_OPACITY = 170;
/** 提示高亮闪烁的半周期（秒） */
const HINT_BLINK_INTERVAL = 0.3;
/** 提示高亮闪烁到最暗时的不透明度（0-255） */
const HINT_BLINK_MIN_OPACITY = 70;
/** 提示描边线宽 */
const HINT_STROKE_WIDTH = 4;
/** 错误抖动的左右偏移（像素） */
const SHAKE_OFFSET = 10;
/** 错误抖动的往返段数，总时长 = TUNING.wrongShakeDuration */
const SHAKE_STEPS = 5;

export class PartItem {
    readonly partId: string;
    readonly node: Node;

    private state: PartState = 'tray';
    /** 当前所在槽位 id；托盘态与拖拽态沿用拿起前的值 */
    private slotId: string | null = null;
    /** 在托盘里的位置序号 */
    private trayIndex: number;
    private readonly flashNode: Node;
    private readonly hintNode: Node;
    private disposed = false;

    constructor(partId: string, trayIndex: number) {
        const def = PARTS[partId];
        if (def === undefined) {
            throw new Error(`[PartItem] 未知零件 id：${partId}`);
        }

        this.partId = partId;
        this.trayIndex = trayIndex;

        const node = createNode(`part_${partId}`);
        // 命中区只放大到「触控下限」为止：小件补齐到 72，大件（>=72）保持原尺寸外扩。
        // 托盘里零件本来就重叠摆放，无脑 1.35 倍会让上层零件的不可见外扩边盖住下层零件的
        // 可见区域，玩家看着 A 却抓起 B（M-12）。
        const hit = Math.max(
            def.size,
            Math.min(THEME.touch.min, def.size * THEME.touch.partHitScale),
        );
        setSize(node, hit, hit);
        const image = createNode('image', node);
        setSize(image, def.size, def.size);
        addSprite(image, services().assets.getSpriteFrame(partSpritePath(partId)));
        this.node = node;

        const flash = createNode('flash', node);
        addRoundedRect(flash, def.size, def.size, THEME.radius.slot, THEME.color.correct, {
            opacity: 0,
        });
        flash.active = false;
        this.flashNode = flash;

        const hint = createNode('hint', node);
        addRoundedRect(hint, def.size, def.size, THEME.radius.slot, THEME.color.clear, {
            strokeColor: THEME.color.accent,
            strokeWidth: HINT_STROKE_WIDTH,
        });
        hint.active = false;
        this.hintNode = hint;
    }

    getState(): PartState {
        return this.state;
    }

    getSlotId(): string | null {
        return this.slotId;
    }

    getTrayIndex(): number {
        return this.trayIndex;
    }

    setTrayIndex(index: number): void {
        this.trayIndex = index;
    }

    /** 已锁定的零件不响应任何拖动 */
    isDraggable(): boolean {
        return this.state !== 'locked';
    }

    markDragging(): void {
        this.state = 'dragging';
    }

    markTray(): void {
        this.state = 'tray';
        this.slotId = null;
    }

    markPlaced(slotId: string): void {
        this.state = 'placed';
        this.slotId = slotId;
    }

    markLocked(slotId: string): void {
        this.state = 'locked';
        this.slotId = slotId;
    }

    /** 归位到 target（父节点局部坐标），同时把缩放还原为 1 */
    moveTo(target: Readonly<Vec3>, duration: number): void {
        if (!this.alive()) {
            return;
        }
        Tween.stopAllByTarget(this.node);
        tween(this.node)
            .to(duration, { position: new Vec3(target.x, target.y, 0), scale: new Vec3(1, 1, 1) })
            .start();
    }

    /** 归位到 target 后左右抖动，总抖动时长 = TUNING.wrongShakeDuration */
    shakeTo(target: Readonly<Vec3>): void {
        if (!this.alive()) {
            return;
        }
        Tween.stopAllByTarget(this.node);
        const base = new Vec3(target.x, target.y, 0);
        const step = TUNING.wrongShakeDuration / SHAKE_STEPS;
        tween(this.node)
            .to(TUNING.snapDuration, { position: base, scale: new Vec3(1, 1, 1) })
            .to(step, { position: new Vec3(base.x - SHAKE_OFFSET, base.y, 0) })
            .to(step, { position: new Vec3(base.x + SHAKE_OFFSET, base.y, 0) })
            .to(step, { position: new Vec3(base.x - SHAKE_OFFSET, base.y, 0) })
            .to(step, { position: new Vec3(base.x + SHAKE_OFFSET / 2, base.y, 0) })
            .to(step, { position: base })
            .start();
    }

    /** 正确锁定的绿色闪光 */
    playLockFlash(): void {
        if (!this.alive()) {
            return;
        }
        const opacity = this.flashNode.getComponent(UIOpacity);
        if (opacity === null) {
            return;
        }
        Tween.stopAllByTarget(opacity);
        this.flashNode.active = true;
        opacity.opacity = FLASH_START_OPACITY;
        tween(opacity)
            .to(TUNING.lockFlashDuration, { opacity: 0 })
            .call(() => {
                if (isValid(this.flashNode)) {
                    this.flashNode.active = false;
                }
            })
            .start();
    }

    /** 提示高亮：描边闪烁 duration 秒后自动熄灭 */
    highlight(duration: number): void {
        if (!this.alive()) {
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
        this.stopHighlight();
        if (isValid(this.node)) {
            Tween.stopAllByTarget(this.node);
            this.node.destroy();
        }
    }

    private alive(): boolean {
        return !this.disposed && isValid(this.node);
    }
}
