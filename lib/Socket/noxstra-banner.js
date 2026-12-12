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

/** Print the NOXSTRA banner once the socket connection opens. */
export function attachNoxstraBanner(sock, config = {}) {
    if (config.noxstraBanner === false) return sock;
    // cetak pas socket dibuat (bot run) dan sekali lagi pas berhasil connect
    console.log(chalk.blue(NOXSTRA_BANNER));
    let printedOnOpen = false;
    sock?.ev?.on?.('connection.update', ({ connection }) => {
        if (connection === 'open' && !printedOnOpen) {
            printedOnOpen = true;
            console.log(chalk.blue(NOXSTRA_BANNER));
        }
    });
    return sock;
}
