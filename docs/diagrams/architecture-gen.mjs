// Generates architecture.html (render: diagram skill's export-png.mjs --opaque -> docs/media/readme/architecture.png).
import { writeFileSync } from 'node:fs';
const C = { paper: '#0a0d0b', ink: '#e8efe9', muted: '#8a998e', soft: '#9fb0a3', accent: '#3cff6a' };
const mono = "'Geist Mono', monospace", sans = "'Geist', sans-serif";
const out = [];
const nodes = [];
const zone = (x, y, w, h, label) => {
  const lw = label.length * 5.2 + 16;
  out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="rgba(232,239,233,0.02)" stroke="rgba(232,239,233,0.22)" stroke-width="0.8" stroke-dasharray="4 3"/>`,
    `<rect x="${x + 12}" y="${y - 6}" width="${lw}" height="12" rx="2" fill="${C.paper}"/>`,
    `<text x="${x + 12 + lw / 2}" y="${y + 3}" fill="${C.soft}" font-size="7" font-family="${mono}" text-anchor="middle" letter-spacing="0.14em">${label}</text>`);
};
const node = (x, y, w, h, tag, name, sub, accent = false, sub2 = '') => {
  const s = accent ? C.accent : C.muted, f = accent ? 'rgba(60,255,106,0.08)' : 'rgba(232,239,233,0.04)';
  const tw = tag.length * 5 + 10, cx = x + w / 2, cy = y + h / 2;
  nodes.push(`<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${C.paper}"/>`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${f}" stroke="${s}" stroke-width="1"/>`,
    `<rect x="${x + 8}" y="${y + 6}" width="${tw}" height="12" rx="2" fill="transparent" stroke="${accent ? 'rgba(60,255,106,0.5)' : 'rgba(138,153,142,0.5)'}" stroke-width="0.8"/>`,
    `<text x="${x + 8 + tw / 2}" y="${y + 15}" fill="${s}" font-size="7" font-family="${mono}" text-anchor="middle" letter-spacing="0.08em">${tag}</text>`,
    `<text x="${cx}" y="${cy + 4}" fill="${C.ink}" font-size="12" font-weight="600" font-family="${sans}" text-anchor="middle">${name}</text>`,
    `<text x="${cx}" y="${cy + 19}" fill="${C.muted}" font-size="9" font-family="${mono}" text-anchor="middle">${sub}</text>`,
    sub2 ? `<text x="${cx}" y="${cy + 32}" fill="${C.muted}" font-size="9" font-family="${mono}" text-anchor="middle">${sub2}</text>` : '', '</g>');
};
const arrow = (d, accent = false) => out.push(`<path d="${d}" fill="none" stroke="${accent ? C.accent : C.muted}" stroke-width="1.2" marker-end="url(#${accent ? 'arrow-accent' : 'arrow'})"/>`);
const label = (cx, lineY, text) => {
  const w = text.length * 5 + 12;
  out.push(`<rect x="${cx - w / 2}" y="${lineY - 20}" width="${w}" height="12" rx="2" fill="${C.paper}"/>`,
    `<text x="${cx}" y="${lineY - 11}" fill="${C.soft}" font-size="8" font-family="${mono}" text-anchor="middle" letter-spacing="0.06em">${text}</text>`);
};

zone(580, 140, 404, 84, 'YOUR COMPUTER');

// glasses <-> app
arrow('M 220,222 H 298'); label(259, 222, 'TAPS · MIC');
arrow('M 300,262 H 222', true); label(261, 262, 'PAGES');
// app -> services
arrow('M 500,80 H 598'); label(549, 80, 'MTPROTO');
arrow('M 500,182 H 598'); label(549, 182, 'WSS+TOKEN');
arrow('M 780,182 H 818'); label(799, 182, 'API');
arrow('M 500,292 H 598'); label(549, 292, 'AUDIO');
arrow('M 500,392 H 598'); label(549, 392, 'HTTPS');

node(40, 202, 180, 80, 'LENS', 'Even Realities G2', '576×288 · R1 ring');
node(300, 40, 200, 400, 'PHONE', 'Messenger', 'Even app WebView', true, 'lens + setup page');
node(600, 50, 180, 60, 'DIRECT', 'Telegram', 'gramjs, no server');
node(600, 152, 180, 60, 'RELAY', 'relay/', 'Node, next to Beeper');
node(820, 152, 150, 60, 'BEEPER', 'Beeper Desktop', 'WhatsApp, Signal, …');
node(600, 262, 180, 60, 'VOICE', 'Soniox', 'live speech-to-text');
node(600, 362, 180, 60, 'AI', 'Claude', 'drafts · catch-up');

const svg = `<svg viewBox="0 0 1000 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="t d">
<title id="t">Messenger architecture</title>
<desc id="d">The G2 glasses talk to the Messenger WebView on the phone. It reaches Telegram directly over MTProto, every Beeper network through a small relay next to Beeper Desktop, Soniox for speech and Claude for AI, all with the user's own keys.</desc>
<defs>
<marker id="arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${C.muted}"/></marker>
<marker id="arrow-accent" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${C.accent}"/></marker>
</defs>
<rect width="100%" height="100%" fill="${C.paper}"/>
${out.join('\n')}
${nodes.join('\n')}
<text x="40" y="455" fill="${C.muted}" font-size="8.5" font-family="${sans}">Keys stay on the phone · Beeper also bridges iMessage, Instagram, Messenger, LINE, SMS, LinkedIn, X, Discord</text>
</svg>`;

writeFileSync(process.argv[2] || 'architecture.html', `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Messenger architecture</title>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;600&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>*{box-sizing:border-box;margin:0;padding:0}body{background:${C.paper};display:flex;justify-content:center;padding:1rem}
svg{width:100%;min-width:1000px;display:block}</style></head>
<body>${svg}</body></html>`);
console.log('wrote', process.argv[2] || 'architecture.html');
