/**
 * 雪碧图翻页播放（fx/Flipbook.ts）
 *
 * 图的切帧信息来自 config/fx.ts。帧直接复用 AssetService 缓存帧的纹理，
 * 只切矩形、不再新建 Texture2D，避免每个特效各占一份显存。
 */

import { _decorator, Component, Node, Rect, Size, Sprite, SpriteFrame, Texture2D } from 'cc';
import { FX, FxId } from '../config/fx';
import { services } from '../core/Services';
import { addSprite, createNode, setPos, setSize } from '../ui/UIKit';

const { ccclass } = _decorator;

const frameCache = new Map<string, SpriteFrame[]>();

function framesOf(id: FxId): SpriteFrame[] {
    const cached = frameCache.get(id);
    if (cached !== undefined) {
        return cached;
    }
    const def = FX[id];
    const base = services().assets.getSpriteFrame(def.path);
    if (base === null) {
        return [];
    }
    const texture = base.texture as Texture2D | null;
    if (texture === null) {
        return [];
    }
    texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST);

    const frames: SpriteFrame[] = [];
    for (let i = 0; i < def.frames; i++) {
        const col = i % def.columns;
        const row = Math.floor(i / def.columns);
        const frame = new SpriteFrame();
        frame.texture = texture;
        frame.rect = new Rect(col * def.frameW, row * def.frameH, def.frameW, def.frameH);
        frame.originalSize = new Size(def.frameW, def.frameH);
        frames.push(frame);
    }
    frameCache.set(id, frames);
    return frames;
}

/** 预先切好帧（App 预加载贴图后调用一次，避免第一次播放时卡一下） */
export function warmUpFx(ids: FxId[]): void {
    for (const id of ids) {
        framesOf(id);
    }
}

@ccclass('FxFlipbook')
export class FxFlipbook extends Component {
    private frames: SpriteFrame[] = [];
    private sprite: Sprite | null = null;
    private fps = 15;
    private loop = false;
    private index = 0;
    private elapsed = 0;

    configure(frames: SpriteFrame[], fps: number, loop: boolean): void {
        this.frames = frames;
        this.fps = Math.max(1, fps);
        this.loop = loop;
        this.index = 0;
        this.elapsed = 0;
        this.sprite = this.getComponent(Sprite);
        this.apply();
    }

    update(dt: number): void {
        if (this.sprite === null || this.frames.length === 0) {
            return;
        }
        this.elapsed += dt;
        const step = 1 / this.fps;
        while (this.elapsed >= step) {
            this.elapsed -= step;
            this.index += 1;
            if (this.index < this.frames.length) {
                continue;
            }
            if (this.loop) {
                this.index = 0;
                continue;
            }
            this.index = this.frames.length - 1;
            this.apply();
            this.node.destroy();
            return;
        }
        this.apply();
    }

    private apply(): void {
        if (this.sprite !== null) {
            this.sprite.spriteFrame = this.frames[this.index];
        }
    }
}

export interface SpawnFxOptions {
    scale?: number;
}

/** 在 parent 的局部坐标 (x, y) 播放一次特效；贴图未就绪时返回 null（静默跳过） */
export function spawnFx(parent: Node, id: FxId, x: number, y: number,
                        options?: SpawnFxOptions): FxFlipbook | null {
    const frames = framesOf(id);
    if (frames.length === 0) {
        return null;
    }
    const def = FX[id];
    const scale = options?.scale ?? 1;
    const display = def.displayScale * scale;
    const node = createNode(`fx_${id}`, parent);
    setSize(node, def.frameW * display, def.frameH * display);
    setPos(node, x, y);
    addSprite(node, frames[0]);
    const player = node.addComponent(FxFlipbook);
    player.configure(frames, def.fps, def.loop);
    return player;
}
