import { useEffect, useMemo, useReducer, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExerciseAnimation } from '../../animation/registry';
import { useSessionDemos } from '../../animation/DemoVideo';
import { resolveDemo } from '../../animation/resolveDemo';
import { playBeep } from '../../audio/beeps';
import { createSpeaker } from '../../audio/speech';
import { buildLibrary } from '../../data/exercises';
import { BAND_LEVELS, type WorkoutPlan } from '../../domain/types';
import { fmtActual } from '../program/model';
import { activeUserEnrichments } from '../../storage/enrichments';
import { usePlansStore } from '../history/store';
import { useProgramStore } from '../program/store';
import { useSettingsStore } from '../settings/store';
import { useTicker } from './useTicker';
import { useWakeLock } from './useWakeLock';
import { useTvNavigation } from './useTvNavigation';
import { begin, guidedClock, guidedLog, guidedSets, targets, type ReviewRow } from './guided';

export function GuidedPlayer({ plan, practice }: { plan: WorkoutPlan; practice: boolean }) {
  const navigate = useNavigate();
  const library = useMemo(
    () => new Map(buildLibrary(activeUserEnrichments()).map((e) => [e.id, e])),
    [],
  );
  const sets = useMemo(() => guidedSets(plan, library), [plan, library]);
  const [clock, send] = useReducer(guidedClock, sets, begin);
  const [draft, setDraft] = useState<ReviewRow[]>();
  const [index, setIndex] = useState(0);
  const { phase, paused, remaining } = clock;
  const done = phase === 'finished';
  const manifest = useSessionDemos(plan.id);
  const settings = useSettingsStore();
  const speaker = useMemo(createSpeaker, []);
  const id = 'guided:' + plan.id;
  const saved = useProgramStore(
    (s) =>
      s.armLogs.find((l) => l.id === id) ??
      s.chestLogs.find((l) => l.id === id) ??
      s.logs.find((l) => l.id === id),
  );
  const canSpeak = !saved || done;
  const active = !paused && !done && !saved;
  const nav = useTvNavigation(true, [phase, paused, !!draft, saved?.guided].join('/'));
  useTicker(active, 15, send);
  useWakeLock(active);
  useEffect(() => {
    const pause = () => send('pause');
    const hide = () => {
      if (document.hidden) pause();
    };
    hide();
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('freeze', pause);
    window.addEventListener('pagehide', pause);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      document.removeEventListener('freeze', pause);
      window.removeEventListener('pagehide', pause);
    };
  }, []);
  useEffect(() => {
    if (!done || saved || practice) return;
    const store = useProgramStore.getState();
    const history = usePlansStore.getState();
    const log = guidedLog(plan, clock, new Date().toISOString());
    if (history.sessions.some((s) => s.id === log.id)) return;
    store.appendLog(log);
    const current = useProgramStore.getState();
    if (current.armLogs[0]?.id === id || current.chestLogs[0]?.id === id || current.logs[0]?.id === id) {
      history.appendSession({
        id,
        planId: plan.id,
        completedAt: log.completedAt,
        durationActualSec: log.durationActualSec,
        skippedItemIds: plan.blocks.flatMap((b) =>
          b.items.filter((i) => log.skippedExerciseIds.includes(i.exerciseId)).map((i) => i.id),
        ),
      });
    }
  }, [clock, done, id, plan, practice, saved]);

  const set = sets[clock.index];
  const exercise = library.get(set.exerciseId)!;
  const seconds = Math.ceil(remaining / 1000);
  const elapsed = phase === 'work' ? set.elapsedTarget - remaining : 0;
  const rep = Math.floor(elapsed / set.tempo) + 1;
  const name = exercise.name + (set.side ? ' · ' + set.side + ' side' : '');
  const load = set.band
    ? set.band.replace('-', ' ') + ' band'
    : set.prescribedWeightLb
      ? set.prescribedWeightLb + ' lb ' + (set.loadUnit === 'single' ? 'single' : 'per hand')
      : 'Bodyweight';
  const target = set.timed ? `${set.tempo / 1000} seconds` : `${set.reps} reps`;
  const cue = done
    ? 'Workout complete'
    : phase === 'work'
      ? 'Begin'
      : `Next, ${name}, ${target}, ${load}`;
  useEffect(() => {
    if (!paused && settings.ttsEnabled && canSpeak)
      speaker.speak(cue, {
        rate: settings.ttsRate,
        volume: settings.ttsVolume,
        voice: settings.ttsVoice,
      });
    return () => speaker.cancel();
  }, [cue, paused, speaker, settings, clock.index, canSpeak]);
  useEffect(() => {
    if (active && phase !== 'work' && seconds <= 3 && settings.beepsEnabled)
      playBeep({ freq: seconds === 1 ? 1320 : 660, durationMs: 120, volume: settings.beepVolume });
  }, [phase, seconds, active, settings]);
  const home = () => navigate('/', { replace: true });
  const cls = settings.tvMode ? 'card guide tv-mode' : 'card guide';
  if (done || saved) {
    const rows = targets(clock);
    const confirm = (changes: ReviewRow[]) => {
      if (!saved) return;
      const updated = guidedLog(plan, clock, saved.completedAt, changes);
      useProgramStore.getState().confirmGuided(updated);
      const history = usePlansStore.getState();
      const skippedItemIds = plan.blocks.flatMap((b) =>
        b.items.filter((i) => updated.skippedExerciseIds.includes(i.exerciseId)).map((i) => i.id),
      );
      history.importAll({
        sessions: history.sessions.map((s) => (s.id === id ? { ...s, skippedItemIds } : s)),
      });
      setDraft(undefined);
    };
    const logged = sets.flatMap((s, i) => (s.repRange ? [i] : []));
    if (draft) {
      const at = logged[index] ?? 0;
      const row = draft[at];
      const item = sets[at];
      const step = plan.blocks[item.blockIndex].items[item.itemIndex].programmed?.weightStepLb ?? 5;
      const change = (patch: Partial<ReviewRow>) =>
        setDraft(draft.map((old, i) => (i === at ? { ...old, ...patch } : old)));
      const bodyweight = !row.band && item.loadUnit == null && !item.prescribedWeightLb;
      return (
        <div className={cls} {...nav}>
          <strong>
            Review · {index + 1} of {logged.length}
          </strong>
          <h2>
            {library.get(item.exerciseId)?.name} · Set {item.setIndex} {item.side}
          </h2>
          <p>
            {row.reps == null ? 'Skipped' : row.reps + ' reps'} ·{' '}
            {row.band ? row.band.replace('-', ' ') + ' band' : bodyweight ? 'Bodyweight' : `${row.weightLb} lb ${row.loadUnit}`} ·{' '}
            {row.clean ? 'Clean' : 'Form break'}
          </p>
          <div className="row">
            <button onClick={() => setIndex((index + logged.length - 1) % logged.length)}>
              Previous
            </button>
            <button data-tv-primary onClick={() => setIndex((index + 1) % logged.length)}>
              Next set
            </button>
            <button onClick={() => change({ reps: Math.max(0, (row.reps ?? item.reps) - 1) })}>
              − rep
            </button>
            <button onClick={() => change({ reps: (row.reps ?? item.reps) + 1 })}>+ rep</button>
            {row.band ? (
              <>
                <button onClick={() => change({ band: BAND_LEVELS[Math.max(0, BAND_LEVELS.indexOf(row.band!) - 1)] })}>
                  Lighter band
                </button>
                <button onClick={() => change({ band: BAND_LEVELS[Math.min(BAND_LEVELS.length - 1, BAND_LEVELS.indexOf(row.band!) + 1)] })}>
                  Heavier band
                </button>
              </>
            ) : (
              !bodyweight && (
                <>
                  <button onClick={() => change({ weightLb: Math.max(0, row.weightLb - step) })}>
                    − {step} lb
                  </button>
                  <button onClick={() => change({ weightLb: Math.min(50, row.weightLb + step) })}>
                    + {step} lb
                  </button>
                  <button
                    onClick={() => change({ loadUnit: row.loadUnit === 'each' ? 'single' : 'each' })}
                  >
                    Change unit
                  </button>
                </>
              )
            )}
            <button onClick={() => change({ reps: row.reps == null ? item.reps : null })}>
              {row.reps == null ? 'Restore' : 'Skip set'}
            </button>
            <button onClick={() => change({ clean: !row.clean })}>
              {row.clean ? 'Mark form break' : 'Mark clean'}
            </button>
          </div>
          <div className="row">
            <button className="primary" onClick={() => confirm(draft)}>
              Confirm all with changes
            </button>
            <button onClick={() => setDraft(undefined)}>Cancel</button>
          </div>
        </div>
      );
    }
    return (
      <div className={cls} {...nav}>
        <h1>Workout complete</h1>
        <p>{plan.name}</p>
        <p>
          {practice
            ? 'Practice · schedule unchanged'
            : saved?.guided === 'confirmed'
              ? 'Sets confirmed'
              : saved
                ? 'Guided · unconfirmed'
                : 'Schedule unchanged'}
        </p>
        {saved?.guided === 'unconfirmed' && (
          <p>Review is optional. Only confirmed sets can increase your next weight.</p>
        )}
        <div className="row">
          <button className="primary" data-tv-primary onClick={home}>
            Home
          </button>
          {done && saved?.guided === 'unconfirmed' && (
            <>
              <button
                onClick={() => {
                  setIndex(0);
                  setDraft(rows);
                }}
              >
                Review sets
              </button>
              <button onClick={() => confirm(rows)}>Confirm all as shown</button>
            </>
          )}
        </div>
        {saved?.exercises.map((e) => (
          <p key={e.exerciseId}>
            {library.get(e.exerciseId)?.name} ·{' '}
            {e.repsCompleted
              .map((r, i) => {
                const a = e.actuals?.[i];
                if (e.skippedSetIndexes.includes(i)) return 'Skipped';
                if (r == null || !a)
                  return (
                    e.guidedTargets?.[i] +
                    ' planned at ' +
                    (e.guidedBand
                      ? e.guidedBand.replace('-', ' ') + ' band'
                      : e.targetWeightLb > 0
                        ? e.targetWeightLb + ' lb ' + e.guidedUnit
                        : 'bodyweight')
                  );
                return fmtActual(r, a);
              })
              .join(' / ')}
          </p>
        ))}
      </div>
    );
  }
  const demo = resolveDemo(manifest, exercise, set.side, set.loadUnit);
  return (
    <div className={cls} {...nav}>
      <div className="guide-head">
        <strong>
          {paused
            ? 'Paused'
            : phase === 'ready'
              ? 'Get ready'
              : phase === 'rest'
                ? 'Rest · next up'
                : 'Follow along'}
        </strong>
        <span>
          Set {set.setIndex} of {set.totalSets} · {clock.index + 1} / {sets.length}
        </span>
      </div>
      <div className="guide-body">
        <div className="player-anim">
          <ExerciseAnimation
            animationKey={exercise.animationKey}
            exercise={exercise}
            demo={demo}
            side={set.side}
            ariaLabel={name}
            paused={paused || phase === 'ready'}
            loop={phase === 'rest' && !paused}
            loopMs={set.tempo}
            repProgress={phase === 'work' ? (elapsed % set.tempo) / set.tempo : undefined}
          />
        </div>
        <div>
          <h2>{name}</h2>
          <strong>
            {load} · {target}
          </strong>
          <div className="guide-count">
            {phase === 'work' && !set.timed
              ? `Rep ${rep} of ${set.reps}`
              : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
          </div>
          <div className="progress">
            <div
              className="progress-fill"
              style={{
                width:
                  phase === 'work'
                    ? (100 * (elapsed % set.tempo)) / set.tempo + '%'
                    : (100 * remaining) /
                        (phase === 'ready'
                          ? 8000
                          : Math.max(remaining, sets[clock.index - 1].rest)) +
                      '%',
              }}
            />
          </div>
          <p>
            {set.timed ? 'Hold steady' : `${set.tempo / 1000} seconds per rep`} · {exercise.cues.join(' ')}
          </p>
        </div>
      </div>
      <div className="row">
        <button
          className="primary"
          data-tv-primary
          onClick={() => send(paused ? 'resume' : 'pause')}
        >
          {paused ? 'Resume' : 'Pause'}
        </button>
        {paused ? (
          <button onClick={home}>Exit workout</button>
        ) : (
          phase !== 'ready' && (
            <>
              {phase === 'rest' && <button onClick={() => send('extend')}>+30 s</button>}
              <button onClick={() => send('replay')}>
                {phase === 'rest' ? 'Repeat last set' : 'Restart set'}
              </button>
              <button onClick={() => send('skip')}>
                {phase === 'rest' ? 'Skip rest' : 'Skip set'}
              </button>
            </>
          )
        )}
      </div>
    </div>
  );
}
