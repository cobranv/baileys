import { isLidUser, isPnUser, jidNormalizedUser } from '../WABinary/jid-utils.js';

/**
 * @noxstra/baileys helpers: LID/PN resolution and group-admin checks.
 *
 * WhatsApp groups increasingly address participants by LID (@lid) instead of
 * phone-number JID (@s.whatsapp.net), and group metadata may carry either
 * form plus the other one in `phoneNumber` / `lid`. Comparing a single JID
 * string is therefore unreliable -- the classic "bot is already admin but
 * is told to become admin" bug. These helpers resolve every identity form
 * a user can appear in and match participants against all of them.
 */

/** Normalize a phone number, PN JID, or LID JID to a bare user JID. */
export const normalizeUserJid = (input) => {
    if (!input || typeof input !== 'string') {
        return null;
    }
    const value = input.trim();
    if (!value) {
        return null;
    }
    if (value.includes('@')) {
        const normalized = jidNormalizedUser(value);
        return normalized || null;
    }
    const digits = value.replace(/\D/g, '');
    return digits ? `${digits}@s.whatsapp.net` : null;
};

/** True when a group participant record carries any admin flag form. */
export const participantIsAdmin = (participant) => {
    if (!participant) {
        return false;
    }
    return (participant.admin === 'admin' ||
        participant.admin === 'superadmin' ||
        participant.admin === true ||
        participant.isAdmin === true ||
        participant.isSuperAdmin === true);
};

/** True when a group participant record is the group superadmin/owner. */
export const participantIsSuperAdmin = (participant) => {
    if (!participant) {
        return false;
    }
    return participant.admin === 'superadmin' || participant.isSuperAdmin === true;
};

/** Every JID form a participant record identifies, normalized. */
export const participantJids = (participant) => {
    if (!participant) {
        return [];
    }
    const jids = [participant.id, participant.phoneNumber, participant.lid]
        .map(normalizeUserJid)
        .filter(Boolean);
    return [...new Set(jids)];
};

const enrichParticipant = (participant) => {
    if (!participant) {
        return null;
    }
    const jids = participantJids(participant);
    const pn = jids.find(isPnUser) || null;
    const lid = jids.find(isLidUser) || null;
    return {
        ...participant,
        pn,
        phoneNumber: participant.phoneNumber || pn || undefined,
        lid: participant.lid || lid || undefined,
        isAdmin: participantIsAdmin(participant),
        isSuperAdmin: participantIsSuperAdmin(participant)
    };
};

/**
 * Attach the NoXstra helpers to a socket that already exposes
 * `groupMetadata`, `signalRepository.lidMapping`, and `authState`.
 */
export const withNoxstraHelpers = (sock) => {
    const lidMapping = () => sock.signalRepository?.lidMapping;

    const getPnJid = async (input) => {
        const jid = normalizeUserJid(input);
        if (!jid) {
            return null;
        }
        if (isPnUser(jid)) {
            return jid;
        }
        if (isLidUser(jid)) {
            try {
                const pn = await lidMapping()?.getPNForLID(jid);
                return pn ? normalizeUserJid(pn) : null;
            }
            catch {
                return null;
            }
        }
        return null;
    };

    const getLidJid = async (input) => {
        const jid = normalizeUserJid(input);
        if (!jid) {
            return null;
        }
        if (isLidUser(jid)) {
            return jid;
        }
        if (isPnUser(jid)) {
            try {
                const lid = await lidMapping()?.getLIDForPN(jid);
                return lid ? normalizeUserJid(lid) : null;
            }
            catch {
                return null;
            }
        }
        return null;
    };

    /**
     * Resolve any user identity (number, PN JID, or LID JID) to every form
     * known for it: `{ jid, pn, lid, phoneNumber }`. Unknown forms are null.
     */
    const resolveJid = async (input) => {
        const jid = normalizeUserJid(input);
        if (!jid) {
            return { jid: null, pn: null, lid: null, phoneNumber: null };
        }
        const [pn, lid] = await Promise.all([getPnJid(jid), getLidJid(jid)]);
        return {
            jid,
            pn,
            lid,
            phoneNumber: pn ? pn.split('@')[0] : null
        };
    };

    /** True when two identities (number / PN JID / LID JID) are one user. */
    const areSameUser = async (a, b) => {
        const [ra, rb] = await Promise.all([resolveJid(a), resolveJid(b)]);
        const left = new Set([ra.jid, ra.pn, ra.lid].filter(Boolean));
        return [rb.jid, rb.pn, rb.lid].some(jid => jid && left.has(jid));
    };

    const learnMappings = async (participants) => {
        const pairs = (participants || [])
            .map(p => {
                const jids = participantJids(p);
                const pn = jids.find(isPnUser);
                const lid = jids.find(isLidUser);
                return pn && lid ? { lid, pn } : null;
            })
            .filter(Boolean);
        if (pairs.length) {
            try {
                await lidMapping()?.storeLIDPNMappings(pairs);
            }
            catch {
                // mapping cache is best-effort; matching below does not need it
            }
        }
    };

    const toMetadata = async (group) => {
        if (group && typeof group === 'object' && Array.isArray(group.participants)) {
            return group;
        }
        return sock.groupMetadata(group);
    };

    const identitySet = async (target) => {
        const me = sock.authState?.creds?.me;
        const isMe = !target;
        const input = target || me?.id;
        const resolved = await resolveJid(input);
        const identities = new Set([resolved.jid, resolved.pn, resolved.lid].filter(Boolean));
        if (isMe && me) {
            for (const value of [me.id, me.lid, me.phoneNumber]) {
                const normalized = normalizeUserJid(value);
                if (normalized) {
                    identities.add(normalized);
                }
            }
            // the bot's own LID/PN pair may only be known through the store
            for (const value of [...identities]) {
                const extra = await resolveJid(value);
                if (extra.pn) {
                    identities.add(extra.pn);
                }
                if (extra.lid) {
                    identities.add(extra.lid);
                }
            }
        }
        return identities;
    };

    /**
     * Find a participant in a group by number, PN JID, or LID JID.
     * Omit `target` to look up the bot itself. `group` may be a group JID
     * (metadata is fetched fresh) or an already-fetched metadata object.
     * Returns the participant enriched with `pn`, `lid`, `isAdmin`, and
     * `isSuperAdmin`, or null when they are not in the group.
     */
    const getParticipant = async (group, target) => {
        const metadata = await toMetadata(group);
        const participants = metadata?.participants || [];
        await learnMappings(participants);
        const identities = await identitySet(target);
        if (!identities.size) {
            return null;
        }
        const found = participants.find(p => participantJids(p).some(jid => identities.has(jid)));
        return enrichParticipant(found || null);
    };

    /** True when `target` (default: the bot itself) is a group admin. */
    const isGroupAdmin = async (group, target) => {
        const participant = await getParticipant(group, target);
        return !!participant?.isAdmin;
    };

    /** True when the bot itself is an admin of the group. */
    const isBotAdmin = async (group) => isGroupAdmin(group);

    /** All group admins, enriched like `getParticipant` results. */
    const getGroupAdmins = async (group) => {
        const metadata = await toMetadata(group);
        const participants = metadata?.participants || [];
        await learnMappings(participants);
        return participants.filter(participantIsAdmin).map(enrichParticipant);
    };

    // WhatsApp mengosongkan url/mediaKey (dan teks) view-once di
    // quotedMessage, jadi simpan pesan asli saat diterima untuk dibuka
    // nanti via .rvo. Semua pesan masuk di-cache tanpa syarat (maks 500):
    // menyaring hanya yang terdeteksi view-once terbukti bisa meleset
    // (bentuk wrapper/flag bervariasi, termasuk kiriman nomor sendiri).
    const viewOnceCache = new Map();
    const viewOnceDebug = { seen: 0, last: '' };
    const cacheViewOnce = (messages) => {
        for (const msg of messages || []) {
            viewOnceDebug.seen++;
            try {
                if (!msg?.key?.id || (!msg.message && !msg.messageStubType)) {
                    continue;
                }
                // Stub tanpa isi (mis. CIPHERTEXT view_once_unavailable_fanout
                // di web companion) tetap di-cache untuk dump diagnostik.
                const raw = JSON.stringify(msg.message || {});
                if (/viewOnce/i.test(raw)) {
                    viewOnceDebug.last = Object.keys(msg.message).join('+') +
                        ' fromMe=' + !!msg.key?.fromMe +
                        ' mk=' + /mediaKey/.test(raw) +
                        ' txt=' + (msg.message?.extendedTextMessage?.text?.length ?? '-') +
                        ' id=' + String(msg.key.id).slice(0, 8) +
                        ' ' + describeViewOnceShape(msg.message);
                }
                viewOnceCache.set(msg.key.id, msg);
                if (viewOnceCache.size > 500) viewOnceCache.delete(viewOnceCache.keys().next().value);
            } catch { /* abaikan */ }
        }
    };
    // messages.upsert mencakup type notify DAN append (termasuk fromMe /
    // deviceSentMessage dari nomor sendiri); history sync dan update
    // (edit/re-upload) juga di-cache. Tidak ada penyaringan fromMe.
    sock.ev?.on?.('messages.upsert', ({ messages }) => cacheViewOnce(messages));
    sock.ev?.on?.('messaging-history.set', ({ messages }) => cacheViewOnce(messages));
    sock.ev?.on?.('messages.update', (updates) => cacheViewOnce(
        (updates || []).filter(u => u?.update?.message).map(u => ({ key: u.key, message: u.update.message, messageTimestamp: u.update.messageTimestamp }))
    ));

    return {
        ...sock,
        __noxstraViewOnceCache: viewOnceCache,
        __noxstraViewOnceDebug: viewOnceDebug,
        resolveJid,
        getPnJid,
        getLidJid,
        areSameUser,
        getParticipant,
        isGroupAdmin,
        isBotAdmin,
        getGroupAdmins,
        sendImageAsStickerAudio: (jid, image, audio, quoted, options) =>
            sendStickerAudio(sock, 'image', jid, image, audio, quoted, options),
        sendVideoAsStickerAudio: (jid, video, audio, quoted, options) =>
            sendStickerAudio(sock, 'video', jid, video, audio, quoted, options),
        readViewOnce: (message, options) => readViewOnce({ ...sock, __noxstraViewOnceCache: viewOnceCache, resolveJid }, message, options),
        sendImageAsSticker: (jid, image, quoted, options) => sendAsSticker(sock, 'image', jid, image, quoted, options),
        sendVideoAsSticker: (jid, video, quoted, options) => sendAsSticker(sock, 'video', jid, video, quoted, options)
    };
};

/* ------------------------------------------------------------------ */
/* Audio stickers: sock.sendImageAsStickerAudio / sendVideoAsStickerAudio */
/* ------------------------------------------------------------------ */

const resolveMediaBuffer = async (input, label) => {
    if (Buffer.isBuffer(input)) {
        return input;
    }
    if (input instanceof Uint8Array) {
        return Buffer.from(input);
    }
    if (typeof input === 'string') {
        if (/^data:.*?;base64,/i.test(input)) {
            return Buffer.from(input.split(',')[1], 'base64');
        }
        if (/^https?:\/\//i.test(input)) {
            const res = await fetch(input);
            if (!res.ok) {
                throw new Error(`${label} download failed: HTTP ${res.status}`);
            }
            return Buffer.from(await res.arrayBuffer());
        }
        const { readFile } = await import('node:fs/promises');
        return readFile(input);
    }
    if (input && typeof input === 'object' && 'url' in input) {
        return resolveMediaBuffer(input.url, label);
    }
    throw new Error(`${label} must be a Buffer, file path, data URI, or http(s) URL`);
};

const runFfmpeg = async (args, options) => {
    const { execFile } = await import('node:child_process');
    const ffmpegPath = options.ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg';
    return new Promise((resolve, reject) => {
        execFile(ffmpegPath, args, { maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
            if (error) {
                error.message = `ffmpeg failed (${ffmpegPath}): ${String(stderr || error.message).slice(-600)}`;
                reject(error);
            }
            else {
                resolve({ stdout, stderr });
            }
        });
    });
};

const withTempFiles = async (fn) => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = await mkdtemp(join(tmpdir(), 'noxstra-sticker-'));
    try {
        return await fn(dir);
    }
    finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
};

const isWebp = (buffer) => buffer?.length > 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';

const isAnimatedWebpBuffer = (buffer) => isWebp(buffer) &&
    ((buffer.toString('ascii', 12, 16) === 'VP8X' && (buffer[20] & 0x02) !== 0) ||
        buffer.includes(Buffer.from('ANIM')));

const stickerExif = (packname, author, emojis) => {
    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': 'com.noxstra.baileys.audiosticker',
        'sticker-pack-name': String(packname ?? ''),
        'sticker-pack-publisher': String(author ?? ''),
        emojis: emojis?.length ? emojis : ['🔊']
    }), 'utf-8');
    const header = Buffer.from([
        0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x16, 0x00, 0x00, 0x00
    ]);
    const exif = Buffer.concat([header, json]);
    exif.writeUIntLE(json.length, 14, 4);
    return exif;
};

/** Insert/replace the EXIF chunk of a WebP buffer (sticker pack metadata). */
export const addStickerExif = (webpBuffer, packname, author, emojis) => {
    if (!isWebp(webpBuffer)) {
        return webpBuffer;
    }
    const exifData = stickerExif(packname, author, emojis);
    const chunks = [];
    let offset = 12;
    let hasVp8x = false;
    const animated = isAnimatedWebpBuffer(webpBuffer);
    while (offset + 8 <= webpBuffer.length) {
        const id = webpBuffer.toString('ascii', offset, offset + 4);
        const size = webpBuffer.readUInt32LE(offset + 4);
        const end = Math.min(webpBuffer.length, offset + 8 + size + (size % 2));
        if (id === 'VP8X') {
            hasVp8x = true;
        }
        if (id !== 'EXIF') {
            chunks.push({ id, raw: Buffer.from(webpBuffer.subarray(offset, end)) });
        }
        offset = end;
    }
    if (!hasVp8x) {
        const vp8x = Buffer.alloc(18);
        vp8x.write('VP8X', 0, 4, 'ascii');
        vp8x.writeUInt32LE(10, 4);
        vp8x[8] = 0x18 | (animated ? 0x02 : 0);
        vp8x.writeUIntLE(511, 12, 3);
        vp8x.writeUIntLE(511, 15, 3);
        chunks.unshift({ id: 'VP8X', raw: vp8x });
    }
    else {
        const vp8x = chunks.find(c => c.id === 'VP8X');
        if (vp8x && vp8x.raw.length >= 18) {
            vp8x.raw[8] |= 0x08 | (animated ? 0x02 : 0);
        }
    }
    const exifHeader = Buffer.alloc(8);
    exifHeader.write('EXIF', 0, 4, 'ascii');
    exifHeader.writeUInt32LE(exifData.length, 4);
    const pad = exifData.length % 2 ? Buffer.from([0]) : Buffer.alloc(0);
    chunks.push({ id: 'EXIF', raw: Buffer.concat([exifHeader, exifData, pad]) });
    const body = Buffer.concat(chunks.map(c => c.raw));
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 4, 'ascii');
    header.writeUInt32LE(body.length + 4, 4);
    header.write('WEBP', 8, 4, 'ascii');
    return Buffer.concat([header, body]);
};

const imageToStickerWebp = async (buffer, options) => {
    if (isWebp(buffer) && !isAnimatedWebpBuffer(buffer)) {
        return buffer;
    }
    return withTempFiles(async (dir) => {
        const { writeFile, readFile } = await import('node:fs/promises');
        const { join } = await import('node:path');
        const input = join(dir, 'input');
        const output = join(dir, 'sticker.webp');
        await writeFile(input, buffer);
        await runFfmpeg([
            '-y', '-i', input, '-frames:v', '1',
            '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1',
            '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(options.quality ?? 80), '-an', output
        ], options);
        return readFile(output);
    });
};

const videoToStickerWebp = async (buffer, options) => {
    // Stiker animasi di atas ~500KB sering gagal didownload / kena
    // protobuf size limit saat relay ke grup, jadi batas defaultnya segitu.
    const maxBytes = options.maxStickerBytes ?? 500 * 1024;
    if (isAnimatedWebpBuffer(buffer)) {
        if (buffer.length > maxBytes) {
            throw new Error(`sticker too large: ${buffer.length} bytes exceeds maxStickerBytes ${maxBytes}; shorten the video or lower fps/quality`);
        }
        return buffer;
    }
    const maxDuration = options.maxDuration ?? 60;
    return withTempFiles(async (dir) => {
        const { writeFile, readFile } = await import('node:fs/promises');
        const { join } = await import('node:path');
        const input = join(dir, 'input');
        const output = join(dir, 'sticker.webp');
        await writeFile(input, buffer);
        // Profil selalu menurun dari fps/quality yang diminta (atau default),
        // supaya fps/quality eksplisit tidak mematikan fallback ukuran.
        const startFps = Math.max(1, options.fps ?? 10);
        const startQuality = Math.max(5, Math.min(100, options.quality ?? 50));
        // [fps, quality, ukuran sisi]: dimensi ikut turun di profil akhir,
        // karena fps/quality saja tidak cukup buat video ramai/panjang.
        const scaled = [[1, 512], [0.8, 512], [0.65, 448], [0.5, 384], [0.4, 320]].map(([f, size]) => [
            Math.max(4, Math.round(startFps * f)),
            Math.max(5, Math.round(startQuality * f)),
            size
        ]);
        const aggressive = [[8, 24, 320], [6, 16, 256], [5, 10, 224], [4, 6, 192]];
        const profiles = [];
        for (const profile of [...scaled, ...aggressive]) {
            const last = profiles[profiles.length - 1];
            if (!last || (profile[0] <= last[0] && profile[1] <= last[1] && profile[2] <= last[2]
                && (profile[0] < last[0] || profile[1] < last[1] || profile[2] < last[2]))) {
                profiles.push(profile);
            }
        }
        let webp = null;
        for (const [fps, quality, size] of profiles) {
            await runFfmpeg([
                '-y', '-i', input, '-t', String(maxDuration),
                '-vf', `fps=${fps},scale=${size}:${size}:force_original_aspect_ratio=decrease,format=rgba,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1`,
                '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '6',
                '-q:v', String(quality), '-loop', '0', '-preset', 'picture', '-an', '-vsync', '0', output
            ], options);
            webp = await readFile(output);
            if (webp.length <= maxBytes) {
                return webp;
            }
        }
        throw new Error(`sticker too large: ${webp.length} bytes exceeds maxStickerBytes ${maxBytes} even at lowest fps/quality; shorten the video (maxDuration) or raise maxStickerBytes`);
    });
};

const audioToOggOpus = async (buffer, options) => {
    const maxDuration = options.maxDuration ?? 60;
    return withTempFiles(async (dir) => {
        const { writeFile, readFile } = await import('node:fs/promises');
        const { join } = await import('node:path');
        const input = join(dir, 'input');
        const output = join(dir, 'audio.ogg');
        await writeFile(input, buffer);
        const { stderr } = await runFfmpeg([
            '-y', '-i', input, '-vn', '-map', '0:a:0', '-t', String(maxDuration),
            '-af', 'aresample=48000:async=1:first_pts=0',
            '-c:a', 'libopus', '-b:a', options.audioBitrate ?? '48k', '-vbr', 'on',
            '-compression_level', '10', '-ac', '1', '-ar', '48000',
            '-application', 'audio', '-avoid_negative_ts', 'make_zero', '-f', 'ogg', output
        ], options);
        const ogg = await readFile(output);
        if (!ogg.length) {
            throw new Error('audio track is empty');
        }
        const times = [...String(stderr).matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
        const last = times[times.length - 1];
        const seconds = last
            ? Math.max(1, Math.min(maxDuration, Math.round(+last[1] * 3600 + +last[2] * 60 + +last[3])))
            : 1;
        const waveform = Buffer.alloc(64);
        for (let i = 0; i < waveform.length; i++) {
            waveform[i] = 18 + (ogg[(i * 19 + 7) % ogg.length] % 76);
        }
        return { ogg, seconds, waveform };
    });
};

/**
 * Send an audio sticker: one message whose sticker carries an audio track
 * (`audioStickerMessage` wrapping a sticker with an inner `audioMessage`).
 * `kind` is 'image' for a static sticker or 'video' for an animated one.
 * Media inputs may be Buffers, file paths, data URIs, or http(s) URLs.
 * Requires ffmpeg on PATH (or `options.ffmpegPath` / FFMPEG_PATH).
 */
export const sendStickerAudio = async (sock, kind, jid, media, audio, quoted, options = {}) => {
    if (quoted && typeof quoted === 'object' && !quoted.key && !quoted.message && !quoted.remoteJid) {
        options = quoted;
        quoted = options.quoted;
    }
    const [mediaBuffer, audioBuffer] = await Promise.all([
        resolveMediaBuffer(media, kind),
        resolveMediaBuffer(audio, 'audio')
    ]);
    const rawWebp = kind === 'video'
        ? await videoToStickerWebp(mediaBuffer, options)
        : await imageToStickerWebp(mediaBuffer, options);
    const sticker = options.packname === false
        ? rawWebp
        : addStickerExif(rawWebp, options.packname ?? 'NoXstra Assistant', options.author ?? '', options.emojis);
    const isAnimated = isAnimatedWebpBuffer(sticker);
    const { ogg, seconds, waveform } = await audioToOggOpus(audioBuffer, options);

    const { prepareWAMessageMedia } = await import('../Utils/messages.js');
    const upload = sock.waUploadToServer;
    const [{ audioMessage }, prepared] = await Promise.all([
        prepareWAMessageMedia(
            { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true },
            { upload }
        ),
        prepareWAMessageMedia({ sticker, isAnimated }, { upload })
    ]);
    audioMessage.seconds = seconds;
    audioMessage.ptt = true;
    audioMessage.mimetype = 'audio/ogg; codecs=opus';
    if (!audioMessage.waveform?.length) {
        audioMessage.waveform = waveform;
    }
    prepared.stickerMessage.isAnimated = isAnimated;
    prepared.stickerMessage.audioMessage = audioMessage;
    if (quoted?.key) {
        prepared.stickerMessage.contextInfo = {
            stanzaId: quoted.key.id,
            participant: quoted.key.participant || quoted.key.remoteJid,
            quotedMessage: quoted.message
        };
    }
    const { randomBytes } = await import('node:crypto');
    const payload = {
        audioStickerMessage: { message: prepared },
        messageContextInfo: { messageSecret: randomBytes(32) }
    };
    const messageId = await sock.relayMessage(jid, payload, options.relayOptions || {});
    return { messageId, sticker, isAnimated, seconds };
};

/* ------------------------------------------------------------------ */
/* View-once: sock.readViewOnce                                       */
/* ------------------------------------------------------------------ */

const VIEW_ONCE_WRAPPERS = [
    'viewOnceMessageV2Extension',
    'viewOnceMessageV2',
    'viewOnceMessage',
    'ephemeralMessage',
    'documentWithCaptionMessage',
    'editedMessage',
    // kiriman nomor sendiri dari HP lain bisa masih terbungkus ini
    // (mis. dari history sync / quoted), isinya pesan aslinya
    'deviceSentMessage'
];

const MEDIA_TYPES = {
    imageMessage: 'image',
    videoMessage: 'video',
    audioMessage: 'audio',
    stickerMessage: 'sticker',
    documentMessage: 'document'
};

/**
 * Unwrap a view-once message in any of its forms: a full WAMessage, a
 * quoted-message object (`m.quoted` style, incl. `fakeObj`), raw message
 * content, viewOnceMessage / V2 / V2Extension / ephemeral wrappers, or a
 * plain media message flagged `viewOnce: true`.
 * Returns `{ type, media, caption, mimetype, key }` or null.
 */
export const unwrapViewOnce = (message) => {
    if (!message || typeof message !== 'object') {
        return null;
    }
    let content = message.message || message.fakeObj?.message || message;
    // quoted media carried in contextInfo of a reply
    const contextInfo = content?.extendedTextMessage?.contextInfo ||
        content?.imageMessage?.contextInfo ||
        content?.videoMessage?.contextInfo;
    if (contextInfo?.quotedMessage && !VIEW_ONCE_WRAPPERS.some(w => content[w])) {
        const quoted = unwrapViewOnce({ message: contextInfo.quotedMessage, key: message.key });
        if (quoted) {
            return quoted;
        }
    }
    let wrapped = false;
    for (let depth = 0; depth < 8 && content; depth++) {
        const wrapper = VIEW_ONCE_WRAPPERS.find(w => content[w]?.message);
        if (!wrapper) {
            break;
        }
        if (wrapper.startsWith('viewOnce')) {
            wrapped = true;
        }
        content = content[wrapper].message;
    }
    if (!content || typeof content !== 'object') {
        return null;
    }
    for (const [messageType, type] of Object.entries(MEDIA_TYPES)) {
        const media = content[messageType];
        if (media && (wrapped || media.viewOnce)) {
            return {
                type,
                media,
                caption: media.caption || '',
                mimetype: media.mimetype || null,
                seconds: media.seconds || null,
                ptt: !!media.ptt,
                key: message.key || null
            };
        }
    }
    const ext = content.extendedTextMessage;
    if (ext?.viewOnce && ext.text) {
        return { type: 'text', media: ext, text: ext.text, caption: '', key: message.key || null };
    }
    if (message.mtype === 'extendedTextMessage' && message.viewOnce && message.text) {
        return { type: 'text', media: message, text: message.text, caption: '', key: message.key || null };
    }
    // m.quoted style objects sometimes expose the media directly
    if (message.msg && (message.msg.viewOnce || /viewOnce/i.test(message.mtype || ''))) {
        const type = /video/i.test(message.mtype || message.msg.mimetype || '')
            ? 'video'
            : /audio/i.test(message.mtype || message.msg.mimetype || '')
                ? 'audio'
                : 'image';
        return {
            type,
            media: message.msg,
            caption: message.msg.caption || '',
            mimetype: message.msg.mimetype || null,
            seconds: message.msg.seconds || null,
            ptt: !!message.msg.ptt,
            key: message.key || null
        };
    }
    return null;
};

/** True when the message carries view-once media. */
export const isViewOnce = (message) => !!unwrapViewOnce(message);

// Bentuk pesan untuk debug last=: key di dalam pesan + path field
// viewOnce (nama field saja, tanpa isi teks/media).
const describeViewOnceShape = (message) => {
    try {
        let content = message;
        for (let depth = 0; depth < 8 && content; depth++) {
            const wrapper = VIEW_ONCE_WRAPPERS.find(w => content[w]?.message);
            if (!wrapper) break;
            content = content[wrapper].message;
        }
        const innerType = Object.keys(content || {}).find(k => k !== 'messageContextInfo') || '-';
        const innerKeys = Object.keys(content?.[innerType] || {}).slice(0, 20).join(',');
        const voPaths = [];
        const walk = (obj, path, depth) => {
            if (!obj || typeof obj !== 'object' || depth > 6 || voPaths.length >= 6) return;
            for (const [k, v] of Object.entries(obj)) {
                const p = path ? path + '.' + k : k;
                if (/viewonce/i.test(k)) voPaths.push(p + '=' + (typeof v === 'boolean' ? v : typeof v));
                if (v && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Uint8Array)) walk(v, p, depth + 1);
            }
        };
        walk(message, '', 0);
        return 'inner=' + innerType + '[' + innerKeys + '] vo=' + (voPaths.join(',') || '-');
    } catch {
        return 'inner=- vo=-';
    }
};

// Jalan tengah ekstraksi kandidat cache (1.0.20). Bukti live: pesan VO
// asli dari WhatsApp bisa TANPA flag viewOnce dan tanpa wrapper
// (extendedTextMessage+messageContextInfo, teks ada; imageMessage +
// mediaKey saja) — flag hanya muncul di quoted. Jadi flag tidak wajib:
// quoted yang membuktikan ini VO, kecocokan chat+sender+tipe+terbaru
// yang mengikat kandidatnya. Yang tetap ditolak: pesan yang MENG-QUOTE
// VO (tanda viewOnce hanya di contextInfo.quotedMessage) — itu pesan
// perintah ".rvo" sendiri, bug live 1.0.18. Kandidat bertanda viewOnce
// di luar contextInfo diberi skor lebih tinggi.
const candidateExtractViewOnce = (msg) => {
    let content = msg?.message || msg;
    let wrapped = false;
    for (let depth = 0; depth < 8 && content; depth++) {
        const wrapper = VIEW_ONCE_WRAPPERS.find(w => content[w]?.message);
        if (!wrapper) break;
        if (wrapper.startsWith('viewOnce')) wrapped = true;
        content = content[wrapper].message;
    }
    if (!content || typeof content !== 'object') return null;
    const innerType = Object.keys(content).find(k => k !== 'messageContextInfo');
    const inner = innerType ? content[innerType] : null;
    // Meng-quote VO -> bukan VO itu sendiri.
    const quoted = inner?.contextInfo?.quotedMessage;
    if (quoted && /viewonce/i.test(JSON.stringify(quoted))) return null;
    // Tanda viewOnce di luar contextInfo (skor, bukan syarat).
    const marked = (obj) => {
        if (!obj || typeof obj !== 'object') return false;
        for (const [k, v] of Object.entries(obj)) {
            if (k === 'contextInfo') continue;
            if (/viewonce/i.test(k) && v) return true;
            if (v && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Uint8Array) && marked(v)) return true;
        }
        return false;
    };
    const score = (wrapped || marked(content)) ? 2 : 1;
    for (const [messageType, type] of Object.entries(MEDIA_TYPES)) {
        const media = content[messageType];
        if (media?.mediaKey) {
            return { type, media, caption: media.caption || '', mimetype: media.mimetype || null, seconds: media.seconds || null, ptt: !!media.ptt, key: msg.key || null, score };
        }
    }
    const ext = content.extendedTextMessage;
    const text = ext?.text || (typeof content.conversation === 'string' ? content.conversation : '');
    if (text && !/^[.!/#]?(rvo|readviewonce)$/i.test(String(text).trim())) {
        return { type: 'text', media: ext || content, text, caption: '', key: msg.key || null, score };
    }
    return null;
};

// Ambil isi VO dari pesan asli di cache (exact-id maupun hasil scan).
const extractCachedViewOnce = (cached) => {
    const unwrapped = unwrapViewOnce(cached);
    if (unwrapped?.media?.mediaKey || (unwrapped?.type === 'text' && unwrapped.text)) {
        return unwrapped;
    }
    return candidateExtractViewOnce(cached) || unwrapped;
};

const jidUser = (jid) => String(jid || '').split('@')[0].split(':')[0];
const sameJidUser = (a, b) => !!a && !!b && jidUser(a) === jidUser(b);

// Timestamp pesan bisa detik, ms, string, atau Long {low, high}.
const toMillis = (ts) => {
    if (!ts) return null;
    if (typeof ts === 'object') {
        const n = Number(ts.low ?? ts.toNumber?.() ?? NaN);
        return Number.isFinite(n) && n > 0 ? (n < 1e12 ? n * 1000 : n) : null;
    }
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n < 1e12 ? n * 1000 : n;
};

// Semua bentuk identitas pengirim kandidat (PN/LID + field alt Baileys).
const senderForms = (msg) => [
    msg?.key?.participant, msg?.key?.participantAlt,
    msg?.key?.remoteJidAlt,
    msg?.key?.remoteJid && !String(msg.key.remoteJid).endsWith('@g.us') ? msg.key.remoteJid : null
].filter(Boolean);

// Cari pesan asli di cache. ID quoted (contextInfo.stanzaId) terbukti bisa
// beda dari key.id pesan asli yang diterima bot, jadi selain exact/alias id
// ada fallback scan: kandidat VO bertipe sama, diutamakan chat+sender cocok,
// lalu chat cocok, lalu sender cocok, terakhir bila hanya ada satu kandidat.
//
// 1.0.21 (bug live: bot membalas teksnya sendiri "Contoh: brat halo semua"):
// - Kandidat scan tidak boleh pesan bot sendiri (key.fromMe) kecuali
//   bertanda VO jelas (wrapper/flag, skor 2) — VO nomor sendiri via
//   deviceSentMessage tetap bisa, caption/contoh bot tidak.
// - Jalur quoted-kosong (options.quotedEmpty, reply tidak terbaca bot)
//   jauh lebih ketat: wajib chat sama + sender sama dengan pengirim
//   perintah/participant quoted (LID/PN dinormalisasi) + umur < 10 menit
//   dari perintah bila timestamp ada. Tier longgar tidak dipakai di sini.
const findCachedViewOnce = async (cache, message, options, sock) => {
    if (!cache?.size) return null;
    const id = message?.id || message?.key?.id || message?.fakeObj?.key?.id;
    if (id) {
        if (cache.has(id)) return cache.get(id);
        const lower = String(id).toLowerCase();
        for (const [key, msg] of cache) {
            const k = String(key).toLowerCase();
            if (k === lower || (Math.min(k.length, lower.length) >= 16 && (k.endsWith(lower) || lower.endsWith(k)))) {
                return msg;
            }
        }
    }
    const fakeKey = message?.fakeObj?.key || {};
    const chat = options?.chat || message?.chat || message?.key?.remoteJid || fakeKey.remoteJid || options?.sendTo;
    const sender = options?.sender || message?.sender || message?.from || message?.key?.participant || fakeKey.participant ||
        (chat && !String(chat).endsWith('@g.us') ? chat : null);
    const commandSender = options?.commandSender || null;
    const mtype = message?.mtype || '';
    const wantType = mtype === 'extendedTextMessage' ? 'text' : MEDIA_TYPES[mtype] || null;
    const quotedEmpty = !!options?.quotedEmpty;
    const commandTs = toMillis(options?.commandTimestamp || message?.timestamp || message?.messageTimestamp);
    // Pesan perintah pemicu (.rvo itu sendiri) ikut ter-cache dan
    // meng-quote VO-nya; jangan pernah menjadikannya kandidat.
    const triggerIds = new Set([
        options?.triggerId,
        options?.quoted?.key?.id,
        options?.quoted?.id
    ].filter(Boolean).map(String));
    // Identitas sender yang diterima, semua bentuk PN/LID-nya.
    const senderIds = new Set();
    for (const value of [sender, commandSender]) {
        if (!value) continue;
        senderIds.add(jidUser(value));
        try {
            const resolved = await sock?.resolveJid?.(value);
            for (const form of [resolved?.jid, resolved?.pn, resolved?.lid]) {
                if (form) senderIds.add(jidUser(form));
            }
        } catch { /* normalisasi best-effort */ }
    }
    const entries = [...cache.values()].reverse(); // terbaru dulu
    const candidates = [];
    for (const msg of entries) {
        if (msg?.key?.id && triggerIds.has(String(msg.key.id))) continue;
        const unwrapped = candidateExtractViewOnce(msg);
        if (!unwrapped) continue;
        if (wantType && unwrapped.type !== wantType) continue;
        // Pesan bot sendiri hanya boleh bila bertanda VO jelas (skor 2).
        if (msg?.key?.fromMe && (unwrapped.score || 0) < 2) continue;
        candidates.push({ msg, unwrapped });
    }
    if (!candidates.length) return null;
    const chatMatch = (c) => sameJidUser(c.msg?.key?.remoteJid, chat) ||
        sameJidUser(c.msg?.key?.remoteJidAlt, chat);
    const senderMatch = (c) => senderForms(c.msg).some(form => senderIds.has(jidUser(form)));
    // Dalam satu tier: skor tanda viewOnce tertinggi dulu, lalu terbaru
    // (candidates sudah urut terbaru-dulu, sort stabil).
    const bestIn = (list) => list.length ? [...list].sort((a, b) => (b.unwrapped.score || 0) - (a.unwrapped.score || 0))[0] : null;
    if (quotedEmpty) {
        // Tanpa quoted tidak ada bukti tipe/identitas VO: hanya kandidat
        // chat yang sama dan masih segar yang boleh dipilih, dan sender
        // harus cocok — kecuali kandidat bertanda VO jelas (skor 2, di
        // luar contextInfo): sender LID/PN yang tidak ter-resolve tidak
        // boleh menggagalkan VO yang tandanya jelas (1.0.22). Kandidat
        // tanpa tanda tetap wajib sender cocok, pesan bot biasa fromMe
        // dan pesan perintah sudah ditolak di atas.
        if (!chat || !senderIds.size) return null;
        const fresh = candidates.filter(c => {
            if (!chatMatch(c)) return false;
            if (!senderMatch(c) && (c.unwrapped.score || 0) < 2) return false;
            const ts = toMillis(c.msg?.messageTimestamp);
            if (ts && commandTs) {
                if (ts > commandTs + 60 * 1000) return false; // setelah perintah
                if (commandTs - ts > 10 * 60 * 1000) return false; // terlalu lama
            }
            return true;
        });
        return bestIn(fresh)?.msg || null;
    }
    const pick =
        bestIn(candidates.filter(c => chatMatch(c) && senderMatch(c))) ||
        bestIn(candidates.filter(c => chatMatch(c))) ||
        bestIn(candidates.filter(c => senderMatch(c))) ||
        (candidates.length === 1 ? candidates[0] : null);
    return pick?.msg || null;
};

// Dump ringkas isi cache untuk error miss (1.0.22): maks 8 entri terbaru,
// id8, tipe, fromMe, participant/remote terpotong (4 char + domain, tanpa
// nomor penuh), umur detik, skor VO, mediaKey/txtlen. Tanpa isi teks/media.
const dumpViewOnceCache = (cache, commandTs) => {
    if (!cache?.size) return 'dump=[]';
    const truncJid = (jid) => {
        if (!jid) return '-';
        const [user, domain] = String(jid).split('@');
        return '..' + user.slice(-4) + (domain ? '@' + domain : '');
    };
    const now = commandTs || Date.now();
    const rows = [...cache.values()].slice(-8).reverse().map(msg => {
        let content = msg?.message || {};
        for (let depth = 0; depth < 8 && content; depth++) {
            const wrapper = VIEW_ONCE_WRAPPERS.find(w => content[w]?.message);
            if (!wrapper) break;
            content = content[wrapper].message;
        }
        const type = Object.keys(content || {}).find(k => k !== 'messageContextInfo') ||
            (msg?.messageStubType ? 'stub' + msg.messageStubType + ':' + String(msg.messageStubParameters?.[0] || '').slice(0, 24) : '-');
        const inner = content?.[type] || {};
        const cand = candidateExtractViewOnce(msg);
        const ts = toMillis(msg?.messageTimestamp);
        const age = ts ? Math.round((now - ts) / 1000) + 's' : '-';
        const txt = inner.text ?? (typeof content?.conversation === 'string' ? content.conversation : inner.caption);
        return [
            String(msg?.key?.id || '-').slice(0, 8),
            type.replace(/Message$/, ''),
            'fm' + (msg?.key?.fromMe ? 1 : 0),
            'p=' + truncJid(msg?.key?.participant || msg?.key?.participantAlt),
            'r=' + truncJid(msg?.key?.remoteJid),
            'age=' + age,
            'sc' + (cand ? cand.score : 0),
            'mk' + (inner.mediaKey ? 1 : 0),
            'txt' + (typeof txt === 'string' ? txt.length : '-')
        ].join(':');
    });
    return 'dump=[' + rows.join(';') + ']';
};

/**
 * Download the media inside a view-once message.
 *
 * ```js
 * const { type, buffer, caption } = await sock.readViewOnce(m.quoted);
 * // or resend it as normal media in one call:
 * await sock.readViewOnce(m.quoted, { sendTo: m.chat, quoted: m });
 * ```
 *
 * Returns `{ type, buffer, mimetype, caption, seconds, ptt, media, key }`
 * plus `sent` when `options.sendTo` is given. Throws when the message is
 * not view-once media.
 */
export const readViewOnce = async (sock, message, options = {}) => {
    let unwrapped = unwrapViewOnce(message);
    if (!unwrapped?.media?.mediaKey && unwrapped?.type !== 'text') {
        const cached = await findCachedViewOnce(sock?.__noxstraViewOnceCache, message, options, sock);
        if (cached) {
            unwrapped = extractCachedViewOnce(cached) || unwrapped;
        }
    }
    if (!unwrapped || (unwrapped.type !== 'text' && !unwrapped.media?.mediaKey)) {
        // Quoted media tanpa mediaKey tidak bisa di-download (meledak
        // "Cannot read properties of null (reading 'length')" di live);
        // kalau scan cache juga miss, lempar error debug yang jelas.
        const cache = sock?.__noxstraViewOnceCache;
        const qid = message?.id || message?.key?.id || message?.fakeObj?.key?.id || '-';
        const lastIds = cache ? [...cache.keys()].slice(-3).map(k => String(k).slice(0, 8)).join(',') : '-';
        const commandTs = toMillis(options?.commandTimestamp || message?.timestamp || message?.messageTimestamp);
        throw new Error(`message is not view-once media (qid=${String(qid).slice(0, 8)} cache=${cache?.size ?? 0} lastIds=${lastIds} ${dumpViewOnceCache(cache, commandTs)})`);
    }
    if (unwrapped.type === 'text') {
        const result = { ...unwrapped, buffer: Buffer.from(unwrapped.text) };
        if (options.sendTo) {
            result.sent = await sock.sendMessage(options.sendTo, { text: unwrapped.text }, { quoted: options.quoted });
        }
        return result;
    }
    const download = options.downloader || (async (media, type) => {
        const { downloadContentFromMessage } = await import('../Utils/messages-media.js');
        const stream = await downloadContentFromMessage(media, type);
        const chunks = [];
        for await (const chunk of stream) {
            chunks.push(chunk);
        }
        return Buffer.concat(chunks);
    });
    let buffer;
    try {
        buffer = await download(unwrapped.media, unwrapped.type);
    }
    catch (error) {
        // media may have expired on the CDN; ask the sender to re-upload once
        if (sock?.updateMediaMessage && (message?.key || unwrapped.key)) {
            const refreshed = await sock.updateMediaMessage(
                message?.message ? message : { key: unwrapped.key, message: { [`${unwrapped.type}Message`]: unwrapped.media } }
            );
            const retry = unwrapViewOnce(refreshed) || unwrapped;
            buffer = await download(retry.media, retry.type);
        }
        else {
            throw error;
        }
    }
    if (!buffer?.length) {
        throw new Error('view-once media download returned no data');
    }
    const result = { ...unwrapped, buffer };
    if (options.sendTo) {
        const content = unwrapped.type === 'audio'
            ? { audio: buffer, mimetype: options.mimetype || unwrapped.mimetype || 'audio/ogg; codecs=opus', ptt: options.ptt ?? unwrapped.ptt }
            : unwrapped.type === 'sticker'
                ? { sticker: buffer }
                : { [unwrapped.type]: buffer, caption: options.caption ?? unwrapped.caption };
        result.sent = await sock.sendMessage(options.sendTo, content, { quoted: options.quoted });
    }
    return result;
};

/* ------------------------------------------------------------------ */
/* Plain stickers: sock.sendImageAsSticker / sendVideoAsSticker       */
/* ------------------------------------------------------------------ */

/**
 * Send an image or video as a sticker, the same signature bot code
 * already uses: `(jid, media, quoted, { packname, author })`.
 * Media may be a Buffer, file path, data URI, or http(s) URL.
 * Returns `{ sent, sticker, isAnimated }`.
 */
export const sendAsSticker = async (sock, kind, jid, media, quoted, options = {}) => {
    if (quoted && typeof quoted === 'object' && !quoted.key && !quoted.message && !quoted.remoteJid) {
        options = quoted;
        quoted = options.quoted;
    }
    const mediaBuffer = await resolveMediaBuffer(media, kind);
    const rawWebp = kind === 'video'
        ? await videoToStickerWebp(mediaBuffer, options)
        : await imageToStickerWebp(mediaBuffer, options);
    const sticker = options.packname === false
        ? rawWebp
        : addStickerExif(rawWebp, options.packname ?? 'NoXstra Assistant', options.author ?? '', options.emojis);
    const sent = await sock.sendMessage(jid, { sticker }, { quoted });
    return { sent, sticker, isAnimated: isAnimatedWebpBuffer(sticker) };
};
