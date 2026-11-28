export class EventEmitter {
  constructor() { this._l = {}; }
  on(e, f) { (this._l[e] ??= []).push(f); return this; }
  once(e, f) { const w = (...a) => { this.off(e, w); f(...a); }; return this.on(e, w); }
  off(e, f) { this._l[e] = (this._l[e] ?? []).filter((x) => x !== f); return this; }
  removeListener(e, f) { return this.off(e, f); }
  removeAllListeners(e) { if (e) delete this._l[e]; else this._l = {}; return this; }
  emit(e, ...a) { (this._l[e] ?? []).slice().forEach((f) => f(...a)); return true; }
}
export default EventEmitter;
