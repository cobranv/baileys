import type { GroupMetadata, GroupParticipant } from '../Types/index.js';

export interface ResolvedJid {
    /** the normalized input JID, or null for unusable input */
    jid: string | null;
    /** phone-number JID (@s.whatsapp.net), when known */
    pn: string | null;
    /** LID JID (@lid), when known */
    lid: string | null;
    /** bare phone number digits, when known */
    phoneNumber: string | null;
}

export type EnrichedParticipant = GroupParticipant & {
    pn: string | null;
    isAdmin: boolean;
    isSuperAdmin: boolean;
};

export interface NoxstraHelpers {
    /** Resolve a number, PN JID, or LID JID to every known identity form. */
    resolveJid: (input: string) => Promise<ResolvedJid>;
    /** Phone-number JID for a number / PN JID / LID JID, or null. */
    getPnJid: (input: string) => Promise<string | null>;
    /** LID JID for a number / PN JID / LID JID, or null. */
    getLidJid: (input: string) => Promise<string | null>;
    /** True when two identities (number / PN JID / LID JID) are one user. */
    areSameUser: (a: string, b: string) => Promise<boolean>;
    /**
     * Find a group participant by number, PN JID, or LID JID. Omit `target`
     * for the bot itself. `group` is a group JID or fetched metadata.
     */
    getParticipant: (group: string | GroupMetadata, target?: string) => Promise<EnrichedParticipant | null>;
    /** True when `target` (default: the bot itself) is a group admin. */
    isGroupAdmin: (group: string | GroupMetadata, target?: string) => Promise<boolean>;
    /** True when the bot itself is an admin of the group. */
    isBotAdmin: (group: string | GroupMetadata) => Promise<boolean>;
    /** All group admins, enriched like `getParticipant` results. */
    getGroupAdmins: (group: string | GroupMetadata) => Promise<EnrichedParticipant[]>;
    /**
     * Send a static audio sticker from an image + audio.
     * Inputs may be Buffers, file paths, data URIs, or http(s) URLs.
     * Requires ffmpeg on PATH (or options.ffmpegPath).
     */
    sendImageAsStickerAudio: (jid: string, image: StickerAudioInput, audio: StickerAudioInput, quoted?: unknown, options?: StickerAudioOptions) => Promise<StickerAudioResult>;
    /** Send an animated audio sticker from a video + audio. */
    sendVideoAsStickerAudio: (jid: string, video: StickerAudioInput, audio: StickerAudioInput, quoted?: unknown, options?: StickerAudioOptions) => Promise<StickerAudioResult>;
    /**
     * Download view-once media. Accepts a WAMessage, an `m.quoted` style
     * object, or raw message content. Pass `options.sendTo` to resend it
     * as normal media in the same call.
     */
    readViewOnce: (message: unknown, options?: ReadViewOnceOptions) => Promise<ReadViewOnceResult>;
    /** Send an image as a static sticker. Input may be a Buffer, path, data URI, or URL. */
    sendImageAsSticker: (jid: string, image: StickerAudioInput, quoted?: unknown, options?: StickerAudioOptions) => Promise<{ sent: unknown; sticker: Buffer; isAnimated: boolean }>;
    /** Send a video as an animated sticker. */
    sendVideoAsSticker: (jid: string, video: StickerAudioInput, quoted?: unknown, options?: StickerAudioOptions) => Promise<{ sent: unknown; sticker: Buffer; isAnimated: boolean }>;
}

export declare const normalizeUserJid: (input?: string | null) => string | null;
export declare const participantIsAdmin: (participant?: GroupParticipant | null) => boolean;
export declare const participantIsSuperAdmin: (participant?: GroupParticipant | null) => boolean;
export declare const participantJids: (participant?: GroupParticipant | null) => string[];
export declare const withNoxstraHelpers: <T extends object>(sock: T) => T & NoxstraHelpers;

export type StickerAudioInput = Buffer | Uint8Array | string | { url: string };

export interface StickerAudioOptions {
    /** sticker pack name written to EXIF; false skips EXIF entirely */
    packname?: string | false;
    author?: string;
    emojis?: string[];
    /** max audio / animated-sticker duration in seconds (default 60) */
    maxDuration?: number;
    /** animated sticker frame rate (video only) */
    fps?: number;
    /** WebP quality */
    quality?: number;
    audioBitrate?: string;
    maxStickerBytes?: number;
    /** ffmpeg binary path; defaults to FFMPEG_PATH or `ffmpeg` on PATH */
    ffmpegPath?: string;
    quoted?: unknown;
    relayOptions?: Record<string, unknown>;
}

export interface StickerAudioResult {
    messageId: string;
    sticker: Buffer;
    isAnimated: boolean;
    seconds: number;
}

export declare const addStickerExif: (webpBuffer: Buffer, packname?: string, author?: string, emojis?: string[]) => Buffer;

export interface ViewOnceMedia {
    type: 'image' | 'video' | 'audio' | 'sticker' | 'document';
    media: Record<string, unknown>;
    caption: string;
    mimetype: string | null;
    seconds: number | null;
    ptt: boolean;
    key: unknown;
}

export interface ReadViewOnceOptions {
    /** resend the media as a normal message to this JID */
    sendTo?: string;
    quoted?: unknown;
    caption?: string;
    mimetype?: string;
    ptt?: boolean;
    /** custom downloader, mainly for tests */
    downloader?: (media: Record<string, unknown>, type: string) => Promise<Buffer>;
}

export interface ReadViewOnceResult extends ViewOnceMedia {
    buffer: Buffer;
    sent?: unknown;
}

export declare const unwrapViewOnce: (message: unknown) => ViewOnceMedia | null;
export declare const isViewOnce: (message: unknown) => boolean;
