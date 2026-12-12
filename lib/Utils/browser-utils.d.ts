import type { BrowsersMap } from '../Types/index.js';
export declare const Browsers: BrowsersMap;
export declare const getPlatformId: (browser: string) => string;
export declare const isAndroidBrowser: (browser?: [string, string, string]) => boolean;
export declare const resolvePairingBrowser: (browser: [string, string, string], creds: { registered?: boolean; account?: unknown } | undefined, opts?: { pairWithSafariFirst?: boolean }) => { browser: [string, string, string]; pairingWithSafari: boolean };
