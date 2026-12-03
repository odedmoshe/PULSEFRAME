/**
 * `pnpm agent:costs [--runs N] [--all] [--goals] [--json] [--data <dir>] [--estimate]`: READ-ONLY per-run totals of the in-editor agent by part,
 * from <dataDir>/pulseframe.sqlite (agent/costsReport.ts). The data directory is the server's own (PF_DATA_DIR or the default of
 * config.ts), or --data. `--estimate` prints the typical run's ESTIMATE per model and effort level (input, cache, output apart). Opens the database read-only (it can run while the editor runs); prints no key and, unless --goals, no goal.
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { loadConfig } from './config.ts';
import { costReport, estimateTable, formatEstimate, formatReport, tableFor } from './agent/costsReport.ts';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dataDir = opt('--data') ?? loadConfig().dataDir;
// --estimate: the typical run at each model and effort level, input / cache / output apart (an estimate; reads no database)
if (args.includes('--estimate')) { const e = estimateTable(tableFor(dataDir)); console.log(args.includes('--json') ? JSON.stringify(e, null, 2) : formatEstimate(e)); process.exit(0); }
const file = path.join(dataDir, 'pulseframe.sqlite');
if (!fs.existsSync(file)) { console.error(`No editor database at ${file}. Pass --data <the editor's data folder>. / לא נמצא מסד נתונים: העבירו --data עם תיקיית הנתונים של העורך.`); process.exit(2); }
const db = new Database(file, { readonly: true, fileMustExist: true });
const hasRuns = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='agent_runs'").get();
if (!hasRuns) { console.log('No agent runs in this database yet. / עוד אין ריצות של הסוכן.'); process.exit(0); }
const limit = args.includes('--all') ? null : Number(opt('--runs') ?? 10);
const list = costReport(db, tableFor(dataDir), { limit, goals: args.includes('--goals') });
db.close();
console.log(args.includes('--json') ? JSON.stringify(list, null, 2) : formatReport(list));
