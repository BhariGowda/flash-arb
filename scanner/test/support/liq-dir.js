// Imported first, because the study picks its cache folder while it loads. Tests must never write to the real one.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.LIQ_DIR = mkdtempSync(join(tmpdir(), 'liq-'));
