import { Boom } from '@hapi/boom';
import { DEFAULT_CONNECTION_CONFIG } from '../Defaults/index.js';
import { DisconnectReason } from '../Types/index.js';
import { resolvePairingBrowser } from '../Utils/browser-utils.js';
import { makeCommunitiesSocket } from './communities.js';
import { withNoxstraHelpers } from './noxstra-helpers.js';
// export the last socket layer
const makeWASocket = (config) => {
    const newConfig = {
        ...DEFAULT_CONNECTION_CONFIG,
        ...config
    };
    // Pairing Android langsung ditolak server 516; pairing awal pakai
    // identitas Safari, koneksi berikutnya Android lagi (lihat
    // resolvePairingBrowser). Browser asli tidak diubah di config user.
    const { browser: effectiveBrowser, pairingWithSafari } = resolvePairingBrowser(newConfig.browser, newConfig.auth?.creds, {
        pairWithSafariFirst: newConfig.pairWithSafariFirst !== false
    });
    if (pairingWithSafari) {
        newConfig.browser = effectiveBrowser;
        newConfig.logger?.info?.('belum registered: pairing memakai identitas Safari, setelah pairing koneksi berikutnya Android');
    }
    const sock = withNoxstraHelpers(makeCommunitiesSocket(newConfig));
    if (pairingWithSafari) {
        // Normalnya server sendiri menutup pairing sukses dengan
        // restartRequired (515) dan handler bot membuat socket baru
        // (yang kini Android). Kalau koneksi malah open di identitas
        // Safari, picu restartRequired sendiri setelah jeda singkat
        // agar creds.update sempat tersimpan handler bot.
        let isNewLogin = false;
        sock.ev.on('connection.update', ({ connection, isNewLogin: fresh }) => {
            if (fresh) {
                isNewLogin = true;
            }
            if (connection === 'open' && isNewLogin) {
                isNewLogin = false;
                setTimeout(() => {
                    sock.end(new Boom('Restart Required', { statusCode: DisconnectReason.restartRequired })).catch(() => { });
                }, 1000).unref?.();
            }
        });
    }
    // the socket layers copy each other with `...sock`, which turns getters into the
    // value they had when the socket was created; define the live ones on the final object
    const { creds } = sock.authState;
    return Object.defineProperties(sock, {
        user: {
            get: () => creds.me,
            enumerable: true,
            configurable: true
        },
        status: {
            get: sock.getStatus,
            enumerable: true,
            configurable: true
        }
    });
};
export default makeWASocket;
