# Privacy Policy — Messenger for Even Realities G2

Last updated: 2026-11-29

Messenger (Even Hub package `space.alastor.g2messenger`) is an open-source chat client for the Even Realities G2
glasses. The full source code is in this repository, so every statement below can be checked against it.

## The short version

- The developer runs **no server** for this app and receives **none** of your data.
- There are **no analytics, no tracking, no ads and no crash reporting** in the app.
- Everything you enter (your Telegram session, your Beeper relay address and token, your API keys, your settings)
  is stored **only on your phone**, in the Even Realities app's storage for this plugin.

## What the app connects to, and why

The app talks only to the services you set up yourself, directly from your phone:

| Service | When | What is sent |
|---|---|---|
| **Telegram** (`*.web.telegram.org`) | You pick Telegram and sign in | Your phone number, the login code and your 2FA password (during sign-in only), then the messages you read and send. This is Telegram's own protocol (MTProto) from your phone to Telegram; nothing passes through the developer. |
| **Your Beeper relay** | You pick Beeper | The relay is software **you** run on your own computer next to Beeper Desktop. The app sends your relay token to it and exchanges messages with it. The developer has no access to it. |
| **Soniox** (`stt-rt.soniox.com`) | Only if you add your own Soniox API key, and only while you hold to talk | Your voice audio while you dictate, with your Soniox key, for speech-to-text. Governed by [Soniox's privacy policy](https://soniox.com/privacy). |
| **Anthropic** (`api.anthropic.com`) | Only if you add your own Anthropic API key, and only when you use an AI feature (quick replies, catch-up, summaries, translation, spoken reactions) | The relevant chat messages, with your Anthropic key. Governed by [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy). |

Without a Soniox key, voice input is not offered. Without an Anthropic key, the AI features are not offered.

## Microphone

The app uses the G2 glasses' microphone only while you hold the temple (or the R1 ring) to dictate. Audio is streamed
to Soniox as described above and is not stored by the app.

## Data stored on your phone

Your source choice, Telegram session string, Beeper relay address and token, API keys, chosen chats and display
settings. Remove the plugin from the Even Realities app, or sign out in the app, to delete them.

## Children

The app is not directed at children under 13.

## Changes

Changes to this policy are made in this file; the git history shows every revision.

## Contact

Questions or requests: open an issue at https://github.com/jrejaud/g2-messenger/issues
