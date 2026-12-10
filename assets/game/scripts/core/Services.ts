import { PlatformAdapter } from './PlatformAdapter';
import { SaveService } from './SaveService';
import { AssetService } from './AssetService';
import { AudioService } from './AudioService';
import { AdService } from '../game/AdService';

export interface Services {
    platform: PlatformAdapter;
    save: SaveService;
    assets: AssetService;
    audio: AudioService;
    ads: AdService;
}

let instance: Services | null = null;

export function initServices(): Services {
    if (instance === null) {
        instance = {
            platform: new PlatformAdapter(),
            save: new SaveService(),
            assets: new AssetService(),
            audio: new AudioService(),
            ads: new AdService(),
        };
    }
    return instance;
}

export function services(): Services {
    if (instance === null) {
        throw new Error('services() 尚未初始化：请先调用 initServices()');
    }
    return instance;
}
