// Local staging only. Explicit file selection; never reads browser history or accesses SMB.
import {
  readFileSync,
  statSync,
  mkdirSync,
  writeFileSync,
  realpathSync,
  lstatSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fromJSON, starter, validate } from '../src/features/program/programExchange';
const args = process.argv.slice(2);
if (args.length !== 1)
  throw Error('Usage: vite-node tools/stage-program.ts -- <local-template.json|--starter-fixture>');
if (args[0] === '--starter-fixture') {
  const dir = resolve('shared/fixtures');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'arm-focus-v1.json'), JSON.stringify(validate(starter), null, 2) + '\n', {
    flag: 'wx',
  });
} else {
  const source = resolve(args[0]);
  if (source.startsWith('\\\\') || !statSync(source).isFile() || statSync(source).size > 64000)
    throw Error('Select a local program JSON file under 64 KB.');
  const p = fromJSON(readFileSync(source, 'utf8'));
  let dir = realpathSync('.');
  for (const segment of ['work', 'program-staging', 'REPPR', 'programs']) {
    dir = join(dir, segment);
    if (!existsSync(dir)) mkdirSync(dir);
    if (lstatSync(dir).isSymbolicLink() || !lstatSync(dir).isDirectory())
      throw Error('Unsafe staging path');
  }
  const out = join(dir, p.programId + '-r' + p.revision + '.json');
  writeFileSync(out, JSON.stringify(p, null, 2) + '\n', { flag: 'wx' });
  console.log('Validated and staged locally:', out);
}
