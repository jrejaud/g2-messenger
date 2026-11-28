import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// gramjs (Telegram MTProto) is a Node library; these shims let it run in the Even app WebView.
const shim = (f: string): string => fileURLToPath(new URL(`./src/shims/${f}`, import.meta.url));
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  resolve: {
    alias: {
      util: shim('util.js'), os: shim('os.js'), events: shim('events.js'), stream: shim('stream.js'),
      net: shim('empty.js'), fs: shim('empty.js'), constants: shim('empty.js'), assert: shim('empty.js'),
      crypto: fileURLToPath(new URL('./node_modules/telegram/crypto/crypto.js', import.meta.url)),
    },
  },
});
