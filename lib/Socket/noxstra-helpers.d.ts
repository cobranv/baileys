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
}

export declare const normalizeUserJid: (input?: string | null) => string | null;
export declare const participantIsAdmin: (participant?: GroupParticipant | null) => boolean;
export declare const participantIsSuperAdmin: (participant?: GroupParticipant | null) => boolean;
export declare const participantJids: (participant?: GroupParticipant | null) => string[];
export declare const withNoxstraHelpers: <T extends object>(sock: T) => T & NoxstraHelpers;
