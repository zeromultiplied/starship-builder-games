/**
 * 起飞演出（scripts/fx/TakeoffSequence.ts）
 *
 * 全部用 tween + Sprite / Graphics 实现，不引入粒子系统、预制体与动画资源。
 *
 * 简版（非最后一关通关）：装配内容整体上移并淡出，结束后回调。
 * 完整版（最后一关通关），依次：
 *   1. 屏幕中央倒数 3、2、1
 *   2. 点火：播放 sfx_engine，装配板下沿长出尾焰（呼吸 + 抖动）
 *   3. 升空：装配内容加速上移出屏，尾焰拖尾拉长，背景星点向下流动
 *   4. 播放 sfx_takeoff，同时 ScreenShake 震动屏幕
 *   5. 演出结束后回调
 *
 * 演出期间在 blockerParent 上盖一层全屏拦截节点屏蔽输入，结束时移除。
 * 装配内容在演出结束后保持移出 / 淡出状态，由调用方在重玩或切关前调用 reset() 复位。
 */

import {
    Color,
    Graphics,
    HorizontalTextAlignment,
    isValid,
    Label,
    Node,
    Tween,
    tween,
    TweenEasing,
    UIOpacity,
    UITransform,
    Vec3,
    VerticalTextAlignment,
} from 'cc';
import { services } from '../core/Services';
import { THEME } from '../ui/theme';
import { addLabel, bringToFront, createNode, setPos, setSize } from '../ui/UIKit';
import { createFullScreen, place, UI_FULL_OPACITY } from '../ui/ViewRouter';
import { ScreenShake } from './ScreenShake';

// ---------------------------------------------------------------- 节奏（秒）

/** 简版：内容上移并淡出 */
const SHORT_DURATION = 0.8;
/** 倒数每一档的时长 */
const COUNTDOWN_STEP = 0.6;
/** 倒数起始数字 */
const COUNTDOWN_FROM = 3;
/** 点火：尾焰长出并呼吸 */
const IGNITION_DURATION = 1.0;
/** 升空：内容加速上移出屏 */
const ASCENT_DURATION = 1.6;
/** 屏幕震动时长（小于升空时长，保证演出结束时震动已经复位） */
const SHAKE_DURATION = 1.2;

// ---------------------------------------------------------------- 位移与尺寸

/** 简版上移距离 */
const SHORT_RISE = THEME.spacing.xl * 2;
const SHORT_EASING: TweenEasing = 'quadOut';
const ASCENT_EASING: TweenEasing = 'cubicIn';

/** 倒数数字的显示框尺寸与字号 */
const COUNTDOWN_BOX = THEME.spacing.xl * 4;
const COUNTDOWN_FONT_SIZE = THEME.fontSize.display * 2;
/** 倒数数字入场时的放大倍数 */
const COUNTDOWN_POP_SCALE = 1.6;

/** 尾焰宽度与基础高度 */
const FLAME_WIDTH = THEME.board.width * 0.36;
const FLAME_HEIGHT = THEME.spacing.xl * 3;
/** 尾焰中焰、内焰相对外焰的缩放 */
const FLAME_MID_SCALE = 0.68;
const FLAME_CORE_SCALE = 0.36;
/** 尾焰侧边曲线的控制点高度（相对尾焰高度） */
const FLAME_CURVE_RATIO = 0.45;
/** 尾焰淡入时长 */
const FLAME_FADE_IN = 0.25;
/** 尾焰呼吸的半周期与高度起伏 */
const FLAME_PULSE_INTERVAL = 0.14;
const FLAME_PULSE_SCALE = 1.18;
/** 尾焰抖动的单步时长、步数与水平幅度 */
const FLAME_JITTER_INTERVAL = 0.05;
const FLAME_JITTER_STEPS = 6;
const FLAME_JITTER_AMPLITUDE = THEME.spacing.xs / 2;
/** 升空时尾焰拖尾的拉长倍数 */
const FLAME_TRAIL_SCALE = 3.2;
/** 升空上移距离：一整个屏幕高 + 拉长后的尾焰长度，保证装配内容与拖尾完全出屏 */
const ASCENT_RISE = THEME.design.height + FLAME_HEIGHT * FLAME_TRAIL_SCALE;

/** 背景星点数量、一整圈的位移与基础时长 */
const STAR_COUNT = 28;
const STAR_TRAVEL = THEME.design.height;
const STAR_CYCLE = 1.2;
/** 星点半径范围 */
const STAR_RADIUS_MIN = THEME.spacing.xs / 8;
const STAR_RADIUS_MAX = THEME.spacing.xs / 2;
/** 每隔几个星点用一个更亮的颜色 */
const STAR_BRIGHT_EVERY = 3;
/** 星点循环时长的随机范围（相对基础时长的倍数） */
const STAR_CYCLE_MIN = 0.6;
const STAR_CYCLE_SPAN = 0.8;

export interface TakeoffHost {
    /** 装配板：尾焰出现在它的下沿 */
    readonly board: Node;
    /** 参与上移的装配内容节点（装配板、托盘） */
    readonly content: readonly Node[];
    /** 演出节点（倒数、尾焰、星点）的宿主，同时也是屏幕震动的根节点 */
    readonly stage: Node;
    /** 全屏输入拦截层的父节点：须位于所有 UI 之上（如 dragLayer） */
    readonly blockerParent: Node;
}

interface ContentState {
    readonly node: Node;
    readonly origin: Vec3;
    /** 淡出用的 UIOpacity：节点自带就复用，没有才新建（托盘自带半透明 UIOpacity） */
    opacity: UIOpacity | null;
    /** 演出前的透明度，复位时还原 */
    readonly originOpacity: number;
}

interface Flame {
    readonly root: Node;
    readonly trail: Node;
    readonly body: Node;
}

function randomBetween(min: number, max: number): number {
    return min + Math.random() * (max - min);
}

function drawFlame(node: Node, scale: number, color: Color): void {
    const width = FLAME_WIDTH * scale;
    const height = FLAME_HEIGHT * scale;
    const graphics = node.addComponent(Graphics);
    graphics.fillColor = color;
    graphics.moveTo(-width / 2, 0);
    graphics.quadraticCurveTo(-width / 2, -height * FLAME_CURVE_RATIO, 0, -height);
    graphics.quadraticCurveTo(width / 2, -height * FLAME_CURVE_RATIO, width / 2, 0);
    graphics.close();
    graphics.fill();
}

export class TakeoffSequence {
    private readonly host: TakeoffHost;
    private readonly content: ContentState[];
    private readonly shake: ScreenShake;
    /** 演出期间创建的节点：结束或复位时统一销毁 */
    private readonly fxNodes: Node[] = [];
    /** 演出期间挂过 tween 的目标（含组件）：结束或复位时统一停掉 */
    private readonly tweenTargets: object[] = [];

    private blocker: Node | null = null;
    private countdownNode: Node | null = null;
    private countdownLabel: Label | null = null;
    private flame: Flame | null = null;
    private running = false;
    private onDone: (() => void) | null = null;

    constructor(host: TakeoffHost) {
        this.host = host;
        this.content = host.content.map((node) => {
            const position = node.position;
            const opacity = node.getComponent(UIOpacity);
            return {
                node,
                origin: new Vec3(position.x, position.y, position.z),
                opacity,
                originOpacity: opacity === null ? UI_FULL_OPACITY : opacity.opacity,
            };
        });
        this.shake = new ScreenShake(host.stage);
    }

    /** 简版：装配内容整体上移并淡出 */
    playShort(onDone: () => void): void {
        if (!this.begin(onDone)) {
            return;
        }

        for (const state of this.content) {
            this.rise(state.node, state.origin, SHORT_DURATION, SHORT_RISE, SHORT_EASING);
            const opacity = this.ensureOpacity(state);
            tween(opacity).to(SHORT_DURATION, { opacity: 0 }).start();
        }

        const clock = this.createClock();
        tween(clock)
            .delay(SHORT_DURATION)
            .call(() => {
                this.finish();
            })
            .start();
    }

    /** 完整版：倒数 → 点火 → 升空 + 起飞音效 + 屏幕震动 */
    playFull(onDone: () => void): void {
        if (!this.begin(onDone)) {
            return;
        }

        const clock = this.createClock();
        const timeline = tween(clock);
        for (let value = COUNTDOWN_FROM; value >= 1; value--) {
            timeline.call(() => {
                this.showCountdown(value);
            });
            timeline.delay(COUNTDOWN_STEP);
        }
        timeline.call(() => {
            this.startIgnition();
        });
        timeline.delay(IGNITION_DURATION);
        timeline.call(() => {
            this.startAscent();
        });
        timeline.delay(ASCENT_DURATION);
        timeline.call(() => {
            this.finish();
        });
        timeline.start();
    }

    /** 复位：停掉全部 tween、销毁演出节点与拦截层、还原装配内容与震动根节点 */
    reset(): void {
        this.running = false;
        this.onDone = null;
        this.destroyFx();
        this.removeBlocker();
        this.shake.stop();

        for (const state of this.content) {
            if (!isValid(state.node)) {
                continue;
            }
            state.node.setPosition(state.origin);
            if (state.opacity !== null) {
                state.opacity.opacity = state.originOpacity;
            }
        }
    }

    private begin(onDone: () => void): boolean {
        if (this.running) {
            return false;
        }
        this.running = true;
        this.onDone = onDone;
        this.addBlocker();
        return true;
    }

    /** 演出结束：移除拦截层与演出节点，然后回调（装配内容保持移出状态） */
    private finish(): void {
        if (!this.running) {
            return;
        }
        const done = this.onDone;
        this.running = false;
        this.onDone = null;
        this.destroyFx();
        this.removeBlocker();
        if (done !== null) {
            done();
        }
    }

    private createClock(): Node {
        const node = createNode('takeoffClock', this.host.stage);
        this.fxNodes.push(node);
        this.tweenTargets.push(node);
        return node;
    }

    private track(target: object): void {
        this.tweenTargets.push(target);
    }

    private rise(
        node: Node,
        origin: Vec3,
        duration: number,
        distance: number,
        easing: TweenEasing,
    ): void {
        this.track(node);
        tween(node)
            .to(duration, { position: new Vec3(origin.x, origin.y + distance, origin.z) }, { easing })
            .start();
    }

    private ensureOpacity(state: ContentState): UIOpacity {
        if (state.opacity === null) {
            state.opacity = state.node.addComponent(UIOpacity);
        }
        this.track(state.opacity);
        return state.opacity;
    }

    // ---------------------------------------------------------------- 倒数

    private showCountdown(value: number): void {
        if (this.countdownNode === null || this.countdownLabel === null) {
            const node = createNode('takeoffCountdown', this.host.stage);
            setSize(node, COUNTDOWN_BOX, COUNTDOWN_BOX);
            place(node, THEME.design.width / 2, THEME.design.height / 2);
            this.countdownLabel = addLabel(node, '', {
                fontSize: COUNTDOWN_FONT_SIZE,
                color: THEME.color.accent,
                bold: true,
                hAlign: HorizontalTextAlignment.CENTER,
                vAlign: VerticalTextAlignment.CENTER,
                width: COUNTDOWN_BOX,
                height: COUNTDOWN_BOX,
            });
            this.countdownNode = node;
            this.fxNodes.push(node);
            this.track(node);
        }

        this.countdownLabel.string = String(value);
        const node = this.countdownNode;
        node.active = true;
        Tween.stopAllByTarget(node);
        node.setScale(COUNTDOWN_POP_SCALE, COUNTDOWN_POP_SCALE, 1);
        tween(node)
            .to(COUNTDOWN_STEP, { scale: new Vec3(1, 1, 1) }, { easing: 'quadOut' })
            .start();
    }

    // ---------------------------------------------------------------- 点火

    private startIgnition(): void {
        services().audio.playSfx('engine');
        if (this.countdownNode !== null && isValid(this.countdownNode)) {
            this.countdownNode.active = false;
        }

        // root：位置（升空时跟随装配板上移）+ 淡入
        // trail：升空时纵向拉长成拖尾
        // body：呼吸（缩放）+ 抖动（水平偏移）
        const root = createNode('takeoffFlame', this.host.stage);
        const board = this.host.board;
        const transform = board.getComponent(UITransform);
        const boardHeight = transform !== null && transform.height > 0 ? transform.height : THEME.board.height;
        const anchor = board.position;
        setPos(root, anchor.x, anchor.y - boardHeight / 2);
        const opacity = root.addComponent(UIOpacity);
        opacity.opacity = 0;

        const trail = createNode('trail', root);
        const body = createNode('body', trail);
        drawFlame(body, 1, THEME.color.wrong);
        drawFlame(createNode('mid', body), FLAME_MID_SCALE, THEME.color.accent);
        drawFlame(createNode('core', body), FLAME_CORE_SCALE, THEME.color.textPrimary);

        this.fxNodes.push(root);
        this.track(root);
        this.track(opacity);
        this.track(trail);
        this.track(body);
        this.flame = { root, trail, body };

        tween(opacity).to(FLAME_FADE_IN, { opacity: UI_FULL_OPACITY }).start();
        tween(body)
            .to(FLAME_PULSE_INTERVAL, { scale: new Vec3(1, FLAME_PULSE_SCALE, 1) })
            .to(FLAME_PULSE_INTERVAL, { scale: new Vec3(1, 1, 1) })
            .union()
            .repeatForever()
            .start();

        const jitter = tween(body);
        for (let i = 0; i < FLAME_JITTER_STEPS; i++) {
            jitter.to(FLAME_JITTER_INTERVAL, {
                position: new Vec3(randomBetween(-FLAME_JITTER_AMPLITUDE, FLAME_JITTER_AMPLITUDE), 0, 0),
            });
        }
        jitter.union().repeatForever().start();
    }

    // ---------------------------------------------------------------- 升空

    private startAscent(): void {
        services().audio.playSfx('takeoff');
        this.shake.play(SHAKE_DURATION);
        this.startStars();

        for (const state of this.content) {
            this.rise(state.node, state.origin, ASCENT_DURATION, ASCENT_RISE, ASCENT_EASING);
        }

        const flame = this.flame;
        if (flame !== null) {
            const origin = flame.root.position;
            this.rise(
                flame.root,
                new Vec3(origin.x, origin.y, origin.z),
                ASCENT_DURATION,
                ASCENT_RISE,
                ASCENT_EASING,
            );
            tween(flame.trail)
                .to(ASCENT_DURATION, { scale: new Vec3(1, FLAME_TRAIL_SCALE, 1) }, { easing: ASCENT_EASING })
                .start();
        }
    }

    /** 背景星点向下流动：每个星点一条循环位移 tween，循环回到起点形成流动感 */
    private startStars(): void {
        const layer = createNode('takeoffStars');
        // 插到最底层：星点要在装配内容后面
        this.host.stage.insertChild(layer, 0);
        this.fxNodes.push(layer);

        for (let i = 0; i < STAR_COUNT; i++) {
            const star = createNode(`star_${i}`, layer);
            const radius = randomBetween(STAR_RADIUS_MIN, STAR_RADIUS_MAX);
            const graphics = star.addComponent(Graphics);
            graphics.fillColor =
                i % STAR_BRIGHT_EVERY === 0 ? THEME.color.textPrimary : THEME.color.textSecondary;
            graphics.circle(0, 0, radius);
            graphics.fill();

            const x = randomBetween(-THEME.design.width / 2, THEME.design.width / 2);
            const y = randomBetween(-THEME.design.height / 2, THEME.design.height / 2);
            const cycle = STAR_CYCLE * randomBetween(STAR_CYCLE_MIN, STAR_CYCLE_MIN + STAR_CYCLE_SPAN);
            this.track(star);
            tween(star)
                .to(cycle, { position: new Vec3(x, y - STAR_TRAVEL, 0) })
                .union()
                .repeatForever()
                .start();
        }
    }

    // ---------------------------------------------------------------- 输入拦截与清理

    private addBlocker(): void {
        if (this.blocker !== null) {
            return;
        }
        const node = createFullScreen('takeoffBlocker', this.host.blockerParent);
        const swallow = (): void => {
            // 故意留空：只负责拦截演出期间的输入
        };
        node.on(Node.EventType.TOUCH_START, swallow);
        node.on(Node.EventType.TOUCH_END, swallow);
        node.on(Node.EventType.TOUCH_CANCEL, swallow);
        bringToFront(node);
        this.blocker = node;
    }

    private removeBlocker(): void {
        const node = this.blocker;
        this.blocker = null;
        if (node !== null && isValid(node)) {
            node.destroy();
        }
    }

    private destroyFx(): void {
        for (const target of this.tweenTargets) {
            Tween.stopAllByTarget(target);
        }
        this.tweenTargets.length = 0;

        for (const node of this.fxNodes) {
            if (isValid(node)) {
                node.destroy();
            }
        }
        this.fxNodes.length = 0;

        this.countdownNode = null;
        this.countdownLabel = null;
        this.flame = null;
    }
}
