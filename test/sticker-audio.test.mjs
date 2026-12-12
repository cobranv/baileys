// Requires ffmpeg on PATH and dependencies installed (npm install). Run: npm run test:sticker-audio
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { proto } from 'protococktail';
import { withNoxstraHelpers } from '../lib/Socket/noxstra-helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noxstra-test-'));
const img = path.join(dir, 'img.png');
const vid = path.join(dir, 'vid.mp4');
const aud = path.join(dir, 'aud.mp3');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=300x200', '-frames:v', '1', img]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', vid]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'libmp3lame', aud]);

let captured;
const sock = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    waUploadToServer: async () => ({ mediaUrl: 'https://mmg.whatsapp.net/fake', directPath: '/v/fake' }),
    relayMessage: async (jid, payload) => { captured = { jid, payload }; return 'MSGID123'; }
});

for (const [fn, media, animated] of [
    ['sendImageAsStickerAudio', fs.readFileSync(img), false],
    ['sendVideoAsStickerAudio', vid, true]
]) {
    const res = await sock[fn]('120@g.us', media, aud, null, { packname: 'NoXstra', author: 'Cobra' });
    assert.equal(res.messageId, 'MSGID123');
    assert.equal(res.isAnimated, animated, fn);
    assert.ok(res.sticker.includes(Buffer.from('NoXstra')), 'exif packname');
    const buf = proto.Message.encode(proto.Message.fromObject(captured.payload)).finish();
    const sticker = proto.Message.decode(buf).audioStickerMessage.message.stickerMessage;
    assert.equal(sticker.isAnimated, animated);
    assert.equal(sticker.audioMessage.mimetype, 'audio/ogg; codecs=opus');
    assert.equal(sticker.audioMessage.ptt, true);
}
fs.rmSync(dir, { recursive: true, force: true });
console.log('audio sticker tests passed');
