// The number of ledger triggers the drill's ledger check arms, read from the list the script itself loops over (LEDGER_TRIGGERS in infra/backup/restore-lib.sh),
// so adding a trigger there changes the expected line without a typed number in a test.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const text = readFileSync(fileURLToPath(new URL('../../../infra/backup/restore-lib.sh', import.meta.url)), 'utf8');
const m = /^LEDGER_TRIGGERS='([^']*)'/m.exec(text);
if (!m) throw new Error('LEDGER_TRIGGERS not found in infra/backup/restore-lib.sh');
export const TRIGGER_COUNT: number = m[1]!.trim().split(/\s+/).length;
