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

    return {
        ...sock,
        resolveJid,
        getPnJid,
        getLidJid,
        areSameUser,
        getParticipant,
        isGroupAdmin,
        isBotAdmin,
        getGroupAdmins
    };
};
