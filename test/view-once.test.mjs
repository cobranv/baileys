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

// 1.0.18: stanzaId quoted beda dari key.id pesan asli -> fallback scan cache
const ev3 = new EventEmitter();
let sent3;
const sock3 = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    ev: ev3,
    sendMessage: async (jid, content) => { sent3 = { jid, content }; return { key: { id: 'S3' } }; }
});
ev3.emit('messages.upsert', { type: 'notify', messages: [
    // VO teks di chat lain (lebih lama) — tidak boleh kepilih
    { key: { id: 'AAAA1111AAAA1111AAAA1111AAAA1111', fromMe: false, remoteJid: '628999@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'punya orang lain', viewOnce: true } } },
    // VO teks asli di chat yang benar
    { key: { id: 'BBBB2222BBBB2222BBBB2222BBBB2222', fromMe: false, remoteJid: '628222@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'isi rahasia', viewOnce: true } } },
    // VO gambar asli di grup
    { key: { id: 'CCCC3333CCCC3333CCCC3333CCCC3333', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { imageMessage: media } },
    { key: { id: 'BIASA2', fromMe: false, remoteJid: '628222@s.whatsapp.net' }, message: { conversation: 'hai' } }
]});
// quoted kosong, qid beda total dari key.id asli, chat+sender cocok
const t1 = await sock3.readViewOnce(
    { id: 'ACA3CEEA7B02CF3E8BEB32699C1C2951', mtype: 'extendedTextMessage', viewOnce: true, text: '', chat: '628222@s.whatsapp.net', sender: '628222@s.whatsapp.net' },
    { sendTo: '628222@s.whatsapp.net' }
);
assert.equal(t1.text, 'isi rahasia');
assert.equal(sent3.content.text, 'isi rahasia');
// VO media, qid beda, grup + participant cocok
const t2 = await sock3.readViewOnce(
    { id: 'DDDD4444DDDD4444DDDD4444DDDD4444', mtype: 'imageMessage', viewOnce: true, chat: '120@g.us', sender: '628222@s.whatsapp.net' },
    { downloader }
);
assert.equal(t2.type, 'image');
assert.equal(t2.buffer.toString(), 'fake-media-bytes');
// alias id beda kapital tetap ketemu exact
const t3 = await sock3.readViewOnce(
    { id: 'bbbb2222bbbb2222bbbb2222bbbb2222', mtype: 'extendedTextMessage', viewOnce: true, text: '' },
    {}
);
assert.equal(t3.text, 'isi rahasia');
// miss total: error bawa debug cache + lastIds
await assert.rejects(
    () => sock3.readViewOnce({ id: 'ZZZZ', mtype: 'videoMessage', viewOnce: true, chat: '628000@s.whatsapp.net', sender: '628000@s.whatsapp.net' }, { downloader }),
    /not view-once media \(qid=ZZZZ cache=4 lastIds=/
);
console.log('view-once 1.0.18 fallback-scan tests passed');

// 1.0.19: pesan perintah "rvo" yang meng-quote VO tidak boleh jadi kandidat
const ev4 = new EventEmitter();
let sent4;
const sock4 = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    ev: ev4,
    sendMessage: async (jid, content) => { sent4 = { jid, content }; return { key: { id: 'S4' } }; }
});
ev4.emit('messages.upsert', { type: 'notify', messages: [
    // VO teks asli
    { key: { id: 'VOASLI1', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'rahasia', viewOnce: true } } },
    // pesan perintah reply VO teks (quoted dikosongkan WhatsApp)
    { key: { id: 'CMD1', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'rvo', contextInfo: { stanzaId: 'Q1', quotedMessage: { extendedTextMessage: { text: '', viewOnce: true } } } } } },
    // VO foto asli
    { key: { id: 'VOASLI2', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { imageMessage: media } },
    // pesan perintah reply VO foto
    { key: { id: 'CMD2', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'rvo', contextInfo: { stanzaId: 'Q2', quotedMessage: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true } } } } } }
]});
// quoted VO teks kosong, qid beda -> harus "rahasia", bukan "rvo"
const u1 = await sock4.readViewOnce(
    { id: 'Q1', mtype: 'extendedTextMessage', viewOnce: true, text: '', chat: '120@g.us', sender: '628222@s.whatsapp.net' },
    { sendTo: '120@g.us', quoted: { key: { id: 'CMD1' } } }
);
assert.equal(u1.text, 'rahasia');
assert.equal(sent4.content.text, 'rahasia');
// quoted VO foto kosong -> harus download foto, bukan teks "rvo"
const u2 = await sock4.readViewOnce(
    { id: 'Q2', mtype: 'imageMessage', viewOnce: true, chat: '120@g.us', sender: '628222@s.whatsapp.net' },
    { downloader, quoted: { key: { id: 'CMD2' } } }
);
assert.equal(u2.type, 'image');
assert.equal(u2.buffer.toString(), 'fake-media-bytes');
console.log('view-once 1.0.19 command-exclusion tests passed');

// 1.0.20: VO asli TANPA flag viewOnce (bentuk live: ext+messageContextInfo,
// imageMessage+mediaKey saja) harus ketemu; perintah rvo tetap dikecualikan
const ev5 = new EventEmitter();
let sent5;
const sock5 = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    ev: ev5,
    sendMessage: async (jid, content) => { sent5 = { jid, content }; return { key: { id: 'S5' } }; }
});
ev5.emit('messages.upsert', { type: 'notify', messages: [
    // VO teks chat lain tanpa flag (lebih lama) — tidak boleh kepilih
    { key: { id: 'LAIN1', fromMe: false, remoteJid: '628999@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'lain' }, messageContextInfo: {} } },
    // VO teks asli: TANPA flag viewOnce, ada messageContextInfo
    { key: { id: 'AC41FA23AC41FA23AC41FA23AC41FA23', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'tes' }, messageContextInfo: { deviceListMetadata: {} } } },
    // perintah rvo meng-quote VO teks
    { key: { id: 'CMD5', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'rvo', contextInfo: { stanzaId: 'Q5', quotedMessage: { extendedTextMessage: { text: '', viewOnce: true } } } } } },
    // VO foto asli: imageMessage + mediaKey, TANPA flag/wrapper
    { key: { id: 'FOTO1', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { imageMessage: { ...media, viewOnce: undefined }, messageContextInfo: {} } },
    // perintah rvo meng-quote VO foto
    { key: { id: 'CMD6', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, message: { extendedTextMessage: { text: 'rvo', contextInfo: { stanzaId: 'Q6', quotedMessage: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true } } } } } }
]});
const v1 = await sock5.readViewOnce(
    { id: 'AC4B545AC36C1B847E2F8AE9489EBFE9', mtype: 'extendedTextMessage', viewOnce: true, text: '', chat: '120@g.us', sender: '628222@s.whatsapp.net' },
    { sendTo: '120@g.us', quoted: { key: { id: 'CMD5' } } }
);
assert.equal(v1.text, 'tes');
assert.equal(sent5.content.text, 'tes');
const v2 = await sock5.readViewOnce(
    { id: 'AC76916EB07A4866EAADD054F04A205E', mtype: 'imageMessage', viewOnce: true, chat: '120@g.us', sender: '628222@s.whatsapp.net' },
    { downloader, quoted: { key: { id: 'CMD6' } } }
);
assert.equal(v2.type, 'image');
assert.equal(v2.buffer.toString(), 'fake-media-bytes');
// foto quoted kosong + cache miss -> error debug jelas, bukan null length
await assert.rejects(
    () => sock5.readViewOnce({ id: 'MISS1', mtype: 'videoMessage', viewOnce: true, chat: '628000@s.whatsapp.net', sender: '628000@s.whatsapp.net' }, { downloader }),
    /not view-once media \(qid=MISS1 cache=5 lastIds=/
);
console.log('view-once 1.0.20 no-flag tests passed');

// 1.0.21: quoted kosong tidak boleh mengambil teks bot sendiri
// (live: bot membalas "Contoh: brat halo semua", bukan isi VO)
const ev6 = new EventEmitter();
let sent6;
const sock6 = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    ev: ev6,
    sendMessage: async (jid, content) => { sent6 = { jid, content }; return { key: { id: 'S6' } }; }
});
const nowSec = Math.floor(Date.now() / 1000);
ev6.emit('messages.upsert', { type: 'notify', messages: [
    // user kirim "brat"
    { key: { id: 'BRAT1', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, messageTimestamp: nowSec - 30, message: { conversation: 'brat' } },
    // bot balas contoh (fromMe, tanpa tanda VO) — tidak boleh kepilih
    { key: { id: 'BOT1', fromMe: true, remoteJid: '120@g.us' }, messageTimestamp: nowSec - 25, message: { extendedTextMessage: { text: 'Contoh: brat halo semua' } } },
    // VO teks user tanpa flag (bentuk live)
    { key: { id: 'VO6', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, messageTimestamp: nowSec - 10, message: { extendedTextMessage: { text: 'rahasia' }, messageContextInfo: {} } },
    // perintah rvo, quoted tidak terbaca
    { key: { id: 'CMD7', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, messageTimestamp: nowSec, message: { conversation: 'rvo' } }
]});
const w1 = await sock6.readViewOnce(
    { chat: '120@g.us', sender: '628222@s.whatsapp.net', viewOnce: true },
    { sendTo: '120@g.us', quoted: { key: { id: 'CMD7' } }, quotedEmpty: true, chat: '120@g.us', sender: '628222@s.whatsapp.net', commandSender: '628222@s.whatsapp.net', commandTimestamp: nowSec, triggerId: 'CMD7' }
);
assert.equal(w1.text, 'rahasia');
assert.equal(sent6.content.text, 'rahasia');
// tanpa VO user, hanya teks bot -> error debug, bukan teks bot
const ev7 = new EventEmitter();
const sock7 = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    ev: ev7,
    sendMessage: async () => ({ key: { id: 'S7' } })
});
ev7.emit('messages.upsert', { type: 'notify', messages: [
    { key: { id: 'BOT2', fromMe: true, remoteJid: '120@g.us' }, messageTimestamp: nowSec - 20, message: { extendedTextMessage: { text: 'Contoh: brat halo semua' } } },
    // teks user lain di chat sama — sender beda, tidak boleh kepilih
    { key: { id: 'LAIN6', fromMe: false, remoteJid: '120@g.us', participant: '628333@s.whatsapp.net' }, messageTimestamp: nowSec - 15, message: { extendedTextMessage: { text: 'punya orang' }, messageContextInfo: {} } },
    // VO user tapi sudah lama (>10 menit) — tidak boleh kepilih
    { key: { id: 'LAMA6', fromMe: false, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, messageTimestamp: nowSec - 3600, message: { extendedTextMessage: { text: 'basi' }, messageContextInfo: {} } }
]});
await assert.rejects(
    () => sock7.readViewOnce(
        { chat: '120@g.us', sender: '628222@s.whatsapp.net', viewOnce: true },
        { quotedEmpty: true, chat: '120@g.us', sender: '628222@s.whatsapp.net', commandSender: '628222@s.whatsapp.net', commandTimestamp: nowSec }
    ),
    /not view-once media \(qid=- cache=3 lastIds=/
);
// VO nomor sendiri deviceSentMessage fromMe bertanda tetap kebuka (quoted kosong)
const ev8 = new EventEmitter();
const sock8 = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    ev: ev8,
    sendMessage: async () => ({ key: { id: 'S8' } })
});
ev8.emit('messages.upsert', { type: 'notify', messages: [
    { key: { id: 'BOT3', fromMe: true, remoteJid: '120@g.us' }, messageTimestamp: nowSec - 20, message: { extendedTextMessage: { text: 'Contoh: brat halo semua' } } },
    { key: { id: 'VO8', fromMe: true, remoteJid: '120@g.us', participant: '628222@s.whatsapp.net' }, messageTimestamp: nowSec - 10, message: { deviceSentMessage: { destinationJid: '120@g.us', message: { extendedTextMessage: { text: 'dari nomor sendiri', viewOnce: true } } } } }
]});
const w3 = await sock8.readViewOnce(
    { chat: '120@g.us', sender: '628222@s.whatsapp.net', viewOnce: true },
    { quotedEmpty: true, chat: '120@g.us', sender: '628222@s.whatsapp.net', commandSender: '628222@s.whatsapp.net', commandTimestamp: nowSec }
);
assert.equal(w3.text, 'dari nomor sendiri');
console.log('view-once 1.0.21 quoted-empty strict tests passed');

// 1.0.22: VO bertanda jelas, sender LID vs perintah PN (mismatch) tetap
// kebuka di jalur quoted-kosong; dump cache muncul di error miss
const ev9 = new EventEmitter();
const sock9 = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    ev: ev9,
    sendMessage: async () => ({ key: { id: 'S9' } })
});
ev9.emit('messages.upsert', { type: 'append', messages: [
    { key: { id: 'BOT9', fromMe: true, remoteJid: '120@g.us' }, messageTimestamp: nowSec - 20, message: { extendedTextMessage: { text: 'Contoh: brat halo semua' } } },
    // VO teks bertanda, participant bentuk LID, perintah dari bentuk PN
    { key: { id: 'VO9AAAAA', fromMe: false, remoteJid: '120@g.us', participant: '123456789@lid' }, messageTimestamp: nowSec - 10, message: { extendedTextMessage: { text: 'isi lid', viewOnce: true }, messageContextInfo: {} } }
]});
const x1 = await sock9.readViewOnce(
    { chat: '120@g.us', sender: '628222@s.whatsapp.net', viewOnce: true },
    { quotedEmpty: true, chat: '120@g.us', sender: '628222@s.whatsapp.net', commandSender: '628222@s.whatsapp.net', commandTimestamp: nowSec }
);
assert.equal(x1.text, 'isi lid');
// miss: error membawa dump tanpa nomor penuh
await assert.rejects(
    () => sock9.readViewOnce(
        { id: 'MISS9', mtype: 'videoMessage', viewOnce: true, chat: '628000@s.whatsapp.net', sender: '628000@s.whatsapp.net' },
        { downloader, commandTimestamp: nowSec }
    ),
    (e) => /dump=\[VO9AAAAA:extendedText:fm0:p=\.\.6789@lid:r=\.\.120@g\.us:age=10s:sc2:mk0:txt7/.test(e.message) && !e.message.includes('123456789')
);
console.log('view-once 1.0.22 marked-lid + dump tests passed');
