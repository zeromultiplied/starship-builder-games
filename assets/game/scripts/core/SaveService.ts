/**
 * 存档服务（scripts/core/SaveService.ts）
 *
 * 存储介质统一为 sys.localStorage（小游戏平台由引擎适配层提供，不直接调平台 API）。
 * 读取全程容错：存档不存在、JSON 损坏、字段缺失或类型不对，一律回退到默认值，绝不抛异常。
 */

import { sys, warn } from 'cc';
import { bus } from './EventBus';
import { PowerupId, TUNING } from '../config/tuning';

export interface SettingsData {
    bgm: boolean;
    sfx: boolean;
    vibrate: boolean;
    volume: number;
}

export interface SaveData {
    version: number;
    /** levelId -> 1..3 */
    stars: Record<string, number>;
    /** 已解锁的最大关卡序号（从 0 起） */
    unlockedIndex: number;
    /** 已解锁零件 id */
    codex: string[];
    powerups: Record<PowerupId, number>;
    settings: SettingsData;
}

const SAVE_KEY = 'starship.v1.save';
const CURRENT_VERSION = 1;
const POWERUP_IDS: PowerupId[] = ['hint', 'addTime', 'assist', 'skip'];

/**
 * 版本迁移钩子：key 为来源版本号，函数负责把 v(n) 数据迁到 v(n+1)。
 * 当前只有 v1，暂无迁移函数；新增版本时在这里补一条即可。
 */
const MIGRATIONS: Record<number, (data: SaveData) => void> = {};

/** sys.localStorage 在引擎声明里是 any，这里收窄成本项目用到的最小接口 */
interface LocalStorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

function isLocalStorageLike(value: unknown): value is LocalStorageLike {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    const candidate = value as Partial<LocalStorageLike>;
    return typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function';
}

function resolveStorage(): LocalStorageLike | null {
    const raw: unknown = sys.localStorage;
    return isLocalStorageLike(raw) ? raw : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampStars(value: number): number {
    return Math.min(3, Math.max(1, Math.round(value)));
}

function clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
}

function createDefault(): SaveData {
    return {
        version: CURRENT_VERSION,
        stars: {},
        unlockedIndex: 0,
        codex: [],
        // 浅拷贝即可：initialPowerups 的值都是 number
        powerups: { ...TUNING.initialPowerups },
        settings: { bgm: true, sfx: true, vibrate: true, volume: 1 },
    };
}

/** 逐字段校验，缺失或类型不对的字段回退到默认值 */
function sanitize(raw: unknown): SaveData {
    const data = createDefault();
    if (!isRecord(raw)) {
        return data;
    }

    const version = raw['version'];
    if (typeof version === 'number' && Number.isFinite(version) && version >= 1) {
        data.version = Math.floor(version);
    }

    const stars = raw['stars'];
    if (isRecord(stars)) {
        for (const levelId of Object.keys(stars)) {
            const value = stars[levelId];
            if (typeof value === 'number' && Number.isFinite(value)) {
                data.stars[levelId] = clampStars(value);
            }
        }
    }

    const unlockedIndex = raw['unlockedIndex'];
    if (typeof unlockedIndex === 'number' && Number.isFinite(unlockedIndex) && unlockedIndex >= 0) {
        data.unlockedIndex = Math.floor(unlockedIndex);
    }

    const codex = raw['codex'];
    if (Array.isArray(codex)) {
        const list: unknown[] = codex;
        for (const item of list) {
            if (typeof item === 'string' && item.length > 0 && data.codex.indexOf(item) === -1) {
                data.codex.push(item);
            }
        }
    }

    const powerups = raw['powerups'];
    if (isRecord(powerups)) {
        for (const id of POWERUP_IDS) {
            const value = powerups[id];
            if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
                data.powerups[id] = Math.floor(value);
            }
        }
    }

    const settings = raw['settings'];
    if (isRecord(settings)) {
        const bgm = settings['bgm'];
        if (typeof bgm === 'boolean') {
            data.settings.bgm = bgm;
        }
        const sfx = settings['sfx'];
        if (typeof sfx === 'boolean') {
            data.settings.sfx = sfx;
        }
        const vibrate = settings['vibrate'];
        if (typeof vibrate === 'boolean') {
            data.settings.vibrate = vibrate;
        }
        const volume = settings['volume'];
        if (typeof volume === 'number' && Number.isFinite(volume)) {
            data.settings.volume = clamp01(volume);
        }
    }

    return data;
}

export class SaveService {
    private data: SaveData;

    constructor() {
        this.data = this.load();
    }

    /** 返回内部数据引用：调用方直接改字段后必须走 update() 才会落盘 */
    get(): SaveData {
        return this.data;
    }

    update(mutator: (d: SaveData) => void): void {
        mutator(this.data);
        this.persist();
        bus.emit('app:save', {});
    }

    reset(): void {
        this.data = createDefault();
        this.persist();
        bus.emit('app:save', {});
    }

    private load(): SaveData {
        const storage = resolveStorage();
        if (storage === null) {
            return createDefault();
        }

        let text: string | null = null;
        try {
            text = storage.getItem(SAVE_KEY);
        } catch (err) {
            warn('[SaveService] 读取存档失败，使用默认存档', err);
            return createDefault();
        }
        if (text === null || text.length === 0) {
            return createDefault();
        }

        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch (err) {
            warn('[SaveService] 存档 JSON 损坏，使用默认存档', err);
            return createDefault();
        }

        const data = sanitize(parsed);
        if (this.migrate(data)) {
            this.persistData(data);
        }
        return data;
    }

    /** 返回是否发生了迁移（迁移结果需要立即落盘） */
    private migrate(data: SaveData): boolean {
        if (data.version > CURRENT_VERSION) {
            warn(
                `[SaveService] 存档版本 ${data.version} 高于当前版本 ${CURRENT_VERSION}，按当前结构读取`,
            );
            return false;
        }

        let migrated = false;
        while (data.version < CURRENT_VERSION) {
            const step = MIGRATIONS[data.version];
            if (step === undefined) {
                // 没有对应迁移函数时透传，只提升版本号
                data.version = CURRENT_VERSION;
                return true;
            }
            step(data);
            data.version += 1;
            migrated = true;
        }
        return migrated;
    }

    private persist(): void {
        this.persistData(this.data);
    }

    private persistData(data: SaveData): void {
        const storage = resolveStorage();
        if (storage === null) {
            return;
        }
        try {
            storage.setItem(SAVE_KEY, JSON.stringify(data));
        } catch (err) {
            warn('[SaveService] 写入存档失败', err);
        }
    }
}
