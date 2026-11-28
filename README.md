<p align="center"><img src="docs/media/readme/hero.png" alt="Messenger for Even Realities G2" width="100%"></p>

<p align="center"><b>Your chats on the Even Realities G2 lens.</b><br>
Read, react and reply by voice, without taking out your phone. Telegram direct, plus every network Beeper bridges.</p>

<p align="center">
<a href="#standby-a-banner-only-when-it-matters">Standby</a> ·
<a href="#reply-by-voice">Voice reply</a> ·
<a href="#react-out-loud">Spoken reactions</a> ·
<a href="#ai-quick-reply">AI quick reply</a> ·
<a href="#gallery">Gallery</a> ·
<a href="#inbox-messages-and-groups">Inbox</a> ·
<a href="#every-network">Networks</a> ·
<a href="#setup">Setup</a>
</p>

> Every clip below was recorded in the Even Hub simulator with staged chats (made-up people, drawn photos). Lens
> captures are 2× size, lit pixels on black, exactly what the glasses draw.

## Standby: a banner only when it matters

The lens stays dark. When a message you can act on arrives, a banner slides in with a 30 s countdown bar. Double tap
opens the reaction picker; one tap sends ♥ and the banner says so.

<p align="center"><img src="docs/media/readme/banner-react.gif" alt="Standby banner, double tap, reaction picker, heart sent" width="720"></p>

## Reply by voice

Hold the temple (or the R1 ring) and talk. Your words appear live while you speak; release, check the line, tap
**Send**. Nothing leaves without that tap.

<p align="center"><img src="docs/media/readme/voice-reply.gif" alt="Hold to dictate a reply, confirm, sent" width="720"></p>

## React out loud

In the picker, hold and say "thumbs up", "heart it" or "haha". Messenger shows what it heard and the emoji it picked,
and waits for your tap.

<p align="center"><img src="docs/media/readme/spoken-reaction.gif" alt="Say thumbs up, confirm the emoji, sent" width="720"></p>

## AI quick reply

Three short replies drafted by Claude from the conversation, in your tone. Swipe to one, tap, confirm, sent.

<p align="center"><img src="docs/media/readme/quick-reply.gif" alt="Quick reply: three drafts, pick one, sent" width="720"></p>

Busy groups open on a one-paragraph AI catch-up, Telegram channels get one AI line each, and any message can be
translated in place.

## Gallery

Every photo in the chat, with who sent it, when, and the caption. Swipe for older ones; a photo still on its way
shows a loading state instead of the previous picture.

<p align="center"><img src="docs/media/readme/gallery.gif" alt="Gallery: loading, photo with sender and caption, swipe to an older photo" width="720"></p>

## Inbox: Messages and Groups

People you talk to under **Messages**, big groups under **Groups** (switch in the glasses' own menu). Lists flip a
page per swipe; a thread scrolls a page per swipe with no message cursor, with day separators and your lines on the right.

<table><tr>
<td><img src="docs/media/readme/groups.gif" alt="Messages inbox, glasses menu, Groups list"></td>
<td><img src="docs/media/readme/thread.gif" alt="A thread scrolling a page per swipe"></td>
</tr></table>

## Every network

Pick the source on the phone:

- **Telegram, direct.** The app speaks MTProto to Telegram itself from the phone (gramjs over WebSockets). No server.
- **Every Beeper network**: WhatsApp, Signal, iMessage, Instagram, Messenger, LINE, SMS, LinkedIn, X, Discord, Google
  Chat, Bluesky, and Telegram too. A small relay runs next to Beeper Desktop and the phone connects to it.

Each network can show DMs and groups, DMs only, or be hidden (Discord servers are noisy: hide them). "Chosen chats
only" limits the inbox and the banners to chats you picked.

<table><tr>
<td><img src="docs/media/phone/P1-pick.png" alt="Pick a source" width="200"></td>
<td><img src="docs/media/phone/P2-telegram-phone.png" alt="Telegram sign-in" width="200"></td>
<td><img src="docs/media/phone/P5-keys.png" alt="Your own API keys" width="200"></td>
<td><img src="docs/media/phone/P6-settings.png" alt="Settings: chosen chats, speech languages" width="200"></td>
</tr></table>

## How it works

<p align="center"><img src="docs/media/readme/architecture.png" alt="Architecture: G2 glasses, Messenger WebView on the phone, Telegram direct, relay to Beeper Desktop, Soniox, Claude" width="100%"></p>

One WebView inside the Even app draws both the phone setup page (DOM) and the lens (SDK bridge). Keys are yours and
stay on the phone: an Anthropic key turns on the AI features, a Soniox key turns on voice. Without them the AI rows
and hold-to-talk simply are not offered.

## Setup

**1. Build**

```bash
npm install
cp .env.example .env.local     # VITE_TG_API_ID / VITE_TG_API_HASH: your Telegram app from my.telegram.org
npm run check:fast             # types + unit tests
npm run pack                   # -> messenger.ehpk
```

**2. Put it on the glasses.** Either run `npm run dev -- --host 0.0.0.0` and scan `npx evenhub qr` with the Even
app (developer mode), or upload `messenger.ehpk` with the Even Hub CLI (`evenhub login`, then create the app and push
the build to your beta channel).

**3. Telegram.** Open Messenger on the phone, pick Telegram, sign in with your number, the code Telegram sends and
your 2FA password if you have one. The session stays on the phone.

**4. Beeper (optional).** On the computer running Beeper Desktop, turn on Settings → Developers → API and create a
token, then start the relay:

```bash
cd relay && npm install
BEEPER_TOKEN=... RELAY_TOKEN=<a secret you choose> npm start
tailscale serve --bg --https=443 http://127.0.0.1:8787   # the Even WebView needs wss://
```

Pack with your relay's address so the Even app lets the WebView reach it
(`MESSENGER_RELAY_URL=wss://<machine>.<tailnet>.ts.net npm run pack`), then enter that address and `RELAY_TOKEN` on
the phone. Details and the wire protocol: [relay/README.md](relay/README.md).

**5. Keys.** Paste a Soniox key (voice) and an Anthropic key (AI) on the phone's Keys screen, or skip either.

## Tech notes: what the G2 asks for

- **576×288, monochrome green, 4 image + 8 text containers per page.** Every screen is laid out to fit: one header
  box, the content, and a blank input strip so the firmware's swipe bounce never moves visible text.
- **Glyph coverage.** The firmware font lacks many emoji and symbols. Text is measured and filtered against the real
  font table; a missing emoji turns into its word ("(done)") instead of an empty box.
- **Glide scrolling.** Lists and threads move a page per swipe, upgrading text in place, so reading never
  flickers through a page rebuild.
- **Photos** are fitted, contrast-boosted for the green panel and cut into 288×144 tiles; the relay accepts up to 25 MB and the lens
  does the resizing.
- **The glasses' own menu** (tap, then hold) carries Standby, Messages/Groups, Chosen chats only, Channels, Mark all
  read and Switch chat app; the app only declares the items.
- **Tested.** A pure state machine (`src/core/state.ts`) with 127 unit tests, and a glasses UI gate that walks every
  screen in the simulator before a lens change ships.

`npm run dev`, then `/?demo` in the simulator for staged chats, `/?phone` in a desktop browser for the setup page.
`scripts/sim-demo.mjs` records clips like the ones above (`say=`, `ai`, `banner=` switches in `src/main.ts`).

## Layout

| Path | What |
|---|---|
| `src/core/` | the pure state machine, page layout, lens-safe text |
| `src/lens/` | the drawer (diffs pages into SDK calls, glides the thread), input, the controller |
| `src/sources/` | Telegram (gramjs in the WebView), Beeper (relay client), a staged demo source |
| `src/voice/`, `src/ai/` | Soniox speech and Claude, called from the phone with your keys |
| `src/phone/` | the phone setup page |
| `relay/` | the Beeper Desktop relay |

## Credits

Built for the Even Realities **Heads Up** hackathon, 23–29 November 2026. Uses the Even Hub SDK, gramjs, Soniox and
Claude (Anthropic). Not affiliated with Even Realities, Telegram or Beeper.

**What existed before Nov 23.** All the app code was written during the hackathon week (first commit 24 Nov). It
was built on open-source libraries and public APIs (Even Hub SDK and simulator, gramjs, `ws`, Vite, Vitest) and two
small helpers from my own Even Hub toolkit, written earlier in November and copied in unchanged:
`src/lens/os-menu.ts` (declares the glasses' own menu) and `src/dev/lens-gate-client.ts` (lets the simulator UI gate
drive the app).

## License

MIT
