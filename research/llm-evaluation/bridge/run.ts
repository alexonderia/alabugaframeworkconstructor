import {generateDraft, type AIProvider, type DraftResult} from '@alabuga/ai';
import {inspectDraft, prepare, describeConstructor} from './core';
import {assertSchema, modelValidator} from './schema';
import {assertResult, recordResult, Replay} from './replay';
import {VERSION, type Arguments, type Call, type Done, type Output, type Phase, type Result,
  type Stage, type Start, type StatusPayload, type Terminal, type Timing, type Trace,
  type TracePosition, type Validation} from './protocol';

export type Exchange = (call: Call, signal: AbortSignal) => Promise<Result>;
export type Emit = (message: Output) => void;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function validations(call: Call, result: Result): {raw_validation: Validation; parsed_validation: Validation} {
  const unavailable = (status: 'missing' | 'not_applicable', reason: string): Validation => ({status, value: null, reason});
  if (!call.arguments) {
    const value = unavailable('not_applicable', 'status_operation');
    return {raw_validation: value, parsed_validation: value};
  }
  try {
    const valid = modelValidator(call.arguments.format);
    let raw = unavailable('missing', result.raw_availability);
    if (result.raw_availability === 'available') {
      let value = false;
      try { value = Boolean(valid(JSON.parse(result.raw_response!))); } catch { /* Invalid model JSON. */ }
      raw = {status: 'measured', value, reason: null};
    }
    return {raw_validation: raw, parsed_validation: result.outcome === 'ok'
      ? {status: 'measured', value: Boolean(valid(result.payload)), reason: null}
      : unavailable('missing', result.error.category)};
  } catch {
    const value = unavailable('missing', 'dynamic_schema_validator_error');
    return {raw_validation: value, parsed_validation: value};
  }
}

export async function run(start: Start, environment: ReturnType<typeof describeConstructor>,
  emit: Emit, exchange: Exchange, signal: AbortSignal): Promise<Done> {
  const {request, materials, initial, context_digest} = prepare(start);
  const began = performance.now();
  const started_at = new Date().toISOString();
  const offset = () => Math.floor(performance.now() - began);
  const deadline = start.deadlines.run_ms === null ? null : AbortSignal.timeout(start.deadlines.run_ms);
  const stop = new AbortController();
  const active = AbortSignal.any(deadline ? [signal, stop.signal, deadline] : [signal, stop.signal]);
  const base = {v: VERSION, run_id: start.run_id};
  const timings: Timing[] = [];
  const attempts = new Map<string, number>();
  let statusAttempts = 0, callNumber = 0, retries = 0, event = 0;
  let latest: DraftResult | null = null, lastCall: Call | null = null;
  let routePhase: Phase = start.verified_state ? 'fill' : 'outline';
  let sectionIndex: number | null = null;
  let stageWindow: Omit<Timing, 'status' | 'end_ms'> | null = null;
  let preview: Call | null = null;
  let forced: {status: Terminal; reason: string} | undefined;
  let errorCode = 'bridge_failure';

  function trace(kind: Trace['event'], data: unknown, position: Partial<TracePosition> = {}) {
    emit({...base, type: 'trace', event: kind, event_index: event++, timestamp: new Date().toISOString(),
      offset_ms: offset(), stage: null, section_index: null, call_id: null, attempt: null, ...position, data});
  }

  function stageEnd(status: Timing['status']) {
    if (!stageWindow) return;
    const timing = {...stageWindow, end_ms: offset(), status};
    timings.push(timing);
    trace('stage_end', timing, {stage: timing.stage, section_index: timing.section_index});
    stageWindow = null;
  }

  function stageStart(stage: Stage, index: number | null) {
    if (stageWindow?.stage === stage && stageWindow.section_index === index) return;
    stageEnd(stageWindow?.section_index != null && latest?.errors[stageWindow.section_index] ? 'failed' : 'completed');
    stageWindow = {stage, section_index: index, start_ms: offset()};
    trace('stage_start', stageWindow, {stage, section_index: index});
  }

  function halt(status: Terminal, reason: string): never {
    forced = {status, reason};
    stop.abort(new Error(reason));
    throw stop.signal.reason;
  }

  const history = start.history;
  let replay: Replay | undefined;
  trace('environment', {...environment, context_digest, profile: start.profile,
    verified_origin: start.verified_state?.origin ?? null, prompt_profile_ref: start.prompt_profile_ref});

  async function call(op: Call['op'], phase: Phase, args: Arguments | null): Promise<unknown> {
    active.throwIfAborted();
    const stage = op === 'status' ? 'connection' : phase;
    const index = stage === 'fill' ? sectionIndex : null;
    if (stage === 'fill' && index === null) return halt('infra', 'Missing section notification from Constructor');
    const key = stage + '/' + index;
    const attempt = op === 'status' ? ++statusAttempts : (attempts.get(key) ?? 0) + 1;
    if (op === 'generate') attempts.set(key, attempt);
    const current: Call = {...base, type: 'call', call_id: 'call-' + (++callNumber), op, stage,
      route_phase: phase, section_index: index, attempt, route: start.routing[phase], arguments: args,
      context: args ? {request: {prompt: request.prompt, audience: request.audience, sources: request.sources},
        prompt_profile_ref: start.prompt_profile_ref} : null,
      started_at: new Date().toISOString(), offset_ms: offset()};
    lastCall = current;

    if (op === 'generate' && start.mode === 'preview') {
      const target = start.preview_target;
      if (!target || target.stage === stage && target.section_index === index && target.attempt === attempt) {
        try { replay?.finish(); } catch (error) {
          errorCode = 'replay_incompatible';
          return halt('infra', message(error));
        }
        preview = current;
        trace('preview', current, {stage, section_index: index, attempt, call_id: current.call_id});
        return halt('preview', 'prompt_captured');
      }
    }
    if (op === 'generate' && attempt > 1 && start.policy === 'first') return halt('first_stopped', 'retry_required');
    if (op === 'generate' && attempt > 1) retries++;

    let record;
    if (replay) {
      try {
        record = replay.next(current);
      } catch (error) {
        errorCode = 'replay_incompatible';
        return halt('infra', message(error));
      }
    } else if (start.mode === 'preview') {
      if (op === 'generate') return halt('infra', 'Preview needs recorded responses before the target');
      return {model: current.route.provider_id, version: 'preview', digest: '', context: 0};
    } else {
      const callDeadline = AbortSignal.timeout(start.deadlines.call_ms);
      const callSignal = AbortSignal.any([active, callDeadline]);
      let result: Result;
      try {
        result = await exchange(current, callSignal);
        assertSchema<Result>('bridge', 'Result', result);
        assertResult(current, result);
      } catch (error) {
        if (active.aborted || callDeadline.aborted) {
          const category = active.aborted ? 'cancelled' : 'timeout';
          result = {...base, type: 'result', call_id: current.call_id, outcome: 'error',
            raw_availability: op === 'status' ? 'not_applicable' : 'unknown',
            effective_prompt: null,
            error: {category, message: active.aborted ? message(active.reason) : 'Provider call timed out',
              retry_triggered: null, engine_code: null, evidence_ref: null}};
        } else {
          errorCode = 'invalid_result';
          return halt('infra', message(error));
        }
      }
      record = recordResult(current, result);
    }
    const {result} = record;
    const received = offset();
    const checks = validations(current, result);
    trace('model_result', {record, replayed: Boolean(replay), elapsed_ms: replay ? null : received - current.offset_ms,
      validation_elapsed_ms: offset() - received, ...checks}, {stage, section_index: index, call_id: current.call_id, attempt});
    active.throwIfAborted();
    if (replay && result.outcome === 'error' && result.error.category === 'cancelled') {
      try { replay.finish(); } catch (error) {
        errorCode = 'replay_incompatible';
        return halt('infra', message(error));
      }
      return halt('cancelled', result.error.message);
    }
    if (result.outcome === 'error') throw new Error(result.error.message);
    return result.payload;
  }

  function provider(fixed?: Phase): AIProvider {
    return {
      contentOnly: true,
      status: () => call('status', fixed ?? 'outline', null) as Promise<StatusPayload>,
      generate: (system, user, format) => call('generate', fixed ?? routePhase, {system, user, format}),
    };
  }

  const save = async (draft: DraftResult) => {
    latest = structuredClone(draft);
    const stage = draft.status.stage;
    if (stage === 'connection') stageStart('connection', null);
    if (stage === 'outline') {
      routePhase = 'outline';
      stageStart('outline', null);
    }
    if (stage === 'section' || stage === 'check') {
      routePhase = 'fill';
      sectionIndex = draft.status.current - 1;
      stageStart('fill', sectionIndex);
    }
    const relatedCall = stage !== 'section' && lastCall?.stage === stageWindow?.stage &&
      lastCall?.section_index === stageWindow?.section_index ? lastCall : null;
    trace('snapshot', latest, {
      stage: stage === 'check' ? 'check' : stageWindow?.stage ?? null,
      section_index: stageWindow?.section_index ?? null, call_id: relatedCall?.call_id ?? null,
      attempt: relatedCall?.attempt ?? null,
    });
  };
  const check = async (section: NonNullable<DraftResult['sections'][number]>) => {
    trace('compiled', structuredClone(section), {stage: 'check', section_index: sectionIndex,
      call_id: lastCall?.call_id ?? null, attempt: lastCall?.attempt ?? null});
    return [];
  };

  let status: Terminal = 'failed', reason: string | null = null;
  try {
    if (history) {
      errorCode = 'replay_incompatible';
      replay = new Replay(history, environment.environment_digest, context_digest);
    }
    let draft = initial;
    const plan = start.profile === 'outline_only' || start.profile === 'document_staged' && !start.verified_state;
    if (plan) {
      draft = await generateDraft(draft, provider('outline'), materials, active, save, check, undefined, {outlineOnly: true});
    }
    const canFill = start.profile !== 'outline_only' && (!plan || draft.awaitingOutline && draft.status.stage === 'outline');
    if (canFill && !active.aborted) {
      routePhase = start.profile === 'fragment_direct' ? 'outline' : 'fill';
      lastCall = null;
      draft = await generateDraft(draft, provider(start.profile === 'fragment_direct' ? undefined : 'fill'),
        materials, active, save, check, start.verified_state?.only ?? undefined);
    }
    latest = draft;
    if (forced) ({status, reason} = forced);
    else if (active.aborted) {
      status = 'cancelled';
      reason = deadline?.aborted && !signal.aborted ? 'run_timeout' : message(active.reason);
    } else {
      replay?.finish();
      status = draft.status.stage === 'ready' || draft.status.stage === 'outline' && draft.awaitingOutline
        ? 'completed' : 'failed';
      reason = status === 'failed' ? draft.status.message : null;
      if (start.mode === 'preview') {
        status = 'infra';
        reason = 'Preview target was not reached';
      }
    }
  } catch (error) {
    status = 'infra';
    reason = message(error);
  }
  stageEnd(status === 'first_stopped' || status === 'infra' ? 'interrupted' : status);
  if (status === 'infra') emit({...base, type: 'error', code: errorCode, message: reason ?? 'Bridge failure',
    call_id: (lastCall as Call | null)?.call_id ?? null});
  return {...base, type: 'done', status, reason, started_at, elapsed_ms: offset(), retries,
    stage_timings: timings, draft: latest, ...(latest ? inspectDraft(latest) : {document: null, document_issues: []}),
    preview};
}
