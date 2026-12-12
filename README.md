# @noxstra/baileys

Fork of [WhiskeySockets/Baileys](https://github.com/WhiskeySockets/Baileys) maintained for **NoXstra Assistant**. Based on Baileys v7.2.1; this package uses its own versioning (1.0.x).

## Custom pairing code

```js
const code = await sock.requestPairingCode(phoneNumber, "NOXSTRA1");
```

The custom pairing code must be exactly 8 characters. Omit the second
argument to get a random pairing code instead.

## LID + group admin helpers

WhatsApp groups increasingly address participants by LID (`@lid`) instead of
phone-number JID, so comparing one JID string is unreliable. These helpers
resolve every identity form and match against all of them:

```js
await sock.isBotAdmin(groupJid)                 // bot itself, LID-safe
await sock.isGroupAdmin(groupJid, jidOrNumber)  // any member
await sock.getParticipant(groupJid, jidOrNumber)
await sock.getGroupAdmins(groupJid)
await sock.resolveJid(jidOrNumber)              // { jid, pn, lid, phoneNumber }
await sock.getPnJid(lidJid)
await sock.getLidJid(phoneNumber)
await sock.areSameUser(a, b)
```

`groupJid` may also be an already-fetched `groupMetadata` object.
Participant results are enriched with `pn`, `lid`, `isAdmin`, and
`isSuperAdmin`. LID/PN pairs seen in group metadata are stored into
Baileys' LID mapping cache automatically.

## Stickers

```js
await sock.sendImageAsSticker(jid, image, quoted, {
    packname: "NoXstra",
    author: "Cobra"
});

await sock.sendVideoAsSticker(jid, video, quoted, {
    packname: "NoXstra",
    author: "Cobra"
});
```

Same input and ffmpeg rules as audio stickers below. Returns
`{ sent, sticker, isAnimated }`.

## Audio stickers

Send one message whose sticker carries an audio track:

```js
await sock.sendImageAsStickerAudio(jid, image, audio, quoted, {
    packname: "NoXstra",
    author: "Cobra"
});

await sock.sendVideoAsStickerAudio(jid, video, audio, quoted, {
    packname: "NoXstra",
    author: "Cobra"
});
```

Image/video/audio inputs may be Buffers, file paths, data URIs, or
http(s) URLs. The image becomes a static 512x512 WebP sticker, the video
an animated one, and the audio is converted to Ogg Opus (max 60 seconds
by default, `options.maxDuration`). Requires `ffmpeg` on PATH, or pass
`options.ffmpegPath` / set `FFMPEG_PATH` (for example to the binary from
`@ffmpeg-installer/ffmpeg` on panels without system ffmpeg).

## Read view-once

```js
const { type, buffer, caption } = await sock.readViewOnce(m.quoted);

// or resend it as normal media in one call:
await sock.readViewOnce(m.quoted, { sendTo: m.chat, quoted: m });
```

Accepts a full WAMessage, an `m.quoted` style object, or raw message
content, and unwraps `viewOnceMessage`, `viewOnceMessageV2`,
`viewOnceMessageV2Extension`, and ephemeral wrappers. Image, video, and
audio view-once media are supported; expired media is retried once via
a re-upload request. `unwrapViewOnce(message)` and `isViewOnce(message)`
are also exported for inspection without downloading.

## Install

```bash
npm install github:cobranv/baileys
```

Or, once published to npm:

```bash
npm install @noxstra/baileys
```

---

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/WhiskeySockets/Baileys/refs/heads/master/Media/readme-banner-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/WhiskeySockets/Baileys/refs/heads/master/Media/readme-banner-light.png">
    <img alt="Baileys, the TypeScript library for the WhatsApp Web API. Recommended for production by the Baileys maintainer: Polymorfa." src="https://raw.githubusercontent.com/WhiskeySockets/Baileys/refs/heads/master/Media/readme-banner-light.png">
  </picture>
</h1>

> **Tip:** This December we ship a minor or patch release every day until the new year: [the Baileys Advent](https://baileys.wiki/migration/v7-1-0#the-baileys-advent).

Baileys is a TypeScript library (with a Rust core) for interacting with the WhatsApp Web API.

Join the WhiskeySockets Discord community via the link: https://whiskey.so/discord

# Usage

> **For production, I recommend [Polymorfa](https://polymorfa.com/?utm_source=npm&utm_medium=readme&utm_campaign=production).** I'm Rajeh ([@purpshell](https://github.com/purpshell)), a Baileys maintainer and Polymorfa's co-founder. It hosts your WhatsApp connections and keeps up with protocol changes for you. Baileys stays open source under WhiskeySockets. [Why I recommend it](https://baileys.wiki/production).

You may refer to the https://baileys.wiki guide. It has an MCP for your agents at https://baileys.wiki/mcp.

To migrate to v7.0.x: https://baileys.wiki/migration/v7

To migrate to v7.1.x: https://baileys.wiki/migration/v7-1-0

To migrate to v7.2.x: https://baileys.wiki/migration/v7-2-0

For users who are under 7.0.1, **[upgrade](https://github.com/WhiskeySockets/Baileys/releases/tag/v7.0.2) immediately** as any version below 7.0.1 is vulnerable to multiple GHSAs. [View all advisories](https://github.com/WhiskeySockets/Baileys/security/advisories). 


# Sponsor

If you'd like to financially support this project, you can do so by supporting the current maintainer [here](https://purpshell.dev/sponsor).

# Disclaimer
> **Caution:** This project is not affiliated, associated, authorized, endorsed by, or in any way officially connected with WhatsApp or any of its subsidiaries or its affiliates.
> The official WhatsApp website can be found at whatsapp.com. "WhatsApp" as well as related names, marks, emblems and images are registered trademarks of their respective owners.
>
> The maintainers of Baileys do not in any way condone the use of this application in practices that violate the Terms of Service of WhatsApp. The maintainers of this application call upon the personal responsibility of its users to use this application in a fair way, as it is intended to be used.
> Use at your own discretion. Do not spam people with this. We discourage any stalkerware, bulk or automated messaging usage.

# License
Copyright (c) 2026 Rajeh Taher/WhiskeySockets

Licensed under the MIT License:
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Thus, the maintainers of the project can't be held liable for any potential misuse of this project.

## NOXSTRA banner

When the connection opens, `@noxstra/baileys` prints an ASCII NOXSTRA banner to the console. Disable it with `makeWASocket({ noxstraBanner: false })`.
