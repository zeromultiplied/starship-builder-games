/**
 * 关卡控制器（scripts/game/LevelController.ts）
 *
 * 玩法层的中枢：只管 board / tray / dragLayer 内的节点与关卡状态，
 * 不做任何弹窗与界面跳转（那是 GameView 的事）。
 *
 * 节奏：本关 6 个零件一次性全部投到托盘并打乱顺序，槽位不显示剪影，
 * 玩家只靠槽位框的大小判断该放哪个零件；放错扣时并清零连击，
 * 连续放对累计连击，每满 COMBO_BONUS_STEP 次奖励时间。
 * 这些公式本身在 core/rules.ts（纯函数，带单测），本文件只负责搬状态与播反馈。
 *
 * 计时由 board 下一个内部 ticker 组件节点驱动（LevelController 是普通类，不能是 Component）。
 * 对外事件走自建 EventTarget，on / off 成对解绑。
 */

import { _decorator, Component, EventTarget, isValid, Node, UITransform, Vec3 } from 'cc';
import { LevelDef } from '../config/levels';
import { LEVELS, mulberry32 } from '../core/levelgen';
import { PARTS, partMaskPath, partSpritePath } from '../config/parts';
import { SlotDef } from '../config/ship';
import { PowerupId, TUNING } from '../config/tuning';
import { bus } from '../core/EventBus';
import {
    applyWrongPenalty,
    comboTimeReward,
    nextCombo,
    shuffle,
    starsFor,
} from '../core/rules';
import { services } from '../core/Services';
import { THEME } from '../ui/theme';
import { bringToFront, createNode } from '../ui/UIKit';
import type { AdResult } from './AdService';
import { DragController, DragHost } from './DragController';
import { PartItem } from './PartItem';
import { AD_PLACEMENT, PowerupEntryState, PowerupHost, PowerupService } from './PowerupService';
import { SlotNode } from './SlotNode';

const { ccclass } = _decorator;

/** 放错一次扣减的秒数 */
export const WRONG_PENALTY_SECONDS = 2;/** 每累计该数量的连击奖励一次时间 */
export const COMBO_BONUS_STEP = 3;
/** 每次连击奖励增加的秒数 */
export const COMBO_BONUS_SECONDS = 1;

/** 复活入口状态：ok 可复活；used 本关次数用完；ads 广告不可用；inactive 不在失败态 */
export type ReviveBlockReason = 'ok' | 'used' | 'ads' | 'inactive';


export interface LevelSnapshot {
    levelId: string;
    systemId: string;
    remaining: number;
    timeLimit: number;
    urgent: boolean;
    /** 当前连击数 */
    combo: number;
    /** 本局最高连击，结算页展示 */
    maxCombo: number;
    /** 本局错放次数，结算页展示 */
    wrongCount: number;
    powerups: Record<PowerupId, number>;
    reviveLeft: number;
    /** 已装好的零件数 / 本关总数 */
    placedCount: number;
    partTotal: number;
}

export interface LevelEvents {
    /** 状态变化即推送 */
    'snapshot': LevelSnapshot;
    'part-placed': { partId: string; slotId: string; correct: boolean };
    'part-locked': { partId: string; slotId: string };
    'hint': { partId: string; slotId: string };
    'won': {
        levelId: string;
        stars: number;
        remaining: number;
        maxCombo: number;
        /** 本局错放次数，结算页展示 */
        wrongCount: number;
        newParts: string[];
    };
    'failed': { levelId: string; canRevive: boolean };
    'revived': { remaining: number };
    /** 每次激励广告请求结算时发出（三种结果都发），placement 为请求时传的字符串 */
    'ad-result': { placement: string; result: AdResult };
}

/** 全部对外事件名，dispose 时按名清空监听 */
const LEVEL_EVENT_TYPES: Array<keyof LevelEvents> = [
    'snapshot',
    'part-placed',
    'part-locked',
    'hint',
    'won',
    'failed',
    'revived',
    'ad-result',
];

/** 关卡阶段 */
type Phase = 'idle' | 'loading' | 'running' | 'paused' | 'won' | 'failed';

interface HintTarget {
    partId: string;
    slotId: string;
}

/** 本关涉及的全部零件 id：生成器已经给出最终清单，运行时只做消费 */
function levelPartIds(level: LevelDef): string[] {
    return level.partIds.slice();
}

/** 驱动关卡计时的内部组件：把引擎的 update(dt) 转给 LevelController */
@ccclass('LevelTicker')
class LevelTicker extends Component {
    onTick: ((dt: number) => void) | null = null;

    protected update(dt: number): void {
        const callback = this.onTick;
        if (callback !== null) {
            callback(dt);
        }
    }
}

export class LevelController implements DragHost, PowerupHost {
    readonly board: Node;
    readonly tray: Node;
    readonly dragLayer: Node;

    private readonly emitter = new EventTarget();
    private readonly drag: DragController;
    private readonly powerups: PowerupService;

    private level: LevelDef | null = null;
    private slots: SlotNode[] = [];
    private parts: PartItem[] = [];
    private trayPositions: Vec3[] = [];
    private loadedPaths: string[] = [];
    private tickerNode: Node | null = null;
    private ticker: LevelTicker | null = null;

    private phase: Phase = 'idle';
    /** 会话令牌：作废过期的异步回调（预加载、广告） */
    private sessionTokenValue = 0;
    private disposed = false;
    private remaining = 0;
    private urgent = false;
    private reviveLeft = 0;
    /** 当前连击数：连续正确放置累计，放错清零 */
    private combo = 0;
    /** 本局最高连击 */
    private maxCombo = 0;
    /** 本局错放次数 */
    private wrongCount = 0;
    /** 本次会话中新解锁的零件 id */
    private newParts: string[] = [];

    constructor(board: Node, tray: Node, dragLayer: Node) {
        this.board = board;
        this.tray = tray;
        this.dragLayer = dragLayer;
        this.drag = new DragController(dragLayer, this);
        this.powerups = new PowerupService(this);
        this.createTicker();
    }

    // ---------------------------------------------------------------- 对外接口

    on<K extends keyof LevelEvents>(type: K, cb: (p: LevelEvents[K]) => void, target?: unknown): void {
        this.emitter.on(type, cb, target);
    }

    off<K extends keyof LevelEvents>(type: K, cb: (p: LevelEvents[K]) => void, target?: unknown): void {
        this.emitter.off(type, cb, target);
    }

    /** 预加载本关资源后开始计时；预加载失败时 reject，由调用方负责提示 */
    async start(levelId: string): Promise<void> {
        if (this.disposed) {
            return;
        }
        const level = LEVELS.find((item) => item.id === levelId);
        if (level === undefined) {
            throw new Error(`[LevelController] 未知关卡 id：${levelId}`);
        }

        this.sessionTokenValue += 1;
        const token = this.sessionTokenValue;
        this.drag.cancel();
        this.clearNodes();
        this.releaseAssets();
        this.level = level;
        this.phase = 'loading';

        const paths = this.collectPaths(level);
        try {
            await services().assets.preload(paths);
        } catch (err) {
            // 失败时同样归还本次预加载到的引用，避免半路加载残留
            services().assets.release(paths);
            if (this.disposed) {
                return;
            }
            if (this.sessionTokenValue === token) {
                this.phase = 'idle';
            }
            throw err;
        }

        if (this.disposed) {
            // 预加载期间被 dispose：放弃后续流程并释放已加载资源
            services().assets.release(paths);
            return;
        }
        if (this.sessionTokenValue !== token) {
            // 已被更新的 start 取代：后续流程由新会话接管
            return;
        }

        this.loadedPaths = paths;
        this.beginLevel(level);
    }

    pause(): void {
        if (this.phase !== 'running') {
            return;
        }
        this.drag.cancel();
        this.phase = 'paused';
        this.emitSnapshot();
    }

    /**
     * 当前是否处于正在计时的运行态。
     * 切后台时用它判断「该不该弹暂停面板」：故事弹窗、加载中、结算后都不弹。
     */
    isRunning(): boolean {
        return this.phase === 'running';
    }

    resume(): void {
        if (this.phase !== 'paused') {
            return;
        }
        this.phase = 'running';
        this.emitSnapshot();
    }

    /** 使用道具：内部处理额度与广告 */
    usePowerup(id: PowerupId): void {
        this.powerups.use(id);
    }

    /**
     * 道具入口状态：界面据此决定按钮是可直接用（ready）、需要看广告（ad）、
     * 还是灰掉显示「已用完」（sold_out），以及当前没有目标（no_target）。
     */
    powerupState(id: PowerupId): PowerupEntryState {
        return this.powerups.getEntryState(id);
    }

    /**
     * 复活入口是否可用：本关还有复活次数、正处于失败态，且激励广告可用。
     * 广告没接好时 ResultView 应该直接灰掉复活按钮，而不是点一次弹「广告加载失败」。
     */
    canRevive(): boolean {
        return this.reviveBlockReason() === 'ok';
    }

    /**
     * 复活不可用的原因：'ok' 可用、'used' 本关次数用完、'ads' 广告不可用、'inactive' 不在失败态。
     * 结算页据此显示不同文案——「次数已用完」和「广告暂时不可用」是两件事，不能共用一句（M-3）。
     */
    reviveBlockReason(): ReviveBlockReason {
        if (this.disposed || this.phase !== 'failed' || this.level === null) {
            return 'inactive';
        }
        if (this.reviveLeft <= 0) {
            return 'used';
        }
        return services().ads.isRewardedAvailable() ? 'ok' : 'ads';
    }

    /** 复活：走广告，Completed 后恢复计时 */
    revive(): void {
        if (!this.canRevive()) {
            return;
        }
        const token = this.sessionTokenValue;
        void services().ads.requestRewarded(AD_PLACEMENT.revive).then((result) => {
            this.emit('ad-result', { placement: AD_PLACEMENT.revive, result });
            if (this.disposed || token !== this.sessionTokenValue || this.phase !== 'failed') {
                return;
            }
            if (result !== 'Completed') {
                return;
            }
            this.reviveLeft -= 1;
            this.remaining = TUNING.reviveSeconds;
            this.urgent = this.remaining <= TUNING.urgentThreshold;
            this.phase = 'running';
            this.emit('revived', { remaining: this.wholeSeconds() });
            this.emitSnapshot();
        });
    }

    /** 重新开始本关：重置槽位、托盘、步骤、计时、复活次数 */
    retry(): void {
        if (this.disposed) {
            return;
        }
        const level = this.level;
        if (level === null || this.phase === 'idle' || this.phase === 'loading') {
            return;
        }
        this.sessionTokenValue += 1;
        this.drag.cancel();
        this.clearNodes();
        this.beginLevel(level);
    }

    getSnapshot(): LevelSnapshot {
        const level = this.level;
        return {
            levelId: level !== null ? level.id : '',
            systemId: level !== null ? level.systemId : '',
            remaining: this.wholeSeconds(),
            timeLimit: level !== null ? level.timeLimit : 0,
            urgent: this.urgent,
            combo: this.combo,
            maxCombo: this.maxCombo,
            wrongCount: this.wrongCount,
            powerups: { ...services().save.get().powerups },
            reviveLeft: this.reviveLeft,
            placedCount: this.lockedCount(),
            partTotal: level !== null ? level.partIds.length : 0,
        };
    }

    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        this.sessionTokenValue += 1;
        this.phase = 'idle';

        this.drag.dispose();
        this.powerups.dispose();
        this.clearNodes();
        this.releaseAssets();

        if (this.ticker !== null) {
            this.ticker.onTick = null;
            this.ticker = null;
        }
        if (this.tickerNode !== null && isValid(this.tickerNode)) {
            this.tickerNode.destroy();
        }
        this.tickerNode = null;

        for (const type of LEVEL_EVENT_TYPES) {
            this.emitter.removeAll(type);
        }
    }

    // ---------------------------------------------------------------- DragHost

    canDrag(): boolean {
        return this.phase === 'running';
    }

    findSlotAt(pointInBoard: Readonly<Vec3>): SlotNode | null {
        for (const slot of this.slots) {
            if (slot.contains(pointInBoard)) {
                return slot;
            }
        }
        return null;
    }

    isSlotOccupied(slot: SlotNode, except: PartItem): boolean {
        const occupant = this.findOccupant(slot.def.id);
        return occupant !== null && occupant !== except;
    }

    isPointInTray(worldPoint: Readonly<Vec3>): boolean {
        const transform = this.tray.getComponent(UITransform);
        if (transform === null) {
            return false;
        }
        const local = transform.convertToNodeSpaceAR(worldPoint, new Vec3());
        return Math.abs(local.x) <= transform.width / 2 && Math.abs(local.y) <= transform.height / 2;
    }

    resolveTrayPosition(part: PartItem): Vec3 {
        const taken = new Set<number>();
        for (const other of this.parts) {
            if (other !== part && other.getState() === 'tray') {
                taken.add(other.getTrayIndex());
            }
        }
        let index = part.getTrayIndex();
        if (index < 0 || index >= this.trayPositions.length || taken.has(index)) {
            index = -1;
            for (let i = 0; i < this.trayPositions.length; i++) {
                if (!taken.has(i)) {
                    index = i;
                    break;
                }
            }
            if (index < 0) {
                index = 0;
            }
        }
        part.setTrayIndex(index);
        const base = this.trayPositions[index];
        return new Vec3(base.x, base.y, 0);
    }

    keepsWrongPlacement(): boolean {
        return this.level === null || this.level.wrongPlacement === 'stay';
    }

    onPicked(part: PartItem): void {
        services().audio.playSfx('pick');
        this.refreshSlot(part.getSlotId());
    }

    onLocked(part: PartItem, slot: SlotNode, fromSlotId: string | null): void {
        services().audio.playSfx('correct');
        slot.lock();
        part.playLockFlash();
        this.refreshSlot(fromSlotId);
        this.addCombo();
        this.emit('part-placed', { partId: part.partId, slotId: slot.def.id, correct: true });
        this.emit('part-locked', { partId: part.partId, slotId: slot.def.id });
        this.unlockCodex(part.partId);
        this.emitSnapshot();
        this.checkComplete();
    }

    onWrong(part: PartItem, slot: SlotNode, fromSlotId: string | null): void {
        services().audio.playSfx('wrong');
        if (services().save.get().settings.vibrate) {
            services().platform.vibrateShort();
        }
        this.wrongCount += 1;
        this.resetCombo();
        this.penalizeWrong();
        this.refreshSlot(fromSlotId);
        this.refreshSlot(slot.def.id);
        // 错放弹回时零件不在槽位里，红色描边由槽位自己定时亮一下
        slot.flashWrong(TUNING.wrongShakeDuration);
        if (part.getState() === 'placed' && part.getSlotId() === slot.def.id) {
            this.emit('part-placed', { partId: part.partId, slotId: slot.def.id, correct: false });
        }
        this.emitSnapshot();
    }

    onReturned(part: PartItem, fromSlotId: string | null): void {
        services().audio.playSfx('drop');
        this.refreshSlot(fromSlotId);
        this.refreshSlot(part.getSlotId());
    }

    onCancelled(part: PartItem, fromSlotId: string | null): void {
        this.refreshSlot(fromSlotId);
        this.refreshSlot(part.getSlotId());
    }

    // ---------------------------------------------------------------- PowerupHost

    canExecute(id: PowerupId): boolean {
        if (this.disposed || this.level === null) {
            return false;
        }
        if (this.phase !== 'running') {
            return false;
        }
        if (id === 'hint') {
            return this.pickHintTarget() !== null;
        }
        if (id === 'assist') {
            return this.pickAssistPart() !== null;
        }
        return true;
    }

    execute(id: PowerupId): void {
        if (id === 'hint') {
            this.doHint();
            return;
        }
        if (id === 'addTime') {
            this.doAddTime();
            return;
        }
        this.doAssist();
    }

    onPowerupChanged(): void {
        this.emitSnapshot();
    }

    /** 道具广告结算：三种结果都对外发 ad-result，由界面层决定是否提示 */
    onAdResult(placement: string, result: AdResult): void {
        this.emit('ad-result', { placement, result });
    }

    sessionToken(): number {
        return this.sessionTokenValue;
    }

    // ---------------------------------------------------------------- 计时

    private createTicker(): void {
        const node = createNode('LevelTicker', this.board);
        const ticker = node.addComponent(LevelTicker);
        ticker.onTick = (dt: number): void => {
            this.handleTick(dt);
        };
        this.tickerNode = node;
        this.ticker = ticker;
    }

    private handleTick(dt: number): void {
        if (this.phase !== 'running' || this.level === null) {
            return;
        }
        const before = this.wholeSeconds();
        this.remaining = Math.max(0, this.remaining - dt);
        if (this.remaining <= 0) {
            this.fail();
            return;
        }

        const after = this.wholeSeconds();
        const urgent = this.remaining <= TUNING.urgentThreshold;
        const urgentChanged = urgent !== this.urgent;
        this.urgent = urgent;
        if (after === before && !urgentChanged) {
            return;
        }
        if (urgent && after !== before) {
            // 紧迫状态下每秒一次滴答
            services().audio.playSfx('tick');
        }
        this.emitSnapshot();
    }

    /** 对外暴露的剩余秒数：向上取整，HUD 显示与星级判定用同一个值 */
    private wholeSeconds(): number {
        return Math.ceil(this.remaining);
    }

    private fail(): void {
        const level = this.level;
        if (level === null) {
            return;
        }
        this.remaining = 0;
        this.urgent = true;
        this.phase = 'failed';
        this.drag.cancel();
        services().audio.playSfx('fail');
        this.emitSnapshot();
        this.emit('failed', { levelId: level.id, canRevive: this.reviveLeft > 0 });
    }

    // ---------------------------------------------------------------- 关卡搭建

    private collectPaths(level: LevelDef): string[] {
        const paths: string[] = [];
        const push = (path: string): void => {
            if (paths.indexOf(path) === -1) {
                paths.push(path);
            }
        };
        const wantMask = level.showMask && level.maskOpacity > 0;
        for (const partId of level.partIds) {
            push(partSpritePath(partId));
            if (wantMask) {
                push(partMaskPath(partId));
            }
        }
        return paths;
    }

    private beginLevel(level: LevelDef): void {
        this.level = level;
        this.remaining = level.timeLimit;
        this.urgent = false;
        this.reviveLeft = level.reviveLimit;
        this.combo = 0;
        this.maxCombo = 0;
        this.wrongCount = 0;
        this.newParts = [];

        this.slots = level.slots.map(
            (def: SlotDef) => new SlotNode(this.board, def, level.showMask, level.maskOpacity),
        );
        this.buildTrayPositions(level);
        this.spawnParts(level);
        this.phase = 'running';
        this.emitSnapshot();
    }

    /**
     * 零件不再整齐排成几行，而是一进关就「堆」在下方：
     * 用黄金角螺旋铺开，再按关卡散乱度加抖动，同关重试时堆法一致。
     */
    private buildTrayPositions(level: LevelDef): void {
        const partIds = level.partIds;
        let maxSize = 0;
        for (const partId of partIds) {
            const def = PARTS[partId];
            if (def !== undefined) {
                maxSize = Math.max(maxSize, def.size);
            }
        }
        const rand = mulberry32((level.index + 1) * 7919);
        const halfX = Math.max(1, this.trayWidth() / 2 - maxSize / 2 - 8);
        const halfY = Math.max(1, THEME.tray.height / 2 - maxSize / 2 - 10);
        const spiralStep = 30 + level.scatter * 20;
        const positions: Vec3[] = [];
        for (let i = 0; i < partIds.length; i++) {
            const angle = i * 2.39996 + rand() * 0.9;
            const radius = 8 + spiralStep * Math.sqrt(i) + rand() * 12;
            const x = Math.max(-halfX, Math.min(halfX, Math.cos(angle) * radius * 1.2));
            const y = Math.max(-halfY, Math.min(halfY, Math.sin(angle) * radius * 0.6));
            positions.push(new Vec3(x, y, 0));
        }
        this.trayPositions = positions;
    }

    private trayWidth(): number {
        const transform = this.tray.getComponent(UITransform);
        if (transform !== null && transform.width > 0) {
            return transform.width;
        }
        return THEME.tray.width;
    }

    /** 一次性把本关全部零件扔进托盘，并打乱顺序（顺序即提示，不能留） */
    private spawnParts(level: LevelDef): void {
        shuffle(levelPartIds(level), Math.random).forEach((partId, i) => {
            const part = new PartItem(partId, i);
            const position = this.resolveTrayPosition(part);
            this.tray.addChild(part.node);
            part.node.setPosition(position);
            this.parts.push(part);
            this.drag.register(part);
        });
    }

    private clearNodes(): void {
        for (const part of this.parts) {
            this.drag.unregister(part);
            part.dispose();
        }
        this.parts = [];
        for (const slot of this.slots) {
            slot.dispose();
        }
        this.slots = [];
    }

    private releaseAssets(): void {
        if (this.loadedPaths.length === 0) {
            return;
        }
        services().assets.release(this.loadedPaths);
        this.loadedPaths = [];
    }

    // ---------------------------------------------------------------- 连击与结算

    /** 连续答对：连击 +1，每满 COMBO_BONUS_STEP 次奖励时间 */
    private addCombo(): void {
        this.combo = nextCombo(this.combo);
        if (this.combo > this.maxCombo) {
            this.maxCombo = this.combo;
        }
        const reward = comboTimeReward(this.combo, COMBO_BONUS_STEP, COMBO_BONUS_SECONDS);
        if (reward === 0) {
            return;
        }
        this.remaining += reward;
        this.urgent = this.remaining <= TUNING.urgentThreshold;
    }

    /** 放错：连击清零 */
    private resetCombo(): void {
        this.combo = 0;
    }

    /** 放错的代价：按本关扣时，扣光直接判失败 */
    private penalizeWrong(): void {
        if (this.phase !== 'running') {
            return;
        }
        const level = this.level;
        const penalty = level === null ? WRONG_PENALTY_SECONDS : level.wrongPenalty;
        this.remaining = applyWrongPenalty(this.remaining, penalty);
        if (this.remaining <= 0) {
            this.fail();
            return;
        }
        this.urgent = this.remaining <= TUNING.urgentThreshold;
    }

    /** 已锁定的槽位数量：HUD「已装 x/y」用 */
    private lockedCount(): number {
        let count = 0;
        for (const slot of this.slots) {
            if (slot.isLocked()) {
                count += 1;
            }
        }
        return count;
    }

    /** 通关判定：全部槽位都锁上 */
    private checkComplete(): void {
        if (this.phase !== 'running') {
            return;
        }
        for (const slot of this.slots) {
            if (!slot.isLocked()) {
                return;
            }
        }
        this.win(this.computeStars());
    }

    private computeStars(): number {
        const level = this.level;
        if (level === null) {
            return 1;
        }
        return starsFor(this.wholeSeconds(), level.star3, level.star2);
    }

    private win(stars: number): void {
        const level = this.level;
        if (level === null || this.phase === 'idle' || this.phase === 'loading' || this.phase === 'won') {
            return;
        }
        this.phase = 'won';
        this.drag.cancel();

        const remaining = this.wholeSeconds();
        const newParts = this.newParts.slice();
        services().audio.playSfx('win');
        services().save.update((data) => {
            const previous = data.stars[level.id];
            data.stars[level.id] = Math.max(previous === undefined ? 0 : previous, stars);
            data.unlockedIndex = Math.max(data.unlockedIndex, level.index + 1);
            for (const partId of newParts) {
                if (data.codex.indexOf(partId) === -1) {
                    data.codex.push(partId);
                }
            }
        });

        this.emit('won', {
            levelId: level.id,
            stars,
            remaining,
            maxCombo: this.maxCombo,
            wrongCount: this.wrongCount,
            newParts,
        });
        for (const partId of newParts) {
            bus.emit('codex:unlocked', { partId });
        }
        bus.emit('app:progress', {});
        this.emitSnapshot();
    }

    /** 首次正确安装即解锁图鉴并持久化；同时记入本次会话的新零件列表 */
    private unlockCodex(partId: string): void {
        if (services().save.get().codex.indexOf(partId) !== -1) {
            return;
        }
        services().save.update((data) => {
            if (data.codex.indexOf(partId) === -1) {
                data.codex.push(partId);
            }
        });
        this.newParts.push(partId);
    }

    // ---------------------------------------------------------------- 道具效果

    private doHint(): void {
        const target = this.pickHintTarget();
        if (target === null) {
            return;
        }
        const slot = this.findSlot(target.slotId);
        if (slot !== null) {
            slot.highlight(TUNING.hintDuration);
        }
        const part = this.findPart(target.partId);
        if (part !== null) {
            part.highlight(TUNING.hintDuration);
        }
        this.emit('hint', { partId: target.partId, slotId: target.slotId });
    }

    private doAddTime(): void {
        this.remaining += TUNING.addTimeSeconds;
        this.urgent = this.remaining <= TUNING.urgentThreshold;
        this.emitSnapshot();
    }

    private doAssist(): void {
        this.drag.cancel();
        const part = this.pickAssistPart();
        if (part === null) {
            return;
        }
        const slot = this.findSlotByPart(part.partId);
        if (slot === null) {
            return;
        }
        const fromSlotId = part.getSlotId();
        part.node.setParent(slot.node, true);
        bringToFront(part.node);
        part.markLocked(slot.def.id);
        part.moveTo(new Vec3(0, 0, 0), TUNING.snapDuration);
        this.onLocked(part, slot, fromSlotId);
    }

    /** 选一个未完成的零件（覆盖本关全部零件，不再按工序分批） */
    private pickHintTarget(): HintTarget | null {
        const level = this.level;
        if (level === null || this.phase !== 'running') {
            return null;
        }
        for (const partId of levelPartIds(level)) {
            if (this.isPartLocked(partId)) {
                continue;
            }
            const slot = this.findSlotByPart(partId);
            if (slot === null) {
                continue;
            }
            return { partId, slotId: slot.def.id };
        }
        return null;
    }

    /** 本关第一个未完成的零件（协助安装用，覆盖全部零件） */
    private pickAssistPart(): PartItem | null {
        const level = this.level;
        if (level === null || this.phase !== 'running') {
            return null;
        }
        for (const partId of levelPartIds(level)) {
            if (this.isPartLocked(partId)) {
                continue;
            }
            const part = this.findPart(partId);
            if (part !== null) {
                return part;
            }
        }
        return null;
    }

    // ---------------------------------------------------------------- 查询

    private findSlot(slotId: string): SlotNode | null {
        for (const slot of this.slots) {
            if (slot.def.id === slotId) {
                return slot;
            }
        }
        return null;
    }

    private findSlotByPart(partId: string): SlotNode | null {
        for (const slot of this.slots) {
            if (slot.def.partId === partId) {
                return slot;
            }
        }
        return null;
    }

    private findPart(partId: string): PartItem | null {
        for (const part of this.parts) {
            if (part.partId === partId) {
                return part;
            }
        }
        return null;
    }

    private isPartLocked(partId: string): boolean {
        for (const part of this.parts) {
            if (part.partId === partId && part.getState() === 'locked') {
                return true;
            }
        }
        return false;
    }

    /** 槽位占用者：只有已放置与已锁定算占用，拖拽中与托盘态不算 */
    private findOccupant(slotId: string): PartItem | null {
        for (const part of this.parts) {
            if (part.getSlotId() !== slotId) {
                continue;
            }
            const state = part.getState();
            if (state === 'placed' || state === 'locked') {
                return part;
            }
        }
        return null;
    }

    /** 按当前占用情况同步槽位的红色描边 */
    private refreshSlot(slotId: string | null): void {
        if (slotId === null) {
            return;
        }
        const slot = this.findSlot(slotId);
        if (slot === null || slot.isLocked()) {
            return;
        }
        const occupant = this.findOccupant(slotId);
        slot.setWrong(occupant !== null && occupant.getState() === 'placed');
    }

    // ---------------------------------------------------------------- 事件

    private emit<K extends keyof LevelEvents>(type: K, payload: LevelEvents[K]): void {
        this.emitter.emit(type, payload);
    }

    private emitSnapshot(): void {
        this.emit('snapshot', this.getSnapshot());
    }
}
