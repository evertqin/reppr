import { defaultVariant } from '../../animation/resolveDemo';
import { primeAudio } from '../../audio/beeps';
import { guidedSets } from '../player/guided';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildLibrary } from '../../data/exercises';
import { activeUserEnrichments } from '../../storage/enrichments';
import { estimateDurationSec } from '../generator';
import { usePlansStore } from '../history/store';
import {
  HYPERTROPHY_PROGRAM,
  type ProgramSessionLog,
  buildProgramExerciseLookup,
  fmtActual,
  createProgramPlan,
  ensureProgramExercisesExist,
  getProgramDay,
  getScheduledPrimaryDay,
  normalizeLoggedReps,
  resolveExerciseTarget,
} from './model';
import { useEditions } from './editionStore';
import { materialize, key, starter } from './programExchange';
import { ARM_FOCUS, armSession } from './armFocus';
import { CHEST_ARMS_ID } from '../../domain/timing';
import { chestArmsSession, exerciseIds as chestExerciseIds, holdFor, type PairMove } from './chestArms';
import { useProgramStore } from './store';
import { useSettingsStore } from '../settings/store';
import { useTvNavigation } from '../player/useTvNavigation';

function fmtWeight(weightLb: number): string {
  if (weightLb <= 0) return 'Bodyweight';
  return `${weightLb} lb each`;
}

const PROGRAM_CHOICES = [
  { id: HYPERTROPHY_PROGRAM.id, name: HYPERTROPHY_PROGRAM.name },
  { id: ARM_FOCUS.id, name: ARM_FOCUS.name },
  { id: CHEST_ARMS_ID, name: '12-Week Chest & Arms' },
];

export function MyProgramPage() {
  const navigate = useNavigate();
  const manual = useSettingsStore(s => s.manualLogging);
  const tvMode = useSettingsStore((state) => state.tvMode);
  const setTvMode = useSettingsStore((state) => state.setTvMode);
  const {
    activeProgramId,
    selectProgram,
    armLogs,
    armSettings,
    configureArm,
    chestLogs,
    chestFinish,
    setChestFinish,
    sessionCursor,
    selectedDayId,
    selectDay,
    logs,
  } = useProgramStore();
  const arm = activeProgramId === ARM_FOCUS.id;
  const {versions,active}=useEditions();
  const edition=versions.find(v=>key(v)===active);
  const armDefinition=useMemo(()=>edition?materialize(edition):ARM_FOCUS,[edition]);
  const program = arm ? armDefinition : HYPERTROPHY_PROGRAM;
  const tvNavigation = useTvNavigation(tvMode, activeProgramId);
  const upsertPlan = usePlansStore((state) => state.upsertPlan);

  const library = useMemo(() => buildLibrary(activeUserEnrichments()), []);
  const byId = useMemo(
    () => new Map(library.map((exercise) => [exercise.id, exercise])),
    [library],
  );
  const missingExerciseIds = useMemo(
    () => ensureProgramExercisesExist(program, byId),
    [byId, program],
  );

  const switchProgram = (
    <div className="row">
      <span>Switch program</span>
      {PROGRAM_CHOICES.filter((choice) => choice.id !== activeProgramId).map((choice) => (
        <button key={choice.id} type="button" onClick={() => selectProgram(choice.id)}>
          {choice.name}
        </button>
      ))}
    </div>
  );
  if (activeProgramId === CHEST_ARMS_ID) {
    const chest = chestArmsSession(chestLogs.length, chestLogs, byId, { finish: chestFinish });
    const shell = tvMode ? 'card tv-mode' : 'card';
    if (!chest) {
      return (
        <div className={shell} {...tvNavigation}>
          <h1>12-Week Chest &amp; Arms complete</h1>
          <p>{chestLogs.length} workouts saved. Compare chest and arm measurements with your logs.</p>
          {switchProgram}
          <ArmHistory logs={chestLogs} byId={byId} />
        </div>
      );
    }
    const { plan: chestPlan, day, week, phase, targets } = chest;
    const missingChestIds = chestExerciseIds().filter((id) => !byId.has(id));
    if (!manual)
      chestPlan.estimatedDurationSec =
        8 + guidedSets(chestPlan, byId).reduce((sum, s) => sum + (s.elapsedTarget + s.rest) / 1000, 0);
    const start = () => {
      upsertPlan(chestPlan);
      if (!manual) primeAudio();
      navigate(`/play/${chestPlan.id}`, { state: { guided: !manual, practice: false } });
    };
    const loadText = (move: PairMove) => {
      if (move.holdSec) return `${holdFor(move, week)} s hold${byId.get(move.exerciseId)?.unilateral ? ' each side' : ''}`;
      const t = targets[move.exerciseId];
      const range = `${t.repRange.min}-${t.repRange.max}${byId.get(move.exerciseId)?.unilateral ? '/side' : ''}`;
      if (t.band) return `${t.band.replace('-', ' ')} band × ${range}`;
      if (move.load === 'bodyweight') return `Bodyweight × ${range}`;
      return `${t.targetWeightLb} lb ${(t.loadUnit ?? move.loadUnit) === 'single' ? 'single' : 'each'} × ${range}`;
    };
    return (
      <div className={shell} {...tvNavigation}>
        <header className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ marginBottom: 6 }}>My Program</h1>
            <div className="muted" style={{ fontSize: '1rem' }}>12-Week Chest &amp; Arms</div>
            <div className="muted">Week {week} of 12 · Session {chestLogs.length + 1} of 48</div>
          </div>
          <div className="row">
            <button type="button" autoFocus={!tvMode} aria-pressed={tvMode} onClick={() => setTvMode(!tvMode)}>
              TV mode: {tvMode ? 'On' : 'Off'}
            </button>
            <button type="button" className="primary" data-tv-primary onClick={start}>
              Start workout
            </button>
          </div>
        </header>
        {missingChestIds.length > 0 && (
          <p role="alert" style={{ color: 'var(--danger)' }}>
            Missing exercise IDs in library: {missingChestIds.join(', ')}
          </p>
        )}
        <section className="program-today">
          <h2 style={{ marginBottom: 4 }}>Week {week} · {day.label}</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Estimated time · ~{Math.round(chestPlan.estimatedDurationSec / 60)} min · {day.focus}
          </p>
        </section>
        {switchProgram}
        <div className="row">
          <button onClick={() => useSettingsStore.setState({ manualLogging: !manual })}>
            Mode · {manual ? 'Manual logging' : 'Follow along'}
          </button>
          <button type="button" aria-pressed={chestFinish} onClick={() => setChestFinish(!chestFinish)}>
            Easy 4-min finish · {chestFinish ? 'On' : 'Off'}
          </button>
        </div>
        <section>
          <h3>{phase.label} · {phase.effort}</h3>
          <p>{phase.note}</p>
          <p className="muted">
            Alternate each pair: A1, 20 s switch, A2, then rest and repeat. Change the dumbbell setting only
            between pairs. Extend a rest if reps or form slip. Wed and Fri: easy cycling or rest. Sun: off.
          </p>
        </section>
        <section>
          <h3 style={{ marginBottom: 10 }}>Session Overview</h3>
          <ul className="plan-list">
            {day.pairs.map((pair, pairIndex) => {
              const block = chestPlan.blocks.find((b) => b.id === `pair-${pair.id}`);
              return (
                <li key={pair.id} className="plan-item">
                  <div className="plan-thumb" aria-hidden="true">{pair.id}</div>
                  <div className="plan-meta">
                    <div className="plan-name">
                      Pair {pair.id} · {block?.rounds ?? 0} rounds · rest {pair.roundRestSec} s
                      {pairIndex < day.pairs.length - 1 ? ' · 45 s change after' : ''}
                    </div>
                    {pair.moves.map((move, i) => {
                      const t = targets[move.exerciseId];
                      return (
                        <div key={move.exerciseId}>
                          <div>
                            {pair.id}{i + 1} · {byId.get(move.exerciseId)?.name ?? move.exerciseId} · {loadText(move)}
                          </div>
                          {t && <div className="muted">Last time: {t.previousPerformance ?? 'No previous data'} · {t.recommendation}</div>}
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="muted">
            Warm-up 4 min · {chestFinish ? 'easy finish 4 min · ' : ''}cool-down 3 min. Loads are starting
            guesses until you log clean sets; bands progress one level at a time.
          </p>
        </section>
        <footer style={{ marginTop: 16 }}>
          <button type="button" className="primary" onClick={start}>Start workout</button>
        </footer>
        <ArmHistory logs={chestLogs} byId={byId} />
      </div>
    );
  }
  const session = arm ? armSession(armLogs.length, armLogs, armSettings, byId, armDefinition) : null;
  if (arm && !session) {
    const reps = armLogs.flatMap((l) => l.exercises.flatMap((e) => e.repsCompleted));
    return (
      <div className={tvMode ? 'card tv-mode' : 'card'} {...tvNavigation}>
        <h1>12-Week Arm Focus complete</h1>
        <p>
          Week 12 finished · {armLogs.length} workouts ·{' '}
          {reps.reduce<number>((n, r) => n + (r ?? 0), 0)} reps
        </p>
        <p>Your results are saved. You can review each session below.</p>
        {switchProgram}
        <ArmHistory logs={armLogs} byId={byId} />
      </div>
    );
  }
  const scheduledDay = getScheduledPrimaryDay(HYPERTROPHY_PROGRAM, sessionCursor);
  const selectedDay =
    session?.selectedDay ??
    (selectedDayId
      ? (getProgramDay(HYPERTROPHY_PROGRAM, selectedDayId) ?? scheduledDay)
      : scheduledDay);

  const week =
    session?.week ??
    Math.min(
      HYPERTROPHY_PROGRAM.weeks,
      Math.floor(sessionCursor / HYPERTROPHY_PROGRAM.primaryDaysPerWeek) + 1,
    );
  const sessionNumber = sessionCursor + 1;

  const latestByExercise = buildProgramExerciseLookup(logs);
  const exerciseTargets =
    session?.exerciseTargets ??
    Object.fromEntries(
      selectedDay.exercises.map((exercise) => {
        const key = `${selectedDay.id}:${exercise.exerciseId}`;
        const last = latestByExercise[key];
        const invalid = last?.guidedTargets && (last.skippedSetIndexes.length ||
          last.actuals?.some(a => !a?.clean || a.weightLb !== last.actuals?.[0]?.weightLb || a.loadUnit !== last.actuals?.[0]?.loadUnit));
        const previousReps = invalid ? [] : normalizeLoggedReps(last);
        const target = resolveExerciseTarget({
          program: HYPERTROPHY_PROGRAM,
          template: exercise,
          week,
          previousReps,
          previousWeightLb: last?.actuals?.find(a => a)?.weightLb ?? last?.targetWeightLb,
        });
        if (last?.guidedTargets && last.repsCompleted.every(r => r == null) && !last.skippedSetIndexes.length)
          target.previousPerformance = 'Guided · unconfirmed';
        return [exercise.exerciseId, target];
      }),
    );

  const plan =
    session?.plan ??
    createProgramPlan({
      program: HYPERTROPHY_PROGRAM,
      day: selectedDay,
      week,
      sessionNumber,
      exerciseTargets,
    });
  if (!session) plan.estimatedDurationSec = estimateDurationSec(plan, byId);

  if (!manual) {
    if (!arm) {
      for (const item of plan.blocks[0].items) {
        const last = latestByExercise[selectedDay.id + ':' + item.exerciseId];
        if (item.programmed) item.programmed.loadUnit =
          last?.actuals?.find(a => a)?.loadUnit ?? last?.guidedUnit ?? defaultVariant(item.exerciseId);
      }
    }
    plan.estimatedDurationSec = 8 + guidedSets(plan, byId).reduce((sum, s) => sum + (s.elapsedTarget + s.rest) / 1000, 0);
  }

  const onStartWorkout = () => {
    if (arm && plan.programSession) plan.programSession.edition = key(edition??starter);
    upsertPlan(plan);
    if (!manual) primeAudio();
    navigate(`/play/${plan.id}`, { state: { guided: !manual, practice: !arm && selectedDay.id !== scheduledDay.id } });
  };

  return (
    <div className={tvMode ? 'card tv-mode' : 'card'} {...tvNavigation}>
      <header className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ marginBottom: 6 }}>My Program</h1>
          <div className="muted" style={{ fontSize: '1rem' }}>
            {program.name}
          </div>
          <div className="muted">
            Week {week} of {program.weeks}
          </div>
        </div>
        <div className="row">
          <button
            type="button"
            autoFocus={!tvMode}
            aria-pressed={tvMode}
            onClick={() => setTvMode(!tvMode)}
          >
            TV mode: {tvMode ? 'On' : 'Off'}
          </button>
          <button type="button" className="primary" data-tv-primary onClick={onStartWorkout}>
            Start workout
          </button>
        </div>
      </header>
      {tvMode && !arm && (
        <p className="muted">Use the arrow buttons to choose an action and OK to confirm.</p>
      )}

      {missingExerciseIds.length > 0 && (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          Missing exercise IDs in library: {missingExerciseIds.join(', ')}
        </p>
      )}

      <section className="program-today">
        <h2 style={{ marginBottom: 4 }}>{arm ? `Week ${week} · ${selectedDay.label}` : 'Today'}</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          {arm ? 'Estimated time' : selectedDay.label} · ~
          {Math.round(plan.estimatedDurationSec / 60)} min
        </p>
        <p className="muted" style={{ marginTop: 0 }}>
          {selectedDay.focus}
        </p>
      </section>

      {arm && <div className="row"><button onClick={()=>navigate('/program/editor')}>Edit program</button><button onClick={()=>navigate('/program/editor?preview=1')}>Preview day</button></div>}
      {switchProgram}
      <div className="row">
        <button onClick={() => useSettingsStore.setState({manualLogging: !manual})}>
          Mode · {manual ? 'Manual logging' : 'Follow along'}
        </button>
        {!manual && <span className="muted">{!arm && selectedDay.id !== scheduledDay.id ? 'Practice · schedule unchanged' : 'Automatic sets and rests · optional review'}</span>}
      </div>
      {arm ? (
        <section>
          <h3>{ARM_FOCUS.phases.find((p) => p.weekStart <= week && week <= p.weekEnd)?.label}</h3>
          <p>
            Friday · Easy cycling or rest. Sunday · Off. Missed a day? Resume with the next lift.
          </p>
          <p>
            Count strict reps and leave about two in reserve.
            {week === 1 && ' Try curls at 25 lb per hand and adjust before logging.'}
          </p>
          <p className="muted">
            {manual ? 'Estimates use the top of each range and include weight changes.' : 'Follow along starts at the low end of each rep range.'} Longer rests may trim
            sets.
          </p>
          <div className="row">
            <button
              type="button"
              aria-pressed={armSettings.weightStepLb === 2.5}
              onClick={() =>
                configureArm({ weightStepLb: armSettings.weightStepLb === 5 ? 2.5 : 5 })
              }
            >
              {armSettings.weightStepLb} lb steps ·{' '}
              {armSettings.weightStepLb === 5 ? 'I have 2.5 lb increments' : 'Use 5 lb steps'}
            </button>
            <button
              type="button"
              onClick={() =>
                configureArm({
                  restSec:
                    armSettings.restSec === 0
                      ? 120
                      : armSettings.restSec === 120
                        ? 150
                        : armSettings.restSec === 150
                          ? 180
                          : 0,
                })
              }
            >
              Rest ·{' '}
              {armSettings.restSec
                ? armSettings.restSec + 's'
                : week === 11
                  ? '180s deload'
                  : '90s / 120s'}
            </button>
          </div>
          {week >= 2 && week <= 10 && (
            <>
              <p>
                Direct sets per week for each arm muscle. Increase only if recovered, progressing
                and within an hour.
              </p>
              <div className="row">
                {([8, 10, 12] as const)
                  .filter((n) => week >= 7 || n <= 10)
                  .map((volume) => (
                    <button
                      key={volume}
                      type="button"
                      aria-pressed={armSettings.volume === volume}
                      className={armSettings.volume === volume ? 'chip selected' : 'chip'}
                      onClick={() => configureArm({ volume })}
                    >
                      {volume} sets
                    </button>
                  ))}
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="program-day-select" aria-label="Choose session day">
          <h3>Choose a different day</h3>
          <div className="row">
            {HYPERTROPHY_PROGRAM.days.map((day) => {
              const active = day.id === selectedDay.id;
              return (
                <button
                  key={day.id}
                  type="button"
                  className={active ? 'chip selected' : 'chip'}
                  onClick={() => selectDay(day.id)}
                  aria-pressed={active}
                >
                  {day.label}
                </button>
              );
            })}
            {selectedDayId && (
              <button type="button" onClick={() => selectDay(null)}>
                Back to scheduled day
              </button>
            )}
          </div>
        </section>
      )}

      <section>
        <h3 style={{ marginBottom: 10 }}>Session Overview</h3>
        <ul className="plan-list">
          {selectedDay.exercises.map((exercise, index) => {
            const target = exerciseTargets[exercise.exerciseId];
            const previous =
              target.previousPerformance ??
              (target.previousReps.length > 0
                ? target.previousReps.join(' / ')
                : 'No previous data');
            return (
              <li key={exercise.exerciseId} className="plan-item">
                <div className="plan-thumb" aria-hidden="true">
                  {target.targetWeightLb > 0 ? `${target.targetWeightLb}` : 'BW'}
                </div>
                <div className="plan-meta">
                  <div className="plan-name">
                    {byId.get(exercise.exerciseId)?.name ?? exercise.exerciseId}
                  </div>
                  <div className="muted">
                    {plan.blocks[0].items[index].programmed?.loadUnit === 'single'
                      ? target.targetWeightLb + ' lb single'
                      : fmtWeight(target.targetWeightLb)}
                    {arm && byId.get(exercise.exerciseId)?.unilateral ? ' · each side' : ''} x{' '}
                    {target.repRange.min}-{target.repRange.max} x {exercise.sets} · Rest{' '}
                    {exercise.restSec}s
                  </div>
                  {arm && <div>{target.recommendation}</div>}
                  <div className="muted">Last time: {previous}</div>
                  <div className="muted">Today&apos;s goal: {target.nextSessionTarget}</div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <footer style={{ marginTop: 16 }}>
        <button type="button" className="primary" onClick={onStartWorkout}>
          Start workout
        </button>
      </footer>
      {arm && <ArmHistory logs={armLogs} byId={byId} />}
    </div>
  );
}

function ArmHistory({
  logs,
  byId,
}: {
  logs: ProgramSessionLog[];
  byId: ReadonlyMap<string, { name: string }>;
}) {
  if (!logs.length) return null;
  return (
    <section>
      <h3>Training history</h3>
      {logs.map((log) => (
        <details key={log.id}>
          <summary>
            Week {log.week} · {log.dayLabel}{log.guided && ` · Guided · ${log.guided}`}
          </summary>
          {log.exercises.map((e) => (
            <p key={e.exerciseId}>
              {byId.get(e.exerciseId)?.name}
              {e.unilateral && ' (R / L)'} ·{' '}
              {e.repsCompleted
                .map((rep, i) => {
                  const a = e.actuals?.[i];
                  if (log.guided === 'unconfirmed' && !e.skippedSetIndexes.includes(i)) {
                    return `${e.guidedTargets?.[i]} planned · unconfirmed`;
                  }
                  return a ? fmtActual(rep, a) : 'Skipped';
                })
                .join(' / ')}
            </p>
          ))}
        </details>
      ))}
    </section>
  );
}
