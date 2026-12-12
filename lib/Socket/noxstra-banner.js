import { Chalk } from 'chalk';

// level dipaksa supaya biru tetap muncul di console panel (bukan TTY)
const chalk = new Chalk({ level: 3 });

export const NOXSTRA_BANNER = String.raw`
_   ______ _  _________________  ___ 
   / | / / __ \ |/ / ___/_  __/ __ \/   |
  /  |/ / / / /   /\__ \ / / / /_/ / /| |
 / /|  / /_/ /   |___/ // / / _, _/ ___ |
/_/ |_/\____/_/|_/____//_/ /_/ |_/_/  |_|
        @noxstra/baileys — connected
`;

/** Print the NOXSTRA banner once the socket is connected (below the startup logs). */
export function attachNoxstraBanner(sock, config = {}) {
    if (config.noxstraBanner === false) return sock;
    let printed = false;
    const print = () => {
        if (printed) return;
        printed = true;
        console.log(chalk.blue(NOXSTRA_BANNER));
    };
    sock?.ev?.on?.('connection.update', ({ connection }) => {
        if (connection === 'open') print();
    });
    // cadangan: event open kadang kelewat (listener kehapus saat reconnect),
    // jadi cek status socket berkala sampai benar-benar open
    const timer = setInterval(() => {
        try {
            if (sock?.getStatus?.() === 'open' || sock?.ws?.isOpen) {
                clearInterval(timer);
                print();
            }
        } catch { /* abaikan */ }
    }, 500);
    timer.unref?.();
    setTimeout(() => clearInterval(timer), 10 * 60 * 1000).unref?.();
    return sock;
}
