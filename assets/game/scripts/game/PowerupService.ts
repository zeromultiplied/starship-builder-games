/**
 * 道具服务（scripts/game/PowerupService.ts）
 *
 * 额度读写 services().save 的 powerups，每次变化都落盘。
 *   额度 > 0：直接消耗 1 次并执行
 *   额度 = 0 且激励广告可用：走 services().ads.requestRewarded(placement)，
 *             只有 Completed 才 +1 并立即生效（先 +1 再消耗 1，净效果为「用掉一次」）；
 *             Cancelled / Failed 不发放任何奖励
 *   额度 = 0 且激励广告不可用：入口状态是 sold_out，use() 直接返回，
 *             不再发一次注定 Failed 的广告请求（也就不会弹「广告加载失败」）
 *   三个道具走同一条规则
 *
 * 道具的具体效果由 PowerupHost（LevelController）实现，这里只管额度与广告流程。
 * 广告流程进行中不接受第二次请求，避免连点重复发奖。
 */

import { PowerupId } from '../config/tuning';
import { services } from '../core/Services';
import type { AdResult } from './AdService';

/** 广告位标识（v1 由 Mock 广告发放，真实接入后换成平台广告位 id） */
export const AD_PLACEMENT: Record<PowerupId | 'revive', string> = {
    hint: 'powerup_hint',
    addTime: 'powerup_addTime',
    assist: 'powerup_assist',
    revive: 'revive',
};

/**
 * 道具入口状态：界面直接照着画，不要在界面层重写判断。
 *   ready      额度 > 0，点击即用
 *   ad         额度 = 0 但广告可用，点击看广告补充
 *   sold_out   额度 = 0 且广告不可用（未接入 / 被上架拦截），入口灰掉显示「已用完」
 *   no_target  当前没有可执行目标（关卡未开始 / 已暂停 / 没有可提示的零件），额度保留
 */
export type PowerupEntryState = 'ready' | 'ad' | 'sold_out' | 'no_target';

/** 道具效果宿主，由 LevelController 实现 */
export interface PowerupHost {
    /** 当前状态下该道具是否有可执行目标（没有目标时不消耗额度、不拉广告） */
    canExecute(id: PowerupId): boolean;
    execute(id: PowerupId): void;
    /** 额度变化后通知宿主刷新快照 */
    onPowerupChanged(): void;
    /** 激励广告请求结算（三种结果都回调），由宿主对外发 ad-result */
    onAdResult(placement: string, result: AdResult): void;
    /** 会话令牌：广告回调回来时若关卡已重试或重新开始，丢弃本次奖励 */
    sessionToken(): number;
}

export class PowerupService {
    private readonly host: PowerupHost;
    private busy = false;
    private disposed = false;

    constructor(host: PowerupHost) {
        this.host = host;
    }

    getCount(id: PowerupId): number {
        return services().save.get().powerups[id];
    }

    /**
     * 道具入口状态：额度 + 广告可用性 + 当前是否有目标，一次算清。
     * 界面只读这个结果，不再自己判断「现在点有没有反应」。
     */
    getEntryState(id: PowerupId): PowerupEntryState {
        if (this.disposed || !this.host.canExecute(id)) {
            return 'no_target';
        }
        if (this.getCount(id) > 0) {
            return 'ready';
        }
        return services().ads.isRewardedAvailable() ? 'ad' : 'sold_out';
    }

    /** 使用一次道具：内部处理额度与广告 */
    use(id: PowerupId): void {
        if (this.disposed || this.busy) {
            return;
        }

        const state = this.getEntryState(id);
        if (state === 'no_target' || state === 'sold_out') {
            // 没有目标或广告不可用：不消耗、不请求，界面已按 sold_out 显示「已用完」
            return;
        }
        if (state === 'ready') {
            this.consume(id);
            this.host.execute(id);
            return;
        }

        this.runRewarded(AD_PLACEMENT[id], () => {
            // Completed：额度 +1 后立即生效
            this.grant(id);
            this.consume(id);
            this.host.execute(id);
        });
    }

    dispose(): void {
        this.disposed = true;
        this.busy = false;
    }

    private runRewarded(placement: string, onRewarded: () => void): void {
        this.busy = true;
        const token = this.host.sessionToken();
        void services().ads
            .requestRewarded(placement)
            .then((result) => {
                this.busy = false;
                // 三种结果都要通知宿主（界面层据此提示取消 / 失败）
                this.host.onAdResult(placement, result);
                if (this.disposed || result !== 'Completed') {
                    // Cancelled / Failed：不发放任何奖励
                    return;
                }
                if (this.host.sessionToken() !== token) {
                    return;
                }
                onRewarded();
            });
    }

    private consume(id: PowerupId): void {
        services().save.update((data) => {
            data.powerups[id] = Math.max(0, data.powerups[id] - 1);
        });
        this.host.onPowerupChanged();
    }

    private grant(id: PowerupId): void {
        services().save.update((data) => {
            data.powerups[id] += 1;
        });
        this.host.onPowerupChanged();
    }
}
