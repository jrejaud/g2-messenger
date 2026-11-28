const custom = Symbol.for('nodejs.util.inspect.custom');
export function inspect(v) { try { return JSON.stringify(v); } catch { return String(v); } }
inspect.custom = custom;
export default { inspect };
