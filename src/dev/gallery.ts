// Every lens state as a named fixture, for the glasses gate and screenshots.
import { MENU, menuItems, type Action, type Gesture, type State } from '../core/state';
import { DEMO_NOW, DemoWorld } from './demo-world';

export interface Frame {
  name: string;
  lookingFor: string;
  state: State;
  root?: boolean;
  blank?: boolean;
  approval?: boolean;
}

const g = (x: Gesture): Action => ({ t: 'gesture', g: x });

export function frames(world = new DemoWorld()): Frame[] {
  const base = world.base();
  const openMarco = world.steps(base, [g('tap')]);
  const openCrew = world.steps(base, [g('down'), g('down'), g('tap')]);
  const listening = (() => {
    const s = world.steps(openMarco, [g('hold')]);
    return { ...world.steps(s, [{ t: 'partial', reqId: s.dictation?.reqId ?? 1, final: 'on my way, saving you a seat', interim: 'at the front' }]), now: s.now + 3200 };
  })();
  const confirm = world.steps(listening, [g('release'), { t: 'heard', reqId: listening.dictation?.reqId ?? 1, text: 'On my way, saving you a seat at the front.' }]);
  const banner = world.steps(world.steps(base, [{ t: 'menu', id: MENU.standby }]), [
    {
      t: 'incoming',
      chat: { ...world.chats().find((c) => c.id === 'marco')!, unread: 3, lastAt: DEMO_NOW },
      message: { id: 'b1', chatId: 'marco', sender: 'Marco', mine: false, at: DEMO_NOW, text: 'Lol but I got what I wanted', kind: 'text' },
    },
  ]);

  // Gallery from the thread scrolled up to last night's photo: actions -> Gallery is the third row.
  const scrolledToPhoto = world.steps(openMarco, [g('up')]);
  const actionsHere = world.steps(scrolledToPhoto, [g('tap')]);
  const galleryAt = actionsHere.actions?.items.indexOf('gallery') ?? -1;
  const gallery = world.steps(actionsHere, [...Array(Math.max(0, galleryAt)).fill(g('down')), g('tap')]);

  const list: Frame[] = [
    { name: '01-connect', lookingFor: 'No source connected: title plus one short instruction pointing to the phone, no buttons.', state: { ...base, conn: 'none', screen: 'connect' }, root: true },
    { name: '02-inbox', lookingFor: 'Inbox page 1: five chats, unread first with ●, ▶ cursor row clearly brightest (others dim), ages as a dim left-aligned column at a fixed x on the right, 1/2 page marker (Messages holds the DMs and close groups only).', state: base, root: true },
    { name: '03-inbox-cursor-last-row', lookingFor: 'Cursor moved to the last row of page 1; the page did not scroll.', state: world.steps(base, [g('down'), g('down'), g('down'), g('down')]), root: true },
    { name: '04-inbox-page-2', lookingFor: 'One more step flipped to page 2 with the cursor on its top row; header shows 2/2.', state: world.steps(base, [g('down'), g('down'), g('down'), g('down'), g('down')]), root: true },
    { name: '05-thread', lookingFor: 'Thread with Marco at the newest lines: day separator, his lines left, mine right-aligned, no cursor glyph anywhere, header page n/N.', state: openMarco },
    { name: '06-thread-scrolled', lookingFor: 'One swipe up: the view moved up a page of lines (older lines shown, no cursor glyph), header page number lower.', state: world.steps(openMarco, [g('up')]) },
    { name: '07-thread-top', lookingFor: 'Scrolled to the oldest messages: the first day separator shows at the top, header 1/N.', state: world.steps(openMarco, Array.from({ length: 16 }, () => g('up'))) },
    { name: '08-actions-latest', lookingFor: 'Tap in a scrolled thread: actions for Marco\'s latest message (the rooftop line, quoted dim), rounded border on the first option.', state: world.steps(openMarco, [g('up'), g('tap')]) },
    { name: '09-quick', lookingFor: 'Three AI reply drafts, ▶ on the first.', state: world.steps(openMarco, [g('tap'), g('tap')]) },
    { name: '10-react', lookingFor: 'Six reactions drawn as emoji in a row, heart first with a rounded border.', state: world.steps(openMarco, [g('tap'), g('down'), g('tap')]) },
    { name: '11-listening', lookingFor: 'Hold to talk: live words bright, the unsettled tail in parentheses, header right ● 3s.', state: listening },
    { name: '12-confirm', lookingFor: 'Confirm send: who, the quoted text, Send / Say it again / Cancel with Send focused.', state: confirm, approval: true },
    { name: '13-sent', lookingFor: 'Back on the thread after sending: my new line at the bottom right, header says sent.', state: world.steps(confirm, [g('tap')]) },
    { name: '14-catchup', lookingFor: 'Busy group catch-up: AI summary paragraph, Read all focused, Reply under it.', state: openCrew },
    { name: '15-digest', lookingFor: 'Channel digest: one line per channel, ▶ on the first.', state: world.steps(base, [{ t: 'menu', id: MENU.channels }]) },
    { name: '16-standby', lookingFor: 'Standby: fully dark lens.', state: world.steps(base, [{ t: 'menu', id: MENU.standby }]), blank: true, root: true },
    { name: '17-banner', lookingFor: 'Notification card at the TOP of the lens like the G2 native one: thin rounded outline, network name dim on the left and the age dim on the right, the sender on the next line, the message bright under it, a full-width dim countdown bar along the bottom inside the card. The rest of the lens is dark.', state: banner },
    { name: '17b-banner-half', lookingFor: 'Same card 15 s later: the dim countdown bar along its bottom is about half its full width.', state: { ...banner, now: banner.now + 15_000 } },
    { name: '17h-banner-menu', lookingFor: 'Single tap on a banner: header with the sender and the age, the message quoted dim, then React / Reply by voice / Open chat as buttons with React framed.', state: world.steps(banner, [g('tap')]) },
    { name: '17i-banner-long', lookingFor: 'A long message in the top notification card: the card is taller and shows four lines of the message, the last cut with an ellipsis, the countdown bar still inside the card, nothing in the bottom strip.', state: world.steps(world.steps(base, [{ t: 'menu', id: MENU.standby }]), [{ t: 'incoming', chat: { ...world.chats().find((c) => c.id === 'marco')!, unread: 3, lastAt: DEMO_NOW }, message: { id: 'b2', chatId: 'marco', sender: 'Marco', mine: false, at: DEMO_NOW, text: 'We are up on the rooftop now, third floor. The lift is broken again so take the side stairs, and grab two drinks from the bar on the way because the queue up here is ridiculous and the demo starts in ten minutes', kind: 'text' } }]) },
    { name: '17c-banner-react', lookingFor: 'Reaction picker opened from a banner (tap, then React): the quoted message, six emoji, heart framed.', state: world.steps(banner, [g('tap'), g('tap')]) },
    { name: '17d-reacted-flash', lookingFor: 'Back on the dark Standby lens with a short centred dim confirmation "❤ sent".', state: world.steps(banner, [g('tap'), g('tap'), g('tap')]) },
    { name: '17e-react-by-voice', lookingFor: 'Saying a reaction: header REACT and the timer, the spoken words bright.', state: (() => { const p = world.steps(banner, [g('tap'), g('tap'), g('hold')]); return world.steps(p, [{ t: 'partial', reqId: p.dictation?.reqId ?? 1, final: 'that is hilarious', interim: '' }]); })() },
    { name: '17f-react-picked', lookingFor: 'A spoken reaction waiting for a tap: what was heard dim, the chosen emoji (😂) framed and large on its own, Send / Say it again / Back with Send focused. Nothing has been sent.', state: (() => { const p = world.steps(banner, [g('tap'), g('tap'), g('hold')]); return world.steps(p, [{ t: 'heard', reqId: p.dictation?.reqId ?? 1, text: 'that is hilarious' }]); })(), approval: true },
    { name: '17g-react-picked-ai', lookingFor: 'The AI picked the nearest emoji for "cat": the line says there is no cat emoji and shows the closest (😍) framed, as an emoji, never a word in parentheses; Send focused.', state: (() => { const p = world.steps(banner, [g('tap'), g('tap'), g('hold')]); const c = world.steps(p, [{ t: 'heard', reqId: p.dictation?.reqId ?? 1, text: 'cat' }]); return world.steps(c, [{ t: 'emojiPicked', reqId: p.dictation?.reqId ?? 1, emoji: '😍' }]); })(), approval: true },
    { name: '18-inbox-offline', lookingFor: 'Inbox while offline: header right says offline.', state: { ...base, conn: 'offline' }, root: true },
    { name: '19-heard-nothing', lookingFor: 'Hold released with no speech: header heard nothing, one line on how to retry.', state: world.steps(world.steps(openMarco, [g('hold')]), [{ t: 'tick', now: openMarco.now + 2000 }, g('release'), { t: 'heard', reqId: 1, text: '' }]) },
    { name: '21-actions-gallery', lookingFor: 'Actions for a chat with photos: Quick reply, React, then Gallery as a button row; the focused row has the rounded border.', state: world.steps(actionsHere, Array(Math.max(0, galleryAt)).fill(g('down'))) },
    { name: '22-gallery', lookingFor: 'Gallery: a photo filling the left half (two stacked tiles), and on the right a GALLERY header with n/N, the sender, a dim day and time, and the caption "Photo from last night" bright. The photo is a real photograph (grilled fish on a plate).', state: gallery },
    { name: '22b-gallery-older', lookingFor: 'One swipe up in the gallery: the older photo (the river restaurant) with its own sender, time and caption; the n/N count went up by one.', state: world.steps(gallery, [g('up')]) },
    { name: '22c-gallery-no-caption', lookingFor: 'Swiped down to the next newer photo (a city skyline), which has no caption: sender and time only, no placeholder text, the count reads 2/4.', state: world.steps(gallery, [g('down')]) },
    { name: '22e-gallery-newest', lookingFor: 'Swiped down twice to the newest photo: a real photograph of a golden retriever puppy, recognisable on the green lens, caption "Look who is coming too", count 1/4.', state: world.steps(gallery, [g('down'), g('down')]) },
    { name: '22d-gallery-loading', lookingFor: 'A photo still loading: the left half empty except a dim centred "Loading photo…", no image; header right reads "loading…" with n/N; sender, time and caption already shown.', state: { ...gallery, gallery: { ...gallery.gallery!, status: 'loading' } } },
    { name: '23-groups', lookingFor: 'The Groups list (glasses menu -> Groups): header GROUPS, the big groups and channels only (no DMs, not the close Hackathon crew), unread ● and counts, ages column, ▶ on the first row.', state: world.steps(base, [{ t: 'menu', id: MENU.groups }]), root: true },
    { name: '20-chosen-only', lookingFor: 'Inbox filtered to chosen chats: header CHOSEN CHATS, only the two chosen chats.', state: world.steps(base, [{ t: 'menu', id: MENU.chosen }]), root: true },
  ];
  return list.map((f) => ({ ...f, state: { ...f.state } }));
}

export const hasMenu = (s: State): boolean => menuItems(s).length > 0;
