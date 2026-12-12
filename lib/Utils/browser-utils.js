import { platform, release } from 'os';
import { proto } from 'protococktail';
const PLATFORM_MAP = {
    aix: 'AIX',
    darwin: 'Mac OS',
    win32: 'Windows',
    android: 'Android',
    freebsd: 'FreeBSD',
    openbsd: 'OpenBSD',
    sunos: 'Solaris',
    linux: undefined,
    haiku: undefined,
    cygwin: undefined,
    netbsd: undefined
};
export const Browsers = {
    ubuntu: browser => ['Ubuntu', browser, '22.04.4'],
    macOS: browser => ['Mac OS', browser, '14.4.1'],
    baileys: browser => ['Baileys', browser, '6.5.0'],
    windows: browser => ['Windows', browser, '10.0.22631'],
    android: browser => [browser, 'Android', ''],
    // Identitas Android phone: sejak Nov 2026 WhatsApp hanya fanout
    // view-once ke Android companion; web/macOS companion menerima stub
    // view_once_unavailable_fanout tanpa isi. Tuple Android urutannya
    // browser-first (['Chrome', 'Android', '15']): browser[0] jadi
    // deviceProps.os + nama browser di display pairing, browser[1]
    // menentukan platformType ANDROID_PHONE. Tuple lama
    // ['Android', 'Android', ''] + platform_id 'e' lolos companion_hello
    // tapi pairing ditutup server 516 setelah kode dimasukkan.
    androidPhone: (browser = 'Chrome') => [browser, 'Android', '15'],
    /** The appropriate browser based on your OS & release */
    appropriate: browser => [PLATFORM_MAP[platform()] || 'Ubuntu', browser, release()]
};
export const getPlatformId = (browser) => {
    const platformType = proto.DeviceProps.PlatformType[browser.toUpperCase()];
    return platformType ? platformType.toString() : '1'; //chrome
};

export const isAndroidBrowser = (browser) => !!browser?.[1]?.toLocaleLowerCase().includes('android');
/**
 * Pairing companion Android langsung ditolak server (516/401 setelah kode
 * dimasukkan, terbukti live 1.0.24/1.0.25), sedangkan pairing Safari/macOS
 * berhasil dan setelah registered koneksi Android jalan normal (view-once
 * ter-fanout). Jadi socket yang belum registered memakai identitas
 * Safari hanya untuk pairing awal; socket berikutnya (setelah
 * restartRequired 515 dari server) otomatis Android lagi karena creds
 * sudah registered/account terisi. Opt-out: pairWithSafariFirst: false.
 */
export const resolvePairingBrowser = (browser, creds, { pairWithSafariFirst = true } = {}) => {
    if (!pairWithSafariFirst || !isAndroidBrowser(browser) || !creds || creds.registered || creds.account) {
        return { browser, pairingWithSafari: false };
    }
    return { browser: Browsers.macOS('Safari'), pairingWithSafari: true };
};
