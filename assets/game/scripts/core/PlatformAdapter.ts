/**
 * 平台适配层（scripts/core/PlatformAdapter.ts）
 *
 * 只负责平台能力探测与调用，不含任何业务逻辑。
 * 非小游戏环境（浏览器预览）必须安全降级：任何方法都不抛异常。
 */

/** 本项目用到的小游戏平台 API 子集（微信 wx 与抖音 tt 同名） */
interface MiniGameApi {
    vibrateShort?(options: { type?: string }): void;
    shareAppMessage?(options: { title?: string; imageUrl?: string }): void;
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

    private resolveApi(): MiniGameApi | null {
        return readPlatformApi('wx') ?? readPlatformApi('tt');
    }
}
