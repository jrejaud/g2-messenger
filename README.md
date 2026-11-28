<p align="center"><img src="docs/media/readme/hero.png" alt="Messenger for Even Realities G2" width="100%"></p>

**Messenger is a chat app for the Even Realities G2 glasses.** Your messages show up on the lens, and you read them, reply by voice and react without taking out your phone.

It works with pretty much every chat app you use:

<p align="center"><img src="docs/media/readme/networks.png" alt="Through Beeper: WhatsApp, Signal, iMessage, Instagram, Messenger, LINE, SMS, LinkedIn, X, Discord, Google Chat, Bluesky. Or Telegram straight from your phone." width="760"></p>

Most of them come through [Beeper](https://www.beeper.com), which bridges all your chat apps into one place. If you only use Telegram, you don't need Beeper at all: Messenger talks to Telegram straight from your phone.

> Every clip below was recorded in the Even Hub simulator with made-up people and drawn photos. Lens captures are 2× size, exactly what the glasses show.

## Chatting

Open a chat from your inbox, swipe to scroll back through it, then hold the temple (or the R1 ring) and say your reply. You see the words as you speak. Let go, check it, tap **Send**. Nothing goes out without that tap.

<p align="center"><img src="docs/media/readme/chat.gif" alt="Open Marco's chat, scroll back, hold to dictate a reply, send" width="720"></p>

## DMs and group chats

People you talk to are under **Messages**, big groups are under **Groups**. Switch between them from the glasses menu (tap, then hold). Groups where you know everyone, like family, can live with your DMs instead.

<table><tr>
<td><img src="docs/media/readme/groups.gif" alt="Messages inbox, glasses menu, Groups list"></td>
<td><img src="docs/media/readme/thread.gif" alt="A chat scrolling a page per swipe"></td>
</tr></table>

## Only the chats you care about

You pick what reaches the glasses. On the phone, each network can show DMs and groups, DMs only, or nothing (Discord servers get noisy, so hide them). Turn on **Chosen chats only** and the inbox and the pop-ups shrink to the people you picked.

<p align="center"><img src="docs/media/readme/chosen.gif" alt="Glasses menu, Chosen chats only, the inbox shrinks to two chats, back to All chats" width="720"></p>

<table><tr>
<td><img src="docs/media/phone/P7-networks.png" alt="Per network: DMs and groups, DMs only, or nothing" width="300"></td>
<td><img src="docs/media/phone/P6-picker.png" alt="Pick the chats that can pop up" width="300"></td>
</tr></table>

## Standby: a pop-up only when it matters

Put the glasses in Standby and the lens stays dark. When a message from someone you care about comes in, a banner slides in with a 30 s timer. Double tap to react, one more tap sends ♥.

<p align="center"><img src="docs/media/readme/banner-react.gif" alt="Standby banner, double tap, reaction picker, heart sent" width="720"></p>

Or hold and just answer it from the banner:

<p align="center"><img src="docs/media/readme/voice-reply.gif" alt="Hold to dictate a reply from the banner, confirm, sent" width="720"></p>

## React out loud

In the reaction picker, hold and say "thumbs up", "heart it" or "haha". Messenger shows what it heard and the emoji it picked, then waits for your tap.

<p align="center"><img src="docs/media/readme/spoken-reaction.gif" alt="Say thumbs up, confirm the emoji, sent" width="720"></p>

## AI quick reply

Claude reads the chat and writes three short replies in your tone. Swipe to one, tap, confirm, done.

<p align="center"><img src="docs/media/readme/quick-reply.gif" alt="Quick reply: three drafts, pick one, sent" width="720"></p>

Busy groups open on a one-paragraph catch-up, Telegram channels get a one-line summary each, and you can translate any message in place.

## Photos

Every photo in the chat, with who sent it, when, and the caption. Swipe for older ones.

<p align="center"><img src="docs/media/readme/gallery.gif" alt="Gallery: loading, photo with sender and caption, swipe to an older photo" width="720"></p>

## Setting it up on the phone

Pick where your chats are, sign in (Telegram) or connect to Beeper, and add your own API keys for voice and AI, or skip them. Keys stay on your phone.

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
- **Page scrolling.** Lists and threads move a page per swipe, upgrading text in place, so reading never
  flickers through a page rebuild.
- **Photos** are fitted, contrast-boosted for the green panel and cut into 288×144 tiles; the relay accepts up to 25 MB and the lens does the resizing.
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
| `src/lens/` | the drawer (diffs pages into SDK calls, scrolls the thread), input, the controller |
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
