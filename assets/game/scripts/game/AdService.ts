/**
 * 广告服务（scripts/game/AdService.ts）
 *
 * v1 只有 Mock Provider；真实激励视频等广告代码与广告位到位后，
 * 用 setProvider() 换成真实实现即可（见文件末尾的接入点说明）。
 */

import { warn } from 'cc';
import { services } from '../core/Services';

/** 上架前必须保持 false：为 true 时允许在小游戏环境用 Mock 发放奖励（仅本地联调） */
const AD_DEV_OVERRIDE = false;

/** Mock 广告模拟播放时长（毫秒） */
const MOCK_AD_DURATION_MS = 600;

export type AdResult = 'Completed' | 'Cancelled' | 'Failed';

export interface AdProvider {
    showRewarded(placement: string): Promise<AdResult>;
}

/** 开发期本地发放：不接任何平台 SDK */
export class MockAdProvider implements AdProvider {
    showRewarded(_placement: string): Promise<AdResult> {
        return new Promise<AdResult>((resolve) => {
            setTimeout(() => {
                resolve('Completed');
            }, MOCK_AD_DURATION_MS);
        });
    }
}

export class AdService {
    private provider: AdProvider = new MockAdProvider();
    private tokenSeq = 0;

    setProvider(p: AdProvider): void {
        this.provider = p;
    }

    requestRewarded(placement: string): Promise<AdResult> {
        const token = this.issueToken();
        return new Promise<AdResult>((resolve) => {
            // 单次发奖保护：同一次请求的令牌只允许结算一次
            let settled = false;
            const settle = (result: AdResult): void => {
                if (settled) {
                    warn(`[AdService] 广告令牌 ${token} 重复结算已忽略（placement=${placement}）`);
                    return;
                }
                settled = true;
                resolve(result);
            };

            if (this.isMockBlocked()) {
                warn(
                    `[AdService] 小游戏环境禁止使用 Mock 广告（placement=${placement}）：未发放奖励`,
                );
                settle('Failed');
                return;
            }

            try {
                this.provider.showRewarded(placement).then(
                    (result) => {
                        settle(result);
                    },
                    (err: unknown) => {
                        warn(`[AdService] 广告流程异常（placement=${placement}）`, err);
                        settle('Failed');
                    },
                );
            } catch (err) {
                warn(`[AdService] 广告 Provider 调用失败（placement=${placement}）`, err);
                settle('Failed');
            }
        });
    }

    /** 正式平台模式：小游戏环境且已换掉 Mock Provider */
    isProduction(): boolean {
        return services().platform.isMiniGame() && !(this.provider instanceof MockAdProvider);
    }

    /**
     * 激励广告当前是否可用。
     * 唯一的不可用场景是「小游戏环境里还挂着 Mock Provider」（上架拦截，请求必然 Failed）；
     * 浏览器预览的 Mock 与真实 Provider 都算可用。
     * 道具入口据此决定额度为 0 时显示「看广告补充」还是直接显示「已用完」。
     */
    isRewardedAvailable(): boolean {
        return !this.isMockBlocked();
    }

    private issueToken(): number {
        this.tokenSeq += 1;
        return this.tokenSeq;
    }

    private isMockBlocked(): boolean {
        return (
            !AD_DEV_OVERRIDE &&
            this.provider instanceof MockAdProvider &&
            services().platform.isMiniGame()
        );
    }
}

/*
 * 真实 Provider 接入点（等广告代码与广告位到位后另做，本文件不写未验证的平台实现）：
 *
 * 1. 在本文件（或 scripts/game/ 下新文件）实现 `WeChatAdProvider implements AdProvider`：
 *    showRewarded(placement) 内部用 wx.createRewardedVideoAd({ adUnitId })，
 *    onClose 回调按 isEnded 映射为 'Completed' / 'Cancelled'，拉取失败映射为 'Failed'。
 * 2. 在 initServices() 之后调用 services().ads.setProvider(new WeChatAdProvider())。
 * 3. 换掉 Mock 后 isProduction() 自动变为 true，Mock 拦截分支不再命中。
 */
