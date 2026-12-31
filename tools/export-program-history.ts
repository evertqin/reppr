// Use only a user-saved reppr:program:v1 storage value. Never read the browser profile.
import { readFileSync, writeFileSync } from 'node:fs';
const [, , input, output] = process.argv;
if (!input || !output) throw new Error('Expected local input and new private output paths');
const { state } = JSON.parse(readFileSync(input, 'utf8'));
if (
  !Number.isSafeInteger(state?.sessionCursor) ||
  state.sessionCursor < 0 ||
  !Array.isArray(state.logs) ||
  !Array.isArray(state.armLogs ?? [])
) {
  throw new Error('Invalid program state');
}
const programs = [
  { id: 'hypertrophy-12w-v1', cursor: state.sessionCursor, logs: state.logs },
  { id: 'arm-focus-12w-v1', cursor: state.armLogs?.length ?? 0, logs: state.armLogs ?? [] },
];
for (const { id, logs } of programs) {
  if (
    !logs.every(
      (l: { id: string; programId: string; exercises: unknown }) =>
        typeof l?.id === 'string' && l.programId === id && Array.isArray(l.exercises),
    )
  ) {
    throw new Error('Invalid program history');
  }
}
writeFileSync(
  output,
  JSON.stringify({ schemaVersion: 1, kind: 'reppr-program-history', programs }),
  { flag: 'wx', mode: 0o600 },
);
