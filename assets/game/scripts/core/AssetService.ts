/**
 * 资源服务（scripts/core/AssetService.ts）
 *
 * 统一管理 Bundle `game-assets` 的加载与引用计数。
 * 所有权约定：缓存里的每条路径恰好持有一份引用（一次 addRef 对应一次 decRef）。
 * 只用 addRef / decRef，绝不使用 releaseAsset / releaseAll 之类的强制释放。
 */

import {
    Asset,
    assetManager,
    AssetManager,
    AudioClip,
    ImageAsset,
    isValid,
    Rect,
    Size,
    SpriteFrame,
} from 'cc';

const BUNDLE_NAME = 'game-assets';
const SPRITE_FRAME_SUFFIX = '/spriteFrame';

function clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
}

export class AssetService {
    private bundle: AssetManager.Bundle | null = null;
    private readonly cache = new Map<string, Asset>();
    /** 图片路径 -> 源 ImageAsset：SpriteFrame 由它构造，必须一并持有与归还引用 */
    private readonly sources = new Map<string, Asset>();
    /** preload 批次令牌：只有真正发起加载的批次才会换令牌 */
    private tokenSeq = 0;

    loadBundle(onProgress: (p: number) => void): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            onProgress(0);
            assetManager.loadBundle(
                BUNDLE_NAME,
                {
                    onFileProgress: (loaded: number, total: number): void => {
                        if (total <= 0) {
                            return;
                        }
                        onProgress(clamp01(loaded / total));
                    },
                },
                (err: Error | null, bundle: AssetManager.Bundle | null): void => {
                    if (bundle === null || bundle === undefined) {
                        const reason = err instanceof Error ? err.message : String(err);
                        reject(new Error(`[AssetService] Bundle "${BUNDLE_NAME}" 加载失败：${reason}`));
                        return;
                    }
                    this.bundle = bundle;
                    onProgress(1);
                    resolve();
                },
            );
        });
    }

    preload(paths: string[]): Promise<void> {
        const bundle = this.bundle;
        if (bundle === null) {
            return Promise.reject(
                new Error(`[AssetService] Bundle "${BUNDLE_NAME}" 尚未加载：请先 await loadBundle()`),
            );
        }

        const pending: string[] = [];
        for (const path of paths) {
            // 已缓存的路径不重复加载，也就不会重复 addRef
            if (this.cache.has(path) || pending.indexOf(path) !== -1) {
                continue;
            }
            pending.push(path);
        }
        if (pending.length === 0) {
            return Promise.resolve();
        }

        // 空批次不换令牌：它没有取代任何在途批次
        this.tokenSeq += 1;
        const token = this.tokenSeq;

        return new Promise<void>((resolve, reject) => {
            let remaining = pending.length;
            let firstError: string | null = null;

            // 等全部路径都结算完再 settle：reject 之后缓存里不会残留半路加载
            const onSettled = (): void => {
                remaining -= 1;
                if (remaining > 0) {
                    return;
                }
                if (firstError !== null) {
                    reject(new Error(firstError));
                    return;
                }
                resolve();
            };

            const onLoaded = (
                path: string,
                err: Error | null,
                asset: Asset | null,
                source: Asset | null,
            ): void => {
                // 引擎成功时 err 可能是 null 也可能是 undefined，必须以「资源是否有效」为准，
                // 否则会把成功当失败，或在 undefined 上读 .message 抛异常
                if (asset !== null && asset !== undefined && isValid(asset)) {
                    this.own(path, asset, token, source);
                } else if (firstError === null) {
                    const reason = err instanceof Error ? err.message : String(err);
                    firstError = `[AssetService] 资源加载失败：${path}（${reason}）`;
                }
                onSettled();
            };

            for (const path of pending) {
                if (path.endsWith(SPRITE_FRAME_SUFFIX)) {
                    // 图片可能被导入为 texture 或 sprite-frame，两种导入方式的子资源名不同
                    // （texture 类型没有 spriteFrame 子资源）。统一加载根 ImageAsset 再构造
                    // SpriteFrame，就与导入类型无关了。
                    const imagePath = path.slice(0, path.length - SPRITE_FRAME_SUFFIX.length);
                    bundle.load(imagePath, ImageAsset, (err, image) => {
                        const valid = image !== null && image !== undefined && isValid(image);
                        const frame = valid ? SpriteFrame.createWithImage(image as ImageAsset) : null;
                        onLoaded(path, err, frame, valid ? image : null);
                    });
                } else {
                    bundle.load<AudioClip>(path, AudioClip, (err, data) => {
                        onLoaded(path, err, data, null);
                    });
                }
            }
        });
    }

    getSpriteFrame(path: string): SpriteFrame | null {
        const asset = this.cache.get(path);
        if (asset === undefined || !(asset instanceof SpriteFrame) || !isValid(asset)) {
            return null;
        }
        return asset;
    }

    getAudioClip(path: string): AudioClip | null {
        const asset = this.cache.get(path);
        if (asset === undefined || !(asset instanceof AudioClip) || !isValid(asset)) {
            return null;
        }
        return asset;
    }

    /** 从已缓存的大图上裁一块做 SpriteFrame（剧情插画复用关卡背景，不再单独出图） */
    cropFrame(
        path: string,
        crop: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    ): SpriteFrame | null {
        // 复用缓存帧的纹理，不新建 Texture2D：剧情插画不会额外占一份显存
        const base = this.getSpriteFrame(path);
        if (base === null || base.texture === null) {
            return null;
        }
        const frame = new SpriteFrame();
        frame.texture = base.texture;
        frame.rect = new Rect(crop.x, crop.y, crop.width, crop.height);
        frame.originalSize = new Size(crop.width, crop.height);
        return frame;
    }

    release(paths: string[]): void {
        for (const path of paths) {
            const asset = this.cache.get(path);
            const source = this.sources.get(path);
            if (asset === undefined && source === undefined) {
                continue;
            }
            // 先摘缓存再归还引用，避免重入时重复 decRef
            this.cache.delete(path);
            this.sources.delete(path);
            if (source !== undefined && isValid(source)) {
                source.decRef();
            }
            if (asset !== undefined && isValid(asset)) {
                asset.decRef();
            }
        }
    }

    /** 接管一次加载结果：先记账，再决定是进缓存还是当场归还 */
    private own(path: string, asset: Asset, token: number, source: Asset | null): void {
        asset.addRef();
        if (source !== null) {
            source.addRef();
        }
        if (this.tokenSeq !== token || this.cache.has(path)) {
            // 批次已被后续 preload 取代，或同路径已有所有权：丢弃结果并归还本次引用
            if (source !== null) {
                source.decRef();
            }
            asset.decRef();
            return;
        }
        if (source !== null) {
            this.sources.set(path, source);
        }
        this.cache.set(path, asset);
    }
}
