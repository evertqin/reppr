import { MoveControls } from '../preview/MoveControls';
import { navigateEditor } from './editorNavigation';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { EXERCISE_BY_ID } from '../../data/exercises';
import { useSettingsStore } from '../settings/store';
import { useTvNavigation } from '../player/useTvNavigation';
import { armSession, defaults } from './armFocus';
import { useProgramStore } from './store';
import { useEditions } from './editionStore';
import {
  decode,
  fragment,
  fromJSON,
  key,
  materialize,
  starter,
  validate,
  type Template,
} from './programExchange';

function download(file: string, obj: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function move<T>(a: T[], index: number, delta: number) {
  if (index + delta < 0 || index + delta >= a.length) return;
  [a[index], a[index + delta]] = [a[index + delta], a[index]];
}
const catalog = Array.from(EXERCISE_BY_ID.values()).filter(
  (e) =>
    e.equipment.every((x) => x === 'dumbbells') &&
    !e.isWarmup &&
    !e.isCooldown &&
    e.defaultScheme.kind === 'reps',
);
export function ProgramEditor() {
  const location = useLocation();
  return <EditorForm key={location.pathname + location.search} />;
}
function EditorForm() {
  const nav = useNavigate(),
    location = useLocation(),
    editions = useEditions(),
    progress = useProgramStore();
  const tvMode = useSettingsStore((s) => s.tvMode);
  const tv = useTvNavigation(tvMode, 'editor');
  const current = editions.versions.find((v) => key(v) === editions.active) ?? starter;
  const [draft, setDraft] = useState<Template>(() => structuredClone(current));
  const [day, setDay] = useState(progress.armLogs.length % 5),
    [preview, setPreview] = useState(location.search.includes('preview=1'));
  const [incoming, setIncoming] = useState<{ plan?: Template; error?: string } | null>(() => {
    if (location.pathname !== '/program/import') return null;
    try {
      return { plan: decode(new URLSearchParams(location.search).get('plan') ?? '') };
    } catch (e) {
      return { error: String(e) };
    }
  });
  const [msg, setMsg] = useState(''),
    [link, setLink] = useState(''),
    [m, setM] = useState(''),
    [units, setUnits] = useState<'cm' | 'in'>('cm'),
    [position, setPosition] = useState<'relaxed' | 'flexed'>('relaxed'),
    [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const mutate = (f: (d: Template) => void) => {
    const d = structuredClone(draft);
    f(d);
    setDraft(d);
    setLink('');
    setMsg('');
  };
  const act = (f: () => void) => {
    try {
      f();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Invalid input.');
    }
  };
  function done() {
    progress.selectProgram(starter.programId);
    nav('/', { replace: true });
  }
  const inspect = (t: Template) => {
    try {
      validate(t);
    } catch {
      return <p role="alert">Check the draft inputs before previewing or saving.</p>;
    }
    const d = t.days[day];
    const session = armSession(day, [], defaults, EXERCISE_BY_ID, materialize(t));
    return (
      <section aria-label="Day preview">
        <h3>{d.label}</h3>
        <ol>
          {d.exercises.map((e, i) => (
            <li key={i}>
              {EXERCISE_BY_ID.get(e.exerciseId)?.name}: {e.sets} × {e.min}–{e.max},{' '}
              {e.startWeightLb} lb {e.loadUnit}, {e.restSec}s rest
            </li>
          ))}
        </ol>
        <p>
          Week 1 estimated training time:{' '}
          {Math.round((session?.plan.estimatedDurationSec ?? 0) / 60)} min. Weekly prescribed sets:{' '}
          {t.days.reduce((sum, d) => sum + d.exercises.reduce((n, e) => n + e.sets, 0), 0)}.
        </p>
      </section>
    );
  };
  const dayPicker = (
    <div className="row">
      {draft.days.map((d, i) => (
        <button key={d.id} aria-pressed={i === day} onClick={() => setDay(i)}>
          Day {i + 1}
        </button>
      ))}
    </div>
  );
  if (incoming)
    return (
      <div className="card" {...tv} onKeyDownCapture={tvMode ? navigateEditor : undefined}>
        <h1>Import preview</h1>
        {incoming.plan ? (
          <>
            <h2>
              {incoming.plan.name} · revision {incoming.plan.revision}
            </h2>
            {dayPicker}
            {inspect(incoming.plan)}
            <button
              data-tv-primary
              onClick={() =>
                act(() => {
                  editions.save(incoming.plan!);
                  done();
                })
              }
            >
              Import and activate
            </button>
          </>
        ) : (
          <p role="alert">{incoming.error}</p>
        )}
        <button
          onClick={() => {
            setIncoming(null);
            setMsg('');
            nav('/program/editor', { replace: true });
          }}
        >
          Cancel import
        </button>
        <p role="status">{msg}</p>
      </div>
    );
  const d = draft.days[day];
  return (
    <div className="card" {...tv} onKeyDownCapture={tvMode ? navigateEditor : undefined}>
      <h1>{preview ? 'Preview day' : 'Edit program'}</h1>
      <button data-tv-primary onClick={() => nav('/', { replace: true })}>
        Cancel and return
      </button>
      {tvMode && (
        <p>Up/down selects a control. Left/right adjusts a number or selects a movement.</p>
      )}
      {dayPicker}
      {inspect(draft)}
      <button onClick={() => setPreview(!preview)}>
        {preview ? 'Edit this day' : 'Preview only'}
      </button>
      {!preview && (
        <>
          <label>
            Revision name{' '}
            <input
              maxLength={100}
              value={draft.name}
              onChange={(e) =>
                mutate((t) => {
                  t.name = e.target.value;
                })
              }
            />
          </label>
          <div className="row">
            <button
              disabled={day === 0}
              onClick={() => {
                mutate((t) => move(t.days, day, -1));
                setDay(day - 1);
              }}
            >
              Schedule day earlier
            </button>
            <button
              disabled={day === 4}
              onClick={() => {
                mutate((t) => move(t.days, day, 1));
                setDay(day + 1);
              }}
            >
              Schedule day later
            </button>
          </div>
          {d.exercises.map((e, i) => (
            <fieldset key={i}>
              <legend>Exercise {i + 1}</legend>
              <label>
                Movement{' '}
                <select
                  value={e.exerciseId}
                  onChange={(ev) =>
                    mutate((t) => {
                      const l = t.days[day].exercises[i];
                      l.exerciseId = ev.target.value;
                      l.side = EXERCISE_BY_ID.get(l.exerciseId)?.unilateral ? 'right-left' : 'both';
                    })
                  }
                >
                  {[...new Set([e.exerciseId, ...catalog.map((x) => x.id)])].map((id) => (
                    <option value={id} key={id}>
                      {EXERCISE_BY_ID.get(id)?.name}
                    </option>
                  ))}
                </select>
              </label>
              {(['sets', 'min', 'max', 'startWeightLb', 'restSec'] as const).map((k) => (
                <label key={k}>
                  {
                    {
                      sets: 'Sets',
                      min: 'Min reps',
                      max: 'Max reps',
                      startWeightLb: 'Starting lb',
                      restSec: 'Rest seconds',
                    }[k]
                  }{' '}
                  <input
                    type="number"
                    step={k === 'startWeightLb' ? 2.5 : 1}
                    value={e[k]}
                    onChange={(ev) =>
                      mutate((t) => {
                        t.days[day].exercises[i][k] = Number(ev.target.value);
                      })
                    }
                  />
                </label>
              ))}
              <label>
                Load convention{' '}
                <select
                  value={e.loadUnit}
                  onChange={(ev) =>
                    mutate((t) => {
                      t.days[day].exercises[i].loadUnit =
                        ev.target.value === 'each' ? 'each' : 'single';
                    })
                  }
                >
                  <option value="each">Per hand</option>
                  <option value="single">One dumbbell</option>
                </select>
              </label>
              <MoveControls
                index={i}
                count={d.exercises.length}
                onMove={(delta) => mutate((t) => move(t.days[day].exercises, i, delta))}
              />
              <button
                disabled={d.exercises.length === 1}
                onClick={() =>
                  mutate((t) => {
                    t.days[day].exercises.splice(i, 1);
                  })
                }
              >
                Remove
              </button>
            </fieldset>
          ))}
          <button
            disabled={d.exercises.length >= 12}
            onClick={() =>
              mutate((t) => {
                const ex = catalog.find((c) => !d.exercises.some((e) => e.exerciseId === c.id));
                if (ex)
                  t.days[day].exercises.push({
                    ...d.exercises[0],
                    exerciseId: ex.id,
                    side: ex.unilateral ? 'right-left' : 'both',
                  });
              })
            }
          >
            Add exercise
          </button>
          <button
            onClick={() =>
              act(() => {
                const programId =
                  draft.programId === starter.programId
                    ? 'custom-' + crypto.randomUUID()
                    : draft.programId;
                editions.save({
                  ...draft,
                  programId,
                  revision:
                    Math.max(
                      0,
                      ...editions.versions
                        .filter((v) => v.programId === programId)
                        .map((v) => v.revision),
                    ) + 1,
                });
                done();
              })
            }
          >
            Save new revision
          </button>
        </>
      )}
      <h2>Saved programs</h2>
      {[starter, ...editions.versions].map((v) => (
        <button
          key={key(v)}
          onClick={() => {
            editions.select(v === starter ? null : key(v));
            done();
          }}
        >
          Activate {v.name} · r{v.revision}
        </button>
      ))}
      <h2>Transfer saved revision</h2>
      <p>
        {current.name} · r{current.revision}. Only the saved template is shared, including its name
        and starting loads. No actuals or measurements. Save edits first.
      </p>
      <button onClick={() => act(() => download('reppr-program.json', validate(current)))}>
        Export template JSON
      </button>
      <button
        onClick={() =>
          act(() => {
            const url = window.location.href.split('#')[0] + fragment(current);
            setLink(url);
            navigator.clipboard?.writeText(url).catch(() => {});
          })
        }
      >
        Copy transfer link
      </button>
      {link && (
        <label>
          Transfer link <input readOnly value={link} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <label>
        Import program JSON{' '}
        <input
          type="file"
          accept=".json,application/json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              if (f.size > 64000) throw Error('File too large');
              setIncoming({ plan: fromJSON(await f.text()) });
              setMsg('');
            } catch (err) {
              setMsg(String(err));
            }
          }}
        />
      </label>
      <details>
        <summary>Private progress and measurements</summary>
        <label>
          Measured on <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          Arm size <input type="number" value={m} onChange={(e) => setM(e.target.value)} />
        </label>
        <button onClick={() => setUnits(units === 'cm' ? 'in' : 'cm')}>{units}</button>
        <button onClick={() => setPosition(position === 'relaxed' ? 'flexed' : 'relaxed')}>
          {position}
        </button>
        <button
          onClick={() =>
            act(() => {
              editions.measure({ date, value: Number(m), units, state: position });
              setM('');
              setMsg('Measurement saved privately.');
            })
          }
        >
          Save measurement
        </button>
        <button
          onClick={() =>
            download('reppr-private-progress.json', {
              schemaVersion: 1,
              kind: 'reppr-private-progress',
              activeEdition: editions.active,
              legacyCursor: progress.sessionCursor,
              armCursor: progress.armLogs.length,
              legacyLogs: progress.logs,
              armLogs: progress.armLogs,
              settings: progress.armSettings,
              measurements: editions.measurements,
            })
          }
        >
          Export private progress
        </button>
      </details>
      <p role="status">{msg}</p>
    </div>
  );
}
