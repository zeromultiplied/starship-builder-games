/**
 * 屏幕震动（scripts/fx/ScreenShake.ts）
 *
 * 对传入的根节点做小幅随机偏移的 tween，持续指定时长，结束后必定复位到原位。
 * 偏移量是相对原位的绝对坐标（tween 的 to 用绝对值），所以每一步都要加回原位。
 */

import { isValid, Node, Tween, tween, Vec3 } from 'cc';

/** 单步抖动时长（秒） */
const SHAKE_STEP = 0.05;
/** 单步最大偏移（设计稿像素） */
const SHAKE_AMPLITUDE = 6;

function randomOffset(): number {
    return (Math.random() * 2 - 1) * SHAKE_AMPLITUDE;
}

export class ScreenShake {
    private readonly root: Node;
    private readonly origin: Vec3;

    constructor(root: Node) {
        this.root = root;
        const position = root.position;
        this.origin = new Vec3(position.x, position.y, position.z);
    }

    /** 抖动 duration 秒后复位到原位；onDone 在复位之后回调 */
    play(duration: number, onDone?: () => void): void {
        this.stop();
        if (!isValid(this.root) || duration <= 0) {
            if (onDone !== undefined) {
                onDone();
            }
            return;
        }

        // 步数按 SHAKE_STEP 取整，步长再均分，保证总时长正好是 duration
        const steps = Math.max(1, Math.round(duration / SHAKE_STEP));
        const step = duration / steps;
        const chain = tween(this.root);
        for (let i = 0; i < steps; i++) {
            const target = new Vec3(
                this.origin.x + randomOffset(),
                this.origin.y + randomOffset(),
                this.origin.z,
            );
            chain.to(step, { position: target });
        }
        chain.call(() => {
            this.restore();
            if (onDone !== undefined) {
                onDone();
            }
        });
        chain.start();
    }

    /** 停止抖动并立即复位到原位 */
    stop(): void {
        if (isValid(this.root)) {
            Tween.stopAllByTarget(this.root);
        }
        this.restore();
    }

    private restore(): void {
        if (isValid(this.root)) {
            this.root.setPosition(this.origin);
        }
    }
}
