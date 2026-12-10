/**
 * 拖拽控制器（scripts/game/DragController.ts）
 *
 * 只负责「手指 → 零件位置 → 落点判定」这一段机械逻辑：
 *   拿起：记录原父节点与原位置，零件改挂 dragLayer（保持世界变换）、略微放大、置顶
 *   移动：event.getUILocation() → dragLayer 的 UITransform.convertToNodeSpaceAR → setPosition
 *   松手：三分支（正确锁定 / 错误占用或弹回 / 回到原位），目标槽位被占用时不交换不覆盖
 * 领域状态与反馈（音效、事件、图鉴、工序推进）全部通过 DragHost 交给 LevelController。
 *
 * 同一时刻只跟踪一个触点（event.getID()），其他手指的 TOUCH_* 一律忽略。
 */

import { EventTouch, isValid, Node, UITransform, Vec3 } from 'cc';
import { TUNING } from '../config/tuning';
import { judgePlacement } from '../core/rules';
import { bringToFront } from '../ui/UIKit';
import { PartItem } from './PartItem';
import { SlotNode } from './SlotNode';

/** 拖拽时零件的放大倍数 */
const DRAG_SCALE = 1.08;

type TouchHandler = (event: EventTouch) => void;

interface PartHandlers {
    start: TouchHandler;
    move: TouchHandler;
    end: TouchHandler;
    cancel: TouchHandler;
}

interface ActiveDrag {
    part: PartItem;
    touchId: number;
    originParent: Node;
    originPos: Vec3;
    originSlotId: string | null;
}

/** 拖拽控制器需要的宿主能力，由 LevelController 实现 */
export interface DragHost {
    readonly board: Node;
    readonly tray: Node;
    /** 当前是否允许拖拽（关卡进行中） */
    canDrag(): boolean;
    /** 零件中心（board 局部坐标）落在哪个槽位的命中范围内，没有则返回 null */
    findSlotAt(pointInBoard: Readonly<Vec3>): SlotNode | null;
    /** 该槽位是否已被 except 以外的零件占用 */
    isSlotOccupied(slot: SlotNode, except: PartItem): boolean;
    /** 世界坐标点是否落在托盘范围内 */
    isPointInTray(worldPoint: Readonly<Vec3>): boolean;
    /** 给零件分配一个托盘空位（tray 局部坐标），并同步零件的托盘序号 */
    resolveTrayPosition(part: PartItem): Vec3;
    /** 关卡是否让错误放置的零件留在槽位（false 表示弹回原位） */
    keepsWrongPlacement(): boolean;
    onPicked(part: PartItem): void;
    onLocked(part: PartItem, slot: SlotNode, fromSlotId: string | null): void;
    onWrong(part: PartItem, slot: SlotNode, fromSlotId: string | null): void;
    onReturned(part: PartItem, fromSlotId: string | null): void;
    onCancelled(part: PartItem, fromSlotId: string | null): void;
}

export class DragController {
    private readonly dragLayer: Node;
    private readonly host: DragHost;
    private readonly handlers = new Map<PartItem, PartHandlers>();
    private readonly tmpTouch = new Vec3();
    private readonly tmpLocal = new Vec3();
    private readonly tmpWorld = new Vec3();
    private readonly tmpBoard = new Vec3();
    private active: ActiveDrag | null = null;
    private disposed = false;

    constructor(dragLayer: Node, host: DragHost) {
        this.dragLayer = dragLayer;
        this.host = host;
    }

    /** 给零件挂上触摸监听 */
    register(part: PartItem): void {
        if (this.disposed || this.handlers.has(part)) {
            return;
        }
        const node = part.node;
        const handlers: PartHandlers = {
            start: (event: EventTouch): void => this.handleStart(part, event),
            move: (event: EventTouch): void => this.handleMove(part, event),
            end: (event: EventTouch): void => this.handleEnd(part, event),
            cancel: (event: EventTouch): void => this.handleCancel(part, event),
        };
        node.on(Node.EventType.TOUCH_START, handlers.start);
        node.on(Node.EventType.TOUCH_MOVE, handlers.move);
        node.on(Node.EventType.TOUCH_END, handlers.end);
        node.on(Node.EventType.TOUCH_CANCEL, handlers.cancel);
        this.handlers.set(part, handlers);
    }

    /** 摘掉零件的触摸监听 */
    unregister(part: PartItem): void {
        const handlers = this.handlers.get(part);
        if (handlers === undefined) {
            return;
        }
        this.handlers.delete(part);
        const node = part.node;
        if (!isValid(node)) {
            return;
        }
        node.off(Node.EventType.TOUCH_START, handlers.start);
        node.off(Node.EventType.TOUCH_MOVE, handlers.move);
        node.off(Node.EventType.TOUCH_END, handlers.end);
        node.off(Node.EventType.TOUCH_CANCEL, handlers.cancel);
    }

    /** 静默结束当前拖拽：零件回到原位，不播反馈音效 */
    cancel(): void {
        const active = this.active;
        if (active === null) {
            return;
        }
        this.active = null;
        if (!isValid(active.part.node) || !isValid(active.originParent)) {
            return;
        }
        this.restoreOrigin(active, false);
        this.host.onCancelled(active.part, active.originSlotId);
    }

    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        this.active = null;
        for (const part of Array.from(this.handlers.keys())) {
            this.unregister(part);
        }
        this.handlers.clear();
    }

    private handleStart(part: PartItem, event: EventTouch): void {
        if (this.disposed || this.active !== null) {
            return;
        }
        if (!part.isDraggable() || !this.host.canDrag()) {
            return;
        }
        const touchId = event.getID();
        if (touchId === null) {
            return;
        }

        const node = part.node;
        const originParent = node.parent;
        if (originParent === null || !isValid(node)) {
            return;
        }

        this.active = {
            part,
            touchId,
            originParent,
            originPos: node.getPosition().clone(),
            originSlotId: part.getSlotId(),
        };

        part.markDragging();
        node.setParent(this.dragLayer, true);
        node.setScale(DRAG_SCALE, DRAG_SCALE, 1);
        bringToFront(node);
        this.host.onPicked(part);
    }

    private handleMove(part: PartItem, event: EventTouch): void {
        const active = this.active;
        if (active === null || active.part !== part || event.getID() !== active.touchId) {
            return;
        }
        const node = part.node;
        const transform = this.dragLayer.getComponent(UITransform);
        if (!isValid(node) || transform === null) {
            return;
        }
        const location = event.getUILocation();
        this.tmpTouch.set(location.x, location.y, 0);
        transform.convertToNodeSpaceAR(this.tmpTouch, this.tmpLocal);
        node.setPosition(this.tmpLocal);
    }

    private handleEnd(part: PartItem, event: EventTouch): void {
        const active = this.active;
        if (active === null || active.part !== part || event.getID() !== active.touchId) {
            return;
        }
        this.active = null;
        if (!isValid(part.node)) {
            return;
        }
        this.resolveDrop(active);
    }

    private handleCancel(part: PartItem, event: EventTouch): void {
        const active = this.active;
        if (active === null || active.part !== part || event.getID() !== active.touchId) {
            return;
        }
        // 触摸取消：回到原位并清理拖拽状态，不残留半拖拽
        this.active = null;
        if (!isValid(part.node) || !isValid(active.originParent)) {
            return;
        }
        this.restoreOrigin(active, false);
        this.host.onCancelled(part, active.originSlotId);
    }

    private resolveDrop(active: ActiveDrag): void {
        const part = active.part;
        const world = part.node.getWorldPosition(this.tmpWorld);
        const slot = this.host.findSlotAt(this.toBoardSpace(world));

        if (slot !== null) {
            const occupied = this.host.isSlotOccupied(slot, part);
            if (judgePlacement(part.partId, slot.def.partId, occupied) === 'lock') {
                this.settleIntoSlot(part, slot, true);
                this.host.onLocked(part, slot, active.originSlotId);
                return;
            }
            if (occupied) {
                // 目标槽位已被占用：不交换、不覆盖，新零件回到原位并给错误反馈
                this.restoreOrigin(active, true);
                this.host.onWrong(part, slot, active.originSlotId);
                return;
            }
            if (this.host.keepsWrongPlacement()) {
                this.settleIntoSlot(part, slot, false);
            } else {
                this.restoreOrigin(active, true);
            }
            this.host.onWrong(part, slot, active.originSlotId);
            return;
        }

        if (active.originSlotId !== null && this.host.isPointInTray(world)) {
            // 从槽位取回并拖回托盘：落到托盘的空位
            const position = this.host.resolveTrayPosition(part);
            part.node.setParent(this.host.tray, true);
            bringToFront(part.node);
            part.markTray();
            part.moveTo(position, TUNING.snapDuration);
            this.host.onReturned(part, active.originSlotId);
            return;
        }

        this.restoreOrigin(active, false);
        this.host.onReturned(part, active.originSlotId);
    }

    private settleIntoSlot(part: PartItem, slot: SlotNode, locked: boolean): void {
        const node = part.node;
        node.setParent(slot.node, true);
        bringToFront(node);
        const target = new Vec3(0, 0, 0);
        if (locked) {
            part.markLocked(slot.def.id);
            part.moveTo(target, TUNING.snapDuration);
        } else {
            part.markPlaced(slot.def.id);
            part.shakeTo(target);
        }
    }

    private restoreOrigin(active: ActiveDrag, shake: boolean): void {
        const part = active.part;
        const node = part.node;
        if (!isValid(active.originParent)) {
            return;
        }
        node.setParent(active.originParent, true);
        bringToFront(node);
        if (active.originSlotId !== null) {
            part.markPlaced(active.originSlotId);
        } else {
            part.markTray();
        }
        if (shake) {
            part.shakeTo(active.originPos);
        } else {
            part.moveTo(active.originPos, TUNING.snapDuration);
        }
    }

    private toBoardSpace(world: Readonly<Vec3>): Vec3 {
        const transform = this.host.board.getComponent(UITransform);
        if (transform === null) {
            this.tmpBoard.set(world.x, world.y, world.z);
            return this.tmpBoard;
        }
        return transform.convertToNodeSpaceAR(world, this.tmpBoard);
    }
}
