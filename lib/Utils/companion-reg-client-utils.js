export var CompanionWebClientType;
(function (CompanionWebClientType) {
    CompanionWebClientType[CompanionWebClientType["UNKNOWN"] = 0] = "UNKNOWN";
    CompanionWebClientType[CompanionWebClientType["CHROME"] = 1] = "CHROME";
    CompanionWebClientType[CompanionWebClientType["EDGE"] = 2] = "EDGE";
    CompanionWebClientType[CompanionWebClientType["FIREFOX"] = 3] = "FIREFOX";
    CompanionWebClientType[CompanionWebClientType["IE"] = 4] = "IE";
    CompanionWebClientType[CompanionWebClientType["OPERA"] = 5] = "OPERA";
    CompanionWebClientType[CompanionWebClientType["SAFARI"] = 6] = "SAFARI";
    CompanionWebClientType[CompanionWebClientType["ELECTRON"] = 7] = "ELECTRON";
    CompanionWebClientType[CompanionWebClientType["UWP"] = 8] = "UWP";
    CompanionWebClientType[CompanionWebClientType["OTHER_WEB_CLIENT"] = 9] = "OTHER_WEB_CLIENT";
})(CompanionWebClientType || (CompanionWebClientType = {}));
const BROWSER_TO_COMPANION_WEB_CLIENT = {
    Chrome: CompanionWebClientType.CHROME,
    Edge: CompanionWebClientType.EDGE,
    Firefox: CompanionWebClientType.FIREFOX,
    IE: CompanionWebClientType.IE,
    Opera: CompanionWebClientType.OPERA,
    Safari: CompanionWebClientType.SAFARI
};
const isAndroidBrowser = (browser) => browser?.[1]?.toLocaleLowerCase().includes('android');
// Tuple Android browser-first: ['Chrome', 'Android', '15'], nama browser
// ada di browser[0]. Tuple lama ['Android', 'Android', ''] tidak punya
// nama browser, anggap Chrome.
const androidBrowserName = (browser) => BROWSER_TO_COMPANION_WEB_CLIENT[browser?.[0]] ? browser[0] : 'Chrome';
export const getCompanionWebClientType = ([os, browserName]) => {
    if (isAndroidBrowser([os, browserName])) {
        return BROWSER_TO_COMPANION_WEB_CLIENT[androidBrowserName([os, browserName])];
    }
    if (browserName === 'Desktop') {
        return os === 'Windows' ? CompanionWebClientType.UWP : CompanionWebClientType.ELECTRON;
    }
    return BROWSER_TO_COMPANION_WEB_CLIENT[browserName] || CompanionWebClientType.OTHER_WEB_CLIENT;
};
export const getCompanionPlatformId = (browser) => {
    // Android companion: platform_id harus konsisten dengan display
    // "Chrome (Android)" -> '1' (CHROME). Kombinasi display Chrome +
    // platform_id 'e' (PairClientAndroid whatsmeow) + deviceProps.os
    // 'Android' lolos companion_hello (400 hilang) tapi server menutup
    // stream 516/401 setelah kode pairing dimasukkan di HP.
    return getCompanionWebClientType(browser).toString();
};
export const getCompanionPlatformDisplay = (browser) => {
    // Display name divalidasi server (format "Browser (OS)", hanya yang umum);
    // "Android (Android)" ditolak 400.
    if (isAndroidBrowser(browser)) {
        return `${androidBrowserName(browser)} (Android)`;
    }
    return `${browser[1]} (${browser[0]})`;
};
export const buildPairingQRData = (ref, noiseKeyB64, identityKeyB64, advB64, browser) => {
    return ('https://wa.me/settings/linked_devices#' +
        [ref, noiseKeyB64, identityKeyB64, advB64, getCompanionPlatformId(browser)].join(','));
};
