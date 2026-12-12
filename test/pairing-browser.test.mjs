import assert from 'node:assert';
import { Browsers, resolvePairingBrowser } from '../lib/Utils/browser-utils.js';
const android = Browsers.androidPhone();
// belum registered + Android -> Safari
let r = resolvePairingBrowser(android, { registered: false });
assert.equal(r.pairingWithSafari, true); assert.deepEqual(r.browser, Browsers.macOS('Safari'));
// setengah pairing gagal (me ada, account belum) -> tetap Safari
r = resolvePairingBrowser(android, { registered: false, me: { id: '628@s.whatsapp.net' } });
assert.equal(r.pairingWithSafari, true);
// sudah registered -> Android
r = resolvePairingBrowser(android, { registered: true });
assert.equal(r.pairingWithSafari, false); assert.deepEqual(r.browser, android);
// QR paired: account terisi walau registered false -> Android
r = resolvePairingBrowser(android, { registered: false, account: {} });
assert.equal(r.pairingWithSafari, false); assert.deepEqual(r.browser, android);
// Safari tetap Safari, tidak ditandai
r = resolvePairingBrowser(Browsers.macOS('Safari'), { registered: false });
assert.equal(r.pairingWithSafari, false); assert.deepEqual(r.browser, Browsers.macOS('Safari'));
// opt-out
r = resolvePairingBrowser(android, { registered: false }, { pairWithSafariFirst: false });
assert.equal(r.pairingWithSafari, false); assert.deepEqual(r.browser, android);
// tanpa creds -> tidak diubah
r = resolvePairingBrowser(android, undefined);
assert.equal(r.pairingWithSafari, false);
console.log('pairing-browser ok');
