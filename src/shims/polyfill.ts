// Node globals gramjs expects. Imported before anything that loads `telegram`.
import { Buffer } from 'buffer';
const g = globalThis as unknown as Record<string, unknown>;
g.Buffer ??= Buffer;
g.process ??= { env: {}, browser: true, version: '', versions: {}, nextTick: (f: (...a: unknown[]) => void, ...a: unknown[]) => queueMicrotask(() => f(...a)) };
