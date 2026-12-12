import assert from 'node:assert';
import { withNoxstraHelpers, unwrapViewOnce, isViewOnce } from '../lib/Socket/noxstra-helpers.js';

const media = { url: 'https://mmg.whatsapp.net/fake', directPath: '/v/fake', mediaKey: Buffer.alloc(32), mimetype: 'image/jpeg', caption: 'halo', viewOnce: true };
const cases = [
    { key: { id: '1' }, message: { viewOnceMessageV2: { message: { imageMessage: media } } } },
    { key: { id: '2' }, message: { viewOnceMessage: { message: { imageMessage: media } } } },
    { key: { id: '3' }, message: { ephemeralMessage: { message: { viewOnceMessageV2Extension: { message: { imageMessage: media } } } } } },
    { key: { id: '4' }, message: { imageMessage: media } },
    { mtype: 'viewOnceMessageV2', fakeObj: { message: { viewOnceMessageV2: { message: { videoMessage: { ...media, mimetype: 'video/mp4' } } } } } },
    { key: { id: '6' }, message: { extendedTextMessage: { text: '.rvo', contextInfo: { quotedMessage: { viewOnceMessageV2: { message: { audioMessage: { ...media, mimetype: 'audio/ogg; codecs=opus', seconds: 4, ptt: true } } } } } } } }
];
for (const c of cases) {
    assert.equal(isViewOnce(c), true, JSON.stringify(Object.keys(c.message || c.fakeObj.message)));
}
assert.equal(unwrapViewOnce(cases[4]).type, 'video');
assert.equal(unwrapViewOnce(cases[5]).type, 'audio');
assert.equal(isViewOnce({ message: { conversation: 'hai' } }), false);
assert.equal(isViewOnce({ message: { imageMessage: { mimetype: 'image/jpeg' } } }), false);

let sent;
const sock = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    sendMessage: async (jid, content, opts) => { sent = { jid, content, opts }; return { key: { id: 'SENT' } }; }
});
const downloader = async () => Buffer.from('fake-media-bytes');
const res = await sock.readViewOnce(cases[0], { downloader });
assert.equal(res.type, 'image');
assert.equal(res.caption, 'halo');
assert.equal(res.buffer.toString(), 'fake-media-bytes');

const res2 = await sock.readViewOnce(cases[0], { downloader, sendTo: '120@g.us', quoted: { key: { id: 'Q' } } });
assert.equal(sent.jid, '120@g.us');
assert.equal(sent.content.caption, 'halo');
assert.ok(Buffer.isBuffer(sent.content.image));
assert.equal(res2.sent.key.id, 'SENT');

await assert.rejects(() => sock.readViewOnce({ message: { conversation: 'x' } }, { downloader }), /not view-once/);
console.log('view-once tests passed');

// 1.0.17: cache semua pesan masuk + deviceSentMessage + quoted kosong
import { EventEmitter } from 'node:events';
const ev = new EventEmitter();
let sent2;
const sock2 = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    ev,
    sendMessage: async (jid, content) => { sent2 = { jid, content }; return { key: { id: 'S2' } }; }
});
// VO gambar dari nomor sendiri: terbungkus deviceSentMessage, flag viewOnce
ev.emit('messages.upsert', { type: 'notify', messages: [
    { key: { id: 'VO1', fromMe: true, remoteJid: '120@g.us' }, message: { deviceSentMessage: { destinationJid: '120@g.us', message: { imageMessage: media } } } },
    { key: { id: 'VO2', fromMe: false, remoteJid: '120@g.us' }, message: { extendedTextMessage: { text: 'rahasia', viewOnce: true } } },
    { key: { id: 'VO3', fromMe: true, remoteJid: '120@g.us' }, message: { imageMessage: { ...media, viewOnce: undefined } } },
    { key: { id: 'BIASA', fromMe: false }, message: { conversation: 'hai' } }
]});
assert.equal(sock2.__noxstraViewOnceCache.size, 4);
// quoted kosong ala WhatsApp (tanpa url/mediaKey)
const r1 = await sock2.readViewOnce({ id: 'VO1', mtype: 'imageMessage', viewOnce: true }, { downloader });
assert.equal(r1.type, 'image');
const r2 = await sock2.readViewOnce({ id: 'VO2', mtype: 'extendedTextMessage', viewOnce: true, text: '' }, { sendTo: '120@g.us' });
assert.equal(r2.text, 'rahasia');
assert.equal(sent2.content.text, 'rahasia');
// flag viewOnce hilang di pesan asli, quoted yang menandai
const r3 = await sock2.readViewOnce({ id: 'VO3', mtype: 'imageMessage', viewOnce: true }, { downloader });
assert.equal(r3.type, 'image');
console.log('view-once 1.0.17 cache tests passed');
