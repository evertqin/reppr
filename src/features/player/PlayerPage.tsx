import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { GuidedPlayer } from './GuidedPlayer';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { usePlansStore } from '../history/store';
import { useSettingsStore } from '../settings/store';
import { buildLibrary } from '../../data/exercises';
import { activeUserEnrichments } from '../../storage/enrichments';
import { useSessionDemos } from '../../animation/DemoVideo';
import { demoUrl, resolveDemo, type DemoEntry } from '../../animation/resolveDemo';
import { ExerciseAnimation } from '../../animation/registry';
import { playBeep, primeAudio } from '../../audio/beeps';
import { createSpeaker } from '../../audio/speech';
import { useTicker } from './useTicker';
import { useWakeLock } from './useWakeLock';
import { useTvNavigation } from './useTvNavigation';
import { TvRepControls } from './TvRepControls';
import { setupEquipmentLabel, setupLoadLabel, setupTarget } from './exerciseSetup';
import { useProgramStore } from '../program/store';
import {
  buildSteps,
  initialState,
  reducer,
  type PlayerEvent,
  type Step,
  type WorkSide,
} from './machine';
import type { Exercise } from '../../domain/types';
import { ARM_FOCUS, armTarget } from '../program/armFocus';
import { ARM_FOCUS_ID, CHEST_ARMS_ID } from '../../domain/timing';
import type { ProgramExerciseLog, ProgramSessionLog, SetActual } from '../program/model';

function sideLabel(side: WorkSide | undefined): string | null {
  if (!side) return null;
  return side === 'right' ? 'R' : 'L';
}

function sideSpeechLabel(side: WorkSide | undefined): string | null {
  if (!side) return null;
  return side === 'right' ? 'right side' : 'left side';
}

function exerciseDisplayName(exercise: Exercise, step: Extract<Step, { kind: 'work' }>): string {
  const label = sideLabel(step.side);
  return label ? `${exercise.name} (${label})` : exercise.name;
}

function fmtTime(sec: number): string {
  const rounded = Math.max(0, Math.round(sec));
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function repLogLabel(values: Array<number | null>): string {
  if (values.length === 0) return 'No logged sets';
  return values.map((value) => (value == null ? '_' : String(value))).join(' / ');
}

export function RestExercisePreview({
  exercise,
  step,
  demo,
  paused,
  heading = 'Next up',
}: {
  demo?: DemoEntry;
  paused?: boolean;
  heading?: string;
  exercise: Exercise;
  step: Extract<Step, { kind: 'work' }>;
}) {
  const displayName = exerciseDisplayName(exercise, step);
  const loopMs = Math.max(400, Math.round(exercise.tempoSecPerRep * 1000));

  return (
    <aside className="rest-preview" aria-label={`Next exercise: ${displayName}`}>
      <div className="rest-preview-header">
        <span className="muted">{heading}</span>
        <strong>{displayName}</strong>
      </div>
      <dl className="rest-preview-setup" aria-label="Exercise setup">
        <div><dt>Load</dt><dd>{setupLoadLabel(exercise, step.prescribedWeightLb, step.loadUnit, step.band)}</dd></div>
        <div><dt>Target</dt><dd>{setupTarget(step)}</dd></div>
        <div><dt>Set</dt><dd>{step.setIndex ?? 1} of {step.totalSets ?? 1}</dd></div>
        <div><dt>Equipment</dt><dd>{setupEquipmentLabel(exercise, step)}</dd></div>
        {step.side && <div><dt>Side</dt><dd>{step.side === 'right' ? 'Right' : 'Left'}</dd></div>}
        {step.reps != null && <div><dt>Tempo</dt><dd>{exercise.tempoSecPerRep}s per rep</dd></div>}
      </dl>
      <div className="rest-preview-demo">
        <ExerciseAnimation
          demo={demo}
          paused={paused}
          animationKey={exercise.animationKey}
          exercise={exercise}
          side={step.side}
          loop
          loopMs={loopMs}
          ariaLabel={`${displayName} demonstration`}
          scale={0.72}
        />
      </div>
      <div className="rest-preview-copy">
        {exercise.instructions.length > 0 && (
          <div className="rest-preview-section">
            <h3>Tips</h3>
            <ol className="how-to-steps rest-preview-list">
              {exercise.instructions.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ol>
          </div>
        )}
        {exercise.cues.length > 0 && (
          <div className="rest-preview-section">
            <h3>Cues</h3>
            <ul className="how-to-cues-list rest-preview-list">
              {exercise.cues.map((cue, index) => (
                <li key={index}>{cue}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
}

export function PlayerPage() {
  const { planId } = useParams();
  const { state } = useLocation();
  const plan = usePlansStore(s => s.plans.find(p => p.id === planId));
  if (state?.guided && plan?.programSession)
    return <GuidedPlayer key={plan.id} plan={plan} practice={!!state.practice} />;
  return <ManualPlayer />;
}

function ManualPlayer() {
  const { planId } = useParams<{ planId: string }>();
  const navigate = useNavigate();
  const plan = usePlansStore((s) => s.plans.find((p) => p.id === planId));
  const manifest = useSessionDemos(plan?.id);
  const appendSession = usePlansStore((s) => s.appendSession);
  const appendProgramLog = useProgramStore((s) => s.appendLog);
  const arm = plan?.programSession?.programId === ARM_FOCUS_ID;
  // Load-tracked programs log weight, band and effort with every set.
  const tracked = arm || plan?.programSession?.programId === CHEST_ARMS_ID;
  const armLogs = useProgramStore(s => s.armLogs);
  const armSettings = useProgramStore(s => s.armSettings);
  const [actuals, setActuals] = useState<Record<number, SetActual | undefined>>({});

  const lib = useMemo(() => buildLibrary(activeUserEnrichments()), []);
  const byId = useMemo(() => new Map(lib.map((e) => [e.id, e])), [lib]);
  const steps = useMemo<Step[]>(() => (plan ? buildSteps(plan, byId) : []), [plan, byId]);

  const [state, dispatch] = useReducer(reducer, steps, initialState);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [repLogByStep, setRepLogByStep] = useState<Record<number, number | null>>({});
  const loggedCount = Object.values(repLogByStep).filter(r => r != null).length;
  const tvMode = useSettingsStore((s) => s.tvMode);
  const setTvMode = useSettingsStore((s) => s.setTvMode);
  const tvNavigation = useTvNavigation(tvMode, `${planId}:${state.status}:${state.stepIndex}`);

  const beepsEnabled = useSettingsStore((s) => s.beepsEnabled);
  const ttsEnabled = useSettingsStore((s) => s.ttsEnabled);
  const ttsRate = useSettingsStore((s) => s.ttsRate);
  const ttsVolume = useSettingsStore((s) => s.ttsVolume);
  const ttsVoice = useSettingsStore((s) => s.ttsVoice);
  const beepVolume = useSettingsStore((s) => s.beepVolume);
  const speakerRef = useRef(createSpeaker());

  // Speak / beep on transitions and when timers near zero.
  const lastIndexRef = useRef<number | null>(null);
  const lastBeepSecRef = useRef<number | null>(null);
  useEffect(() => {
    // Announce when stepIndex changes OR when entering work/rest for the first time
    // (the first step keeps stepIndex at 0 across idle → countdown → work).
    const isPlaying = state.status === 'work' || state.status === 'rest';
    if (!isPlaying) return;
    if (state.stepIndex === lastIndexRef.current) return;
    lastIndexRef.current = state.stepIndex;
    lastBeepSecRef.current = null;
    const cur = state.steps[state.stepIndex];
    if (!cur || !ttsEnabled) return;
    if (cur.kind === 'work') {
      const ex2 = byId.get(cur.exerciseId);
      if (ex2) {
        const side = sideSpeechLabel(cur.side);
        const name = side ? `${ex2.name}, ${side}` : ex2.name;
        const detail =
          cur.reps != null ? `${cur.reps} reps` : `${cur.durationSec ?? 0} seconds`;
        speakerRef.current.cancel();
        speakerRef.current.speak(`${name}, ${detail}`, {
          voice: ttsVoice,
          rate: ttsRate,
          volume: ttsVolume,
        });
      }
    } else {
      speakerRef.current.cancel();
      speakerRef.current.speak(`Rest ${cur.durationSec ?? 0} seconds`, {
        voice: ttsVoice,
        rate: ttsRate,
        volume: ttsVolume,
      });
    }
  }, [state.stepIndex, state.status, state.steps, byId, ttsEnabled, ttsRate, ttsVoice, ttsVolume]);

  // Reset announcement tracker when the workout is restarted.
  useEffect(() => {
    if (state.status === 'idle' || state.status === 'finished') {
      lastIndexRef.current = null;
    }
  }, [state.status]);

  // Countdown / final-3-seconds beeps.
  useEffect(() => {
    if (!beepsEnabled) return;
    if (state.status === 'countdown') {
      const remaining = state.countdown;
      if (remaining > 0 && lastBeepSecRef.current !== remaining) {
        lastBeepSecRef.current = remaining;
        playBeep({ freq: remaining === 1 ? 1320 : 660, durationMs: 120, volume: beepVolume });
      }
      return;
    }
    if (state.status !== 'work' && state.status !== 'rest') return;
    const cur = state.steps[state.stepIndex];
    if (!cur || cur.kind === 'work' && cur.reps != null) return; // no countdown beeps for rep-based work
    const dur = cur.durationSec ?? 0;
    const remaining = Math.ceil(Math.max(0, dur - state.elapsedMs / 1000));
    if (remaining <= 3 && remaining > 0 && lastBeepSecRef.current !== remaining) {
      lastBeepSecRef.current = remaining;
      playBeep({ freq: 660, durationMs: 100, volume: beepVolume });
    }
  }, [state.status, state.elapsedMs, state.stepIndex, state.countdown, state.steps, beepsEnabled, beepVolume]);

  // Final cue.
  useEffect(() => {
    if (state.done) {
      if (ttsEnabled) {
        speakerRef.current.cancel();
        speakerRef.current.speak('Workout complete. Great job.', {
          voice: ttsVoice,
          rate: ttsRate,
          volume: ttsVolume,
        });
      }
      if (beepsEnabled) playBeep({ freq: 1320, durationMs: 250, volume: beepVolume });
    }
  }, [state.done, ttsEnabled, ttsVoice, ttsRate, ttsVolume, beepsEnabled, beepVolume]);

  useEffect(() => {
    const speaker = speakerRef.current;
    return () => speaker.cancel();
  }, []);

  useEffect(() => {
    dispatch({ type: 'setSteps', steps });
    setRepLogByStep({});
    setActuals({});
  }, [steps]);

  useTicker(
    state.status === 'work' || state.status === 'rest' || state.status === 'countdown',
    10,
    (delta) => dispatch({ type: 'tick', deltaMs: delta }),
  );

  useWakeLock(state.status === 'work' || state.status === 'rest' || state.status === 'countdown');

  useEffect(() => {
    if (state.done && plan && startedAt != null) {
      const dur = Math.round((performance.now() - startedAt) / 1000);
      if (tracked && !loggedCount) {
        setStartedAt(null);
        return;
      }
      appendSession({
        id: `${plan.id}:${Date.now()}`,
        planId: plan.id,
        completedAt: new Date().toISOString(),
        durationActualSec: dur,
        skippedItemIds: [],
      });
      if (plan.programSession) {
        const exerciseLogs: ProgramExerciseLog[] = [];
        const skippedExerciseIds: string[] = [];
        plan.blocks.forEach((block, blockIndex) => {
          block.items.forEach((item, itemIndex) => {
            if (!item.programmed) return;
            const stepIndexes = state.steps
              .map((stepItem, idx) => ({ stepItem, idx }))
              .filter(
                ({ stepItem }) =>
                  stepItem.kind === 'work' &&
                  stepItem.blockIndex === blockIndex &&
                  stepItem.itemIndex === itemIndex &&
                  stepItem.reps != null,
              )
              .map(({ idx }) => idx);
            const repsCompleted = stepIndexes.map((idx) => repLogByStep[idx] ?? null);
            const skippedSetIndexes = repsCompleted
              .map((value, idx) => ({ value, idx }))
              .filter(({ value }) => value == null)
              .map(({ idx }) => idx);
            if (repsCompleted.every((value) => value == null)) {
              skippedExerciseIds.push(item.exerciseId);
            }
            const firstStep = stepIndexes
              .map((idx) => state.steps[idx])
              .find((stepItem): stepItem is Extract<Step, { kind: 'work' }> => stepItem.kind === 'work');
            exerciseLogs.push({
              exerciseId: item.exerciseId,
              targetWeightLb: firstStep?.prescribedWeightLb ?? item.programmed.prescribedWeightLb,
              repRange: firstStep?.repRange ?? item.programmed.repRange,
              setsTarget: firstStep?.totalSets ?? item.scheme.sets,
              unilateral: !!stepIndexes
                .map((idx) => state.steps[idx])
                .find(
                  (stepItem): stepItem is Extract<Step, { kind: 'work' }> =>
                    stepItem.kind === 'work' && stepItem.side != null,
                ),
              ...(tracked && {actuals: stepIndexes.map(idx => repLogByStep[idx] == null ? null : actuals[idx] ?? null)}),
              repsCompleted,
              skippedSetIndexes,
              recommendation: firstStep?.recommendation ?? item.programmed.recommendation ?? '',
            });
          });
        });
        const programLog: ProgramSessionLog = {
          id: `${plan.programSession.programId}:${Date.now()}`,
          programId: plan.programSession.programId,
          edition: plan.programSession.edition,
          completedAt: new Date().toISOString(),
          week: plan.programSession.week,
          sessionNumber: plan.programSession.sessionNumber,
          dayId: plan.programSession.dayId,
          dayLabel: plan.programSession.dayLabel,
          optionalDay: plan.programSession.optionalDay,
          durationActualSec: dur,
          skippedExerciseIds,
          exercises: exerciseLogs,
        };
        appendProgramLog(programLog);
      }
      setStartedAt(null);
    }
  }, [state.done, plan, startedAt, loggedCount, appendSession, state.steps, repLogByStep, appendProgramLog, tracked, actuals]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tracked && e.target instanceof HTMLElement && e.target.closest('.tv-rep-controls') && e.key !== 'Escape') return;
      if (tvMode || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('input, select, textarea, [contenteditable="true"]')
      ) return;
      const send = (ev: PlayerEvent) => {
        e.preventDefault();
        dispatch(ev);
      };
      switch (e.key) {
        case ' ':
          if (state.status === 'paused') send({ type: 'resume' });
          else if (state.status === 'work' || state.status === 'rest') send({ type: 'pause' });
          break;
        case 'ArrowRight':
          if (!tracked || state.status === 'rest') send({ type: 'skipForward' });
          break;
        case 'ArrowLeft':
          if (!tracked) send({ type: 'skipBack' });
          break;
        case 'r':
        case 'R':
          if (!tracked) send({ type: 'completeWork' });
          break;
        case 'Escape':
          if (window.confirm('Abort the workout?')) {
            setStartedAt(null);
            if (plan?.programSession) navigate('/');
            else dispatch({ type: 'abort' });
          }
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.status, tvMode, tracked, navigate, plan]);

  // Time-based progress across the whole plan. Sum of all step durations,
  // counting completed steps fully and the current step by its elapsed time.
  // When every step is time-based (HIIT, Tabata, warmup, cooldown) this gives
  // a meaningful elapsed/total readout. For rep-based work the duration is
  // an estimate (reps × tempo).
  const totalSec = useMemo(
    () => state.steps.reduce((acc, s) => acc + (s.durationSec ?? 0), 0),
    [state.steps],
  );
  const elapsedBeforeCurrent = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < state.stepIndex; i++) sum += state.steps[i]?.durationSec ?? 0;
    return sum;
  }, [state.steps, state.stepIndex]);

  if (!plan) {
    return (
      <div className="card">
        <h1>Plan not found</h1>
        <button type="button" onClick={() => navigate('/quick')}>
          Back
        </button>
      </div>
    );
  }

  const step = state.steps[state.stepIndex];
  const ex = step?.kind === 'work' ? byId.get(step.exerciseId) : null;
  const block = step ? plan.blocks[step.blockIndex] : null;
  const totalSteps = state.steps.length;

  const elapsedSec = state.done
    ? totalSec
    : elapsedBeforeCurrent + Math.min(state.elapsedMs / 1000, step?.durationSec ?? 0);
  const progress =
    totalSec > 0 ? Math.min(1, elapsedSec / totalSec) : totalSteps > 0 ? state.stepIndex / totalSteps : 0;

  const nextWork = state.steps
    .slice(state.stepIndex + 1)
    .find((s): s is Extract<Step, { kind: 'work' }> => s.kind === 'work');
  // A calibration change carries through the remaining sets and their rest previews.
  const nextLoad = tracked && nextWork && state.steps.slice(0, state.stepIndex)
    .reduce<SetActual | undefined>((last, s, i) =>
      s.kind === 'work' && s.blockIndex === nextWork.blockIndex && s.itemIndex === nextWork.itemIndex && repLogByStep[i] != null
        ? actuals[i] ?? last : last, undefined);
  const previewStep = nextWork && nextLoad
    ? { ...nextWork, prescribedWeightLb: nextLoad.weightLb, loadUnit: nextLoad.loadUnit, band: nextLoad.band ?? nextWork.band }
    : nextWork;
  const nextEx = nextWork ? byId.get(nextWork.exerciseId) : null;
  const nextExerciseName = nextEx && nextWork ? exerciseDisplayName(nextEx, nextWork) : null;

  const nextDemo = resolveDemo(manifest, nextEx ?? undefined, nextWork?.side, previewStep?.loadUnit);
  const firstWork = state.steps.find((s): s is Extract<Step, { kind: 'work' }> => s.kind === 'work');
  const firstEx = firstWork && byId.get(firstWork.exerciseId);
  const preparing = state.status === 'idle' || state.status === 'countdown';
  const stepDurationSec = step?.durationSec ?? 0;
  const remainSec = Math.max(0, stepDurationSec - state.elapsedMs / 1000);
  const isWork = step?.kind === 'work';
  const currentExerciseName = ex && step?.kind === 'work' ? exerciseDisplayName(ex, step) : '';
  const isRest = state.status === 'rest' || (state.status === 'paused' && state.resumeStatus === 'rest');
  // Always loop the animation at the exercise's natural tempo so the figure performs
  // multiple reps within a long time-based step (e.g. a 45s stretch shows ~10 cycles
  // at tempoSecPerRep=4s rather than one drawn-out rep).
  const animLoop = isWork;
  const repProgress = undefined;
  const animLoopMs = ex ? Math.max(400, Math.round(ex.tempoSecPerRep * 1000)) : undefined;
  const summaryDay = arm && state.done && loggedCount && plan.programSession &&
    armLogs[0]?.sessionNumber === plan.programSession.sessionNumber && plan.programSession.week < 12
    ? ARM_FOCUS.days.find(d => d.id === plan.programSession?.dayId) : null;
  const homePath = plan.programSession ? '/' : '/quick';
  const isProgramRepStep = !!(step?.kind === 'work' && step.reps != null && step.repRange);
  const repChoices =
    step?.kind === 'work' && step.repRange
      ? Array.from(
          new Set([
            step.repRange.min,
            step.repRange.min + 1,
            step.repRange.min + 2,
            step.repRange.max - 1,
            step.repRange.max,
          ]),
        ).filter((value) => value >= step.repRange!.min && value <= step.repRange!.max)
      : [];
  const currentItemRepIndexes =
    step?.kind === 'work'
      ? state.steps
          .map((stepItem, idx) => ({ stepItem, idx }))
          .filter(
            ({ stepItem }) =>
              stepItem.kind === 'work' &&
              stepItem.blockIndex === step.blockIndex &&
              stepItem.itemIndex === step.itemIndex &&
              stepItem.reps != null,
          )
          .map(({ idx }) => idx)
      : [];
  const currentItemLoggedReps = currentItemRepIndexes.map((idx) => repLogByStep[idx] ?? null);
  const lastLoad = currentItemRepIndexes.filter(i => i <= state.stepIndex && repLogByStep[i] != null)
    .map(i => actuals[i]).filter((actual): actual is SetActual => !!actual).pop();
  const currentSetLoggedValue = repLogByStep[state.stepIndex];
  const previousSetReps = currentItemRepIndexes
    .filter((idx) => {
      const previous = state.steps[idx];
      return (
        idx < state.stepIndex && previous.kind === 'work' &&
        step.kind === 'work' && previous.side === step.side
      );
    })
    .map((idx) => repLogByStep[idx])
    .filter((value): value is number => value != null)
    .pop();
  const programDetails = isProgramRepStep && step.kind === 'work' ? (
    <div className="program-step-grid">
      <div>
        <strong>Set</strong>
        <div className="muted">{step.setIndex ?? 1} / {step.totalSets ?? 1}</div>
      </div>
      <div>
        <strong>Load</strong>
        <div className="muted">{ex && setupLoadLabel(ex, lastLoad?.weightLb ?? step.prescribedWeightLb, lastLoad?.loadUnit ?? step.loadUnit, lastLoad?.band ?? step.band)}</div>
      </div>
      <div>
        <strong>Target</strong>
        <div className="muted">{step.repRange?.min}-{step.repRange?.max} reps</div>
      </div>
      <div>
        <strong>Previous</strong>
        <div className="muted">{repLogLabel(step.previousReps ?? [])}</div>
      </div>
      <div>
        <strong>Today</strong>
        <div className="muted">{repLogLabel(currentItemLoggedReps)}</div>
      </div>
      <div>
        <strong>{tracked ? 'Goal' : 'Next'}</strong>
        <div className="muted">{step.nextSessionTarget ?? 'Beat previous total'}</div>
      </div>
    </div>
  ) : null;

  return (
    <div className={tvMode ? 'player tv-mode' : 'player'} {...tvNavigation}>
      <header className="player-bar">
        <div className="row" style={{ alignItems: 'center', gap: 12, flex: 1 }}>
          <strong>{block?.label ?? '—'}</strong>
          <div className="progress" aria-label="Overall progress">
            <div className="progress-fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <span className="muted player-clock" aria-live="off">
            {fmtTime(elapsedSec)} / {fmtTime(totalSec)}
          </span>
        </div>
        <div className="row">
          <button type="button" aria-pressed={tvMode} onClick={() => setTvMode(!tvMode)}>
            TV mode: {tvMode ? 'On' : 'Off'}
          </button>
          <button type="button" onClick={() => navigate(`/preview/${plan.id}`)}>
            Exit
          </button>
        </div>
      </header>

      {isWork && nextDemo && state.status === 'work' &&
        <link rel="preload" as="image" href={demoUrl(nextDemo.poster.path)} />}
      <div className="player-stage">
        {preparing && (
          <div className={firstEx ? 'player-rest' : 'player-center'}>
            <div className="player-center rest-countdown">
              {state.status === 'idle' ? (
                <>
                  <h2>Ready?</h2>
                  <p className="muted">{plan.name}</p>
                  <button
                    type="button"
                    className="primary"
                    data-tv-primary
                    onClick={() => {
                      primeAudio();
                      setStartedAt(performance.now());
                      dispatch({ type: 'start' });
                    }}
                  >
                    Start
                  </button>
                </>
              ) : (
                <>
                  <h2>GET READY</h2>
                  <div className="countdown">{state.countdown}</div>
                </>
              )}
            </div>
            {firstEx && firstWork && (
              <RestExercisePreview exercise={firstEx} step={firstWork} heading="First up"
                paused />
            )}
          </div>
        )}
        {(state.status === 'work' || state.status === 'paused') &&
          step?.kind === 'work' &&
          ex && (
            <div className="player-work">
              <div className="player-anim">
                <ExerciseAnimation
                  demo={resolveDemo(manifest, ex, step.side, step.loadUnit)}
                  paused={state.status === 'paused'}
                  animationKey={ex.animationKey}
                  exercise={ex}
                  side={step.side}
                  repProgress={repProgress}
                  loop={animLoop}
                  loopMs={animLoopMs}
                  ariaLabel={currentExerciseName}
                  scale={1}
                />
                <h2 aria-live="polite">{currentExerciseName}</h2>
                {(tvMode || tracked) && isProgramRepStep ? (
                  <>
                    <p className="muted">{ex.cues[0]}</p>
                    {tracked && <>
                      <p>{step.recommendation}</p>
                      <p>↑ then ← → Adjust load · OK on weight switches single / each</p>
                    </>}
                  </>
                ) : step.reps != null ? (
                  <>
                    <div className="big-counter" aria-live="polite">{step.reps} reps</div>
                    {isProgramRepStep && (
                      <div className="program-step-panel">
                        {programDetails}
                        <div className="program-rep-buttons">
                          {repChoices.map((choice) => (
                            <button
                              key={choice}
                              type="button"
                              className={choice === currentSetLoggedValue ? 'primary' : ''}
                              onClick={() => {
                                setRepLogByStep((prev) => ({ ...prev, [state.stepIndex]: choice }));
                                dispatch({ type: 'completeWork' });
                              }}
                            >
                              {choice}
                            </button>
                          ))}
                          {step.repRange && (
                            <button
                              type="button"
                              onClick={() => {
                                const plusValue = step.repRange!.max + 1;
                                setRepLogByStep((prev) => ({ ...prev, [state.stepIndex]: plusValue }));
                                dispatch({ type: 'completeWork' });
                              }}
                            >
                              {step.repRange.max}+
                            </button>
                          )}
                          <button
                            type="button"
                            className="danger"
                            onClick={() => {
                              setRepLogByStep((prev) => ({ ...prev, [state.stepIndex]: null }));
                              dispatch({ type: 'completeWork' });
                            }}
                          >
                            Skip set
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="muted">Estimated {fmtTime(step.durationSec ?? 0)}</div>
                    <button
                      type="button"
                      className="primary big"
                      data-tv-primary
                      disabled={state.status !== 'work'}
                      onClick={() => {
                        if (isProgramRepStep) {
                          const fallback = currentSetLoggedValue ?? step.reps ?? step.repRange?.min ?? 0;
                          setRepLogByStep((prev) => ({ ...prev, [state.stepIndex]: fallback }));
                        }
                        dispatch({ type: 'completeWork' });
                      }}
                    >
                      {isProgramRepStep ? 'Log and done' : 'Done'}
                    </button>
                  </>
                ) : (
                  <div className="big-timer">{fmtTime(remainSec)}</div>
                )}
              </div>
              {(tvMode || tracked) && isProgramRepStep ? (
                <section className="program-step-panel tv-set-panel" aria-label="Log this set">
                  {programDetails}
                  <TvRepControls
                    initialLoad={tracked ? {weightLb: lastLoad?.weightLb ?? step.prescribedWeightLb ?? (arm ? 5 : 0),
                      loadUnit: lastLoad?.loadUnit ?? step.loadUnit ?? 'each', ...((lastLoad?.band ?? step.band) && {band: lastLoad?.band ?? step.band}), clean: true} : undefined}
                    stepLb={block?.items[step.itemIndex].programmed?.weightStepLb}
                    key={state.stepIndex}
                    initialReps={currentSetLoggedValue ?? previousSetReps ?? step.reps ?? 0}
                    disabled={state.status !== 'work'}
                    onComplete={(reps, actual) => {
                      if (state.status !== 'work') return;
                      if (tracked) setActuals(prev => ({...prev, [state.stepIndex]: actual}));
                      setRepLogByStep((prev) => ({ ...prev, [state.stepIndex]: reps }));
                      dispatch({ type: 'completeWork' });
                    }}
                  />
                </section>
              ) : (
                <aside className="player-howto-panel" aria-label="How to do it">
                  <h3>How to do it</h3>
                  {ex.instructions.length > 0 && (
                    <ol className="how-to-steps">
                      {ex.instructions.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  )}
                  {ex.cues.length > 0 && (
                    <>
                      <h4>Cues</h4>
                      <ul className="how-to-cues-list">
                        {ex.cues.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </aside>
              )}
            </div>
          )}
        {isRest && step?.kind === 'rest' && (
          <div className="player-rest">
            <div className="player-center rest-countdown">
              <h2>REST</h2>
              <div className="big-timer">{fmtTime(remainSec)}</div>
              {nextExerciseName && (
                <div className="next-up">
                  Next: <strong>{nextExerciseName}</strong>
                </div>
              )}
            </div>
            {nextEx && previewStep && (
              <RestExercisePreview exercise={nextEx} step={previewStep}
                demo={nextDemo} paused={state.status === 'paused'} />
            )}
          </div>
        )}
        {state.status === 'finished' && (
          <div className="player-center">
            <h2>{tracked && !loggedCount ? 'Workout skipped' : 'Workout complete'}</h2>
            {tracked ? <p>{loggedCount > 0
              ? `${plan.name} · ${loggedCount} entries logged`
              : 'All sets skipped. Your scheduled day is still available.'}</p>
              : <p className="muted">Nice work.</p>}
            {summaryDay && <section className="arm-summary">
              <h3>Next targets</h3>
              {summaryDay.exercises.map(e => {
                const history = armLogs.flatMap(l => l.exercises.filter(x => x.exerciseId === e.exerciseId));
                const target = armTarget(e, history, armSettings.weightStepLb);
                return <div key={e.exerciseId}>
                  <span>{byId.get(e.exerciseId)?.name}</span>
                  <strong>{target.nextSessionTarget}</strong>
                </div>;
              })}
            </section>}
            <div className="row">
              <button type="button" data-tv-primary onClick={() => navigate(homePath)}>
                Home
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => navigate(`/preview/${plan.id}`)}
              >
                Back to plan
              </button>
            </div>
          </div>
        )}
      </div>

      {state.status !== 'idle' && state.status !== 'finished' && (
        <footer className="player-controls">
          {!tvMode && !tracked && (
            <button
              type="button"
              aria-label="Skip back"
              onClick={() => dispatch({ type: 'skipBack' })}
            >
              ⏮
            </button>
          )}
          {state.status === 'paused' ? (
            <button
              type="button"
              className="primary"
              data-tv-primary
              onClick={() => dispatch({ type: 'resume' })}
            >
              Resume
            </button>
          ) : (
            <button
              type="button"
              data-tv-primary={isRest || (isWork && step.reps == null) ? true : undefined}
              disabled={state.status === 'countdown'}
              onClick={() => dispatch({ type: 'pause' })}
            >
              Pause
            </button>
          )}
          {((!tvMode && !tracked) || !isProgramRepStep || isRest) && (
            <button
              type="button"
              aria-label={tvMode ? (isRest ? 'Skip rest' : 'Skip exercise') : 'Skip forward'}
              disabled={(tvMode || tracked) && state.status !== 'work' && state.status !== 'rest'}
              onClick={() => dispatch({ type: 'skipForward' })}
            >
              {tvMode ? (isRest ? 'Skip rest' : 'Skip exercise') : '⏭'}
            </button>
          )}
          {nextExerciseName && (
            <span className="next-chip muted">
              Next: <strong>{nextExerciseName}</strong>
            </span>
          )}
        </footer>
      )}
    </div>
  );
}
