import type {Call, CallRecord, History, Result} from './protocol';
import {assertSchema, hashJson} from './schema';

export function assertResult(call: Call, result: Result) {
  if (result.run_id !== call.run_id || result.call_id !== call.call_id) {
    throw new Error('Result does not match the pending call');
  }
  if (call.op === 'status') {
    if (result.effective_prompt !== null || result.raw_availability !== 'not_applicable') {
      throw new Error('A status operation has no model output or prompts');
    }
    if (result.outcome === 'ok') assertSchema('bridge', 'StatusPayload', result.payload);
  } else if ((!result.effective_prompt && !(result.outcome === 'error' &&
      result.raw_availability === 'unknown' && ['cancelled', 'timeout'].includes(result.error.category))) ||
      result.raw_availability === 'not_applicable' ||
      result.outcome !== 'ok' && result.raw_availability === 'parsed_only') {
    throw new Error('A generate operation needs the effective prompt and applicable raw availability');
  }
  for (const sample of result.telemetry ?? []) {
    if (sample.run_id !== call.run_id || sample.call_id !== call.call_id || sample.stage !== call.stage) {
      throw new Error('Telemetry does not match its call');
    }
    if (sample.layer !== 'client' && call.route.hardware_ref &&
        hashJson(sample.hardware_ref) !== hashJson(call.route.hardware_ref)) {
      throw new Error('Engine or host telemetry must refer to the inference host');
    }
  }
}

export function recordResult(call: Call, result: Result): CallRecord {
  return {call, result, sha256: hashJson({call, result})};
}

function comparable(call: Call) {
  return {call_id: call.call_id, op: call.op, stage: call.stage, route_phase: call.route_phase, section_index: call.section_index,
    attempt: call.attempt, route: call.route, arguments: call.arguments, context: call.context};
}

export class Replay {
  private index = 0;

  constructor(private readonly history: History, environment: string, context: string) {
    if (history.environment_digest !== environment) throw new Error('Constructor environment mismatch');
    if (history.context_digest !== context) throw new Error('Run context mismatch');
    if (history.effective_requests.length !== history.records.length) throw new Error('Incomplete effective request list');
    const ids = new Set<string>();
    const sourceRun = history.records[0]?.call.run_id;
    for (const [index, entry] of history.records.entries()) {
      const {call, result, sha256} = entry;
      if (call.run_id !== sourceRun || ids.has(call.call_id) || hashJson({call, result}) !== sha256) {
        throw new Error('Damaged or mixed replay history at position ' + (index + 1));
      }
      ids.add(call.call_id);
      assertResult(call, result);
      if (hashJson(result.effective_prompt) !== hashJson(history.effective_requests[index])) {
        throw new Error('Effective prompt mismatch at position ' + (index + 1));
      }
    }
  }

  next(call: Call): CallRecord {
    const entry = this.history.records[this.index];
    if (!entry || hashJson(comparable(entry.call)) !== hashJson(comparable(call))) {
      throw new Error('Call, constructor prompt or dynamic schema mismatch at position ' + (this.index + 1));
    }
    this.index++;
    return entry;
  }

  finish() {
    if (this.index !== this.history.records.length) throw new Error('Unused responses in history');
  }
}
