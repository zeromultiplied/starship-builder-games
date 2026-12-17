/**
 * 平台适配层（scripts/core/PlatformAdapter.ts）
 *
 * 只负责平台能力探测与调用，不含任何业务逻辑。
 * 非小游戏环境（浏览器预览）必须安全降级：任何方法都不抛异常。
 *
 * 前后台生命周期（onHide / onShow）：
 *   小游戏环境注册 wx.onHide / wx.onShow（抖音 tt 同名），
 *   浏览器预览退化成 document 的 visibilitychange；
 *   两者都返回「取消订阅」函数，调用方必须在 hide() / dispose() 里成对调用，
 *   否则切后台再回来会叠加多个暂停回调。
 *   本层只转发事件，暂停 / 恢复由 GameView 调 LevelController.pause() / resume() 决定。
 */

/** 生命周期回调：无参数，不关心平台给的 res */
export type LifecycleHandler = () => void;

/** 取消订阅函数：可重复调用，第二次起什么也不做 */
export type Unsubscribe = () => void;

/** 本项目用到的小游戏平台 API 子集（微信 wx 与抖音 tt 同名） */
interface MiniGameApi {
    vibrateShort?(options: { type?: string }): void;
    shareAppMessage?(options: { title?: string; imageUrl?: string }): void;
    onHide?(handler: LifecycleHandler): void;
    offHide?(handler: LifecycleHandler): void;
    onShow?(handler: LifecycleHandler): void;
    offShow?(handler: LifecycleHandler): void;
}

/** document 的最小形状：不依赖 DOM lib，浏览器预览才有 */
interface VisibilityDocument {
    visibilityState?: string;
    addEventListener(type: 'visibilitychange', listener: () => void): void;
    removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

type MiniGameName = 'wx' | 'tt';

function readPlatformApi(name: MiniGameName): MiniGameApi | null {
    const holder = globalThis as unknown as Record<string, unknown>;
    const value = holder[name];
    if (typeof value !== 'object' || value === null) {
        return null;
    }
    return value as MiniGameApi;
}

function readDocument(): VisibilityDocument | null {
    const holder = globalThis as unknown as Record<string, unknown>;
    const value = holder['document'];
    if (typeof value !== 'object' || value === null) {
        return null;
    }
    const candidate = value as Partial<VisibilityDocument>;
    if (
        typeof candidate.addEventListener !== 'function' ||
        typeof candidate.removeEventListener !== 'function'
    ) {
        return null;
    }
    return candidate as VisibilityDocument;
}

function noop(): void {
    // 取消订阅的空实现：平台没有注册成功时直接返回它
}

export class PlatformAdapter {
    isMiniGame(): boolean {
        return this.resolveApi() !== null;
    }

    isWeChat(): boolean {
        return readPlatformApi('wx') !== null;
    }

    isDouyin(): boolean {
        return readPlatformApi('tt') !== null;
    }

    vibrateShort(): void {
        const api = this.resolveApi();
        if (api === null || typeof api.vibrateShort !== 'function') {
            return;
        }
        try {
            api.vibrateShort({ type: 'light' });
        } catch {
            // 平台 API 不可用或调用失败：静默忽略
        }
    }

    share(payload?: { title?: string; imageUrl?: string }): void {
        const api = this.resolveApi();
        if (api === null || typeof api.shareAppMessage !== 'function') {
            return;
        }
        try {
            api.shareAppMessage({ title: payload?.title, imageUrl: payload?.imageUrl });
        } catch {
            // 占位实现：分享失败不影响游戏流程
        }
    }

    /** 切到后台：小游戏走 wx.onHide，浏览器走 visibilitychange=hidden */
    onHide(handler: LifecycleHandler): Unsubscribe {
        return this.subscribe('hide', handler);
    }

    /** 回到前台：小游戏走 wx.onShow，浏览器走 visibilitychange=visible */
    onShow(handler: LifecycleHandler): Unsubscribe {
        return this.subscribe('show', handler);
    }

    private subscribe(kind: 'hide' | 'show', handler: LifecycleHandler): Unsubscribe {
        const api = this.resolveApi();
        if (api !== null) {
            const register = kind === 'hide' ? api.onHide : api.onShow;
            const unregister = kind === 'hide' ? api.offHide : api.offShow;
            if (typeof register === 'function') {
                try {
                    register.call(api, handler);
                    return (): void => {
                        if (typeof unregister !== 'function') {
                            return;
                        }
                        try {
                            unregister.call(api, handler);
                        } catch {
                            // 注销失败不影响游戏流程
                        }
                    };
                } catch {
                    // 注册抛异常：退到浏览器可见性兜底
                }
            }
        }
        return this.subscribeVisibility(kind, handler);
    }

    /** 浏览器预览兜底：把 visibilitychange 翻译成 hide / show */
    private subscribeVisibility(kind: 'hide' | 'show', handler: LifecycleHandler): Unsubscribe {
        const doc = readDocument();
        if (doc === null) {
            return noop;
        }
        const listener = (): void => {
            const hidden = doc.visibilityState === 'hidden';
            if (hidden === (kind === 'hide')) {
                handler();
            }
        };
        try {
            doc.addEventListener('visibilitychange', listener);
        } catch {
            return noop;
        }
        return (): void => {
            try {
                doc.removeEventListener('visibilitychange', listener);
            } catch {
                // 注销失败不影响游戏流程
            }
        };
    }

    private resolveApi(): MiniGameApi | null {
        return readPlatformApi('wx') ?? readPlatformApi('tt');
    }
}
