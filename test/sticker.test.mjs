// Requires ffmpeg on PATH.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withNoxstraHelpers } from '../lib/Socket/noxstra-helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noxstra-sticker-'));
const img = path.join(dir, 'img.png');
const vid = path.join(dir, 'vid.mp4');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=300x200', '-frames:v', '1', img]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', vid]);

let sent;
const sock = withNoxstraHelpers({
    authState: { creds: { me: { id: '628111@s.whatsapp.net' } } },
    signalRepository: { lidMapping: {} },
    sendMessage: async (jid, content, opts) => { sent = { jid, content, opts }; return { key: { id: 'S1' } }; }
});

const a = await sock.sendImageAsSticker('120@g.us', fs.readFileSync(img), { key: { id: 'Q' } }, { packname: 'NoXstra', author: 'Cobra' });
assert.equal(a.isAnimated, false);
assert.equal(a.sticker.toString('ascii', 0, 4), 'RIFF');
assert.ok(a.sticker.includes(Buffer.from('NoXstra')));
assert.equal(sent.opts.quoted.key.id, 'Q');
assert.ok(Buffer.isBuffer(sent.content.sticker));

const b = await sock.sendVideoAsSticker('120@g.us', vid, null, { packname: 'NoXstra', author: 'Cobra' });
assert.equal(b.isAnimated, true);
assert.ok(b.sticker.includes(Buffer.from('ANIM')));

fs.rmSync(dir, { recursive: true, force: true });
console.log('sticker tests passed');
