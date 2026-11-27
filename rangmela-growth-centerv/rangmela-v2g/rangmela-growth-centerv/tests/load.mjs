import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
export function loadEngine() { const ctx = { console }; ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(dir, '..', 'engine.js'), 'utf8'), ctx); return ctx.RG; }
export function loadHist(RG) { const seed = JSON.parse(fs.readFileSync(path.join(dir, '..', 'data', 'seed.json'), 'utf8')); return RG.hist.normalise(RG.hist.expandSeed(seed)); }
