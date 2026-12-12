import assert from 'node:assert';
import { withNoxstraHelpers, normalizeUserJid } from '../lib/Socket/noxstra-helpers.js';

assert.equal(normalizeUserJid('+62 812-3456'), '628123456@s.whatsapp.net');
assert.equal(normalizeUserJid('628123456:5@s.whatsapp.net'), '628123456@s.whatsapp.net');
assert.equal(normalizeUserJid(''), null);

const store = new Map([['628111@s.whatsapp.net','999111@lid'],['999111@lid','628111@s.whatsapp.net']]);
const sock = withNoxstraHelpers({
  authState: { creds: { me: { id: '628111@s.whatsapp.net', lid: '999111@lid' } } },
  signalRepository: { lidMapping: {
    getLIDForPN: async pn => store.get(pn) || null,
    getPNForLID: async lid => store.get(lid) || null,
    storeLIDPNMappings: async pairs => { for (const {lid,pn} of pairs){ store.set(pn,lid); store.set(lid,pn);} }
  }},
  groupMetadata: async () => ({ id:'120@g.us', participants: [
    // bot recorded only by LID, admin flag form 'admin'
    { id:'999111@lid', phoneNumber:'628111@s.whatsapp.net', admin:'admin' },
    // member recorded by PN with lid field, superadmin
    { id:'628222@s.whatsapp.net', lid:'999222@lid', admin:'superadmin' },
    { id:'999333@lid', admin:null },
    { id:'628444@s.whatsapp.net', isAdmin:true }
  ]})
});

assert.deepEqual(await sock.resolveJid('628111'), { jid:'628111@s.whatsapp.net', pn:'628111@s.whatsapp.net', lid:'999111@lid', phoneNumber:'628111' });

assert.equal(await sock.isBotAdmin('120@g.us'), true, 'bot admin via LID record');
assert.equal(await sock.isGroupAdmin('120@g.us', '999222@lid'), true, 'superadmin via LID target');
assert.equal(await sock.isGroupAdmin('120@g.us', '628222'), true, 'superadmin via number');
assert.equal(await sock.isGroupAdmin('120@g.us', '999333@lid'), false, 'plain member');
assert.equal(await sock.isGroupAdmin('120@g.us', '628444'), true, 'isAdmin flag form');
assert.equal(await sock.getPnJid('999222@lid'), '628222@s.whatsapp.net', 'mapping learned from metadata');
assert.equal(await sock.areSameUser('628111', '999111@lid'), true);
assert.equal(await sock.areSameUser('628111', '628222'), false);
const admins = await sock.getGroupAdmins('120@g.us');
assert.equal(admins.length, 3);
assert.equal(admins[1].isSuperAdmin, true);
const me = await sock.getParticipant('120@g.us');
assert.equal(me.pn, '628111@s.whatsapp.net');
assert.equal(me.lid, '999111@lid');
assert.equal(await sock.getParticipant('120@g.us', '628999'), null);
// metadata object passed directly, no refetch
assert.equal(await sock.isBotAdmin({ participants: [{ id: '628111@s.whatsapp.net', admin: null }] }), false);
console.log('all helper tests passed');
