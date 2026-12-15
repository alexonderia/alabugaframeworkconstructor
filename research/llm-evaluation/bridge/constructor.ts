import {createInterface} from 'node:readline';
import {describeConstructor} from './core';
import {assertSchema, canonicalJson} from './schema';
import {run, type Emit, type Exchange} from './run';
import {VERSION, type Call, type Cancel, type Catalog, type Done, type Result, type Start} from './protocol';

const input = createInterface({input: process.stdin, crlfDelay: Infinity, terminal: false});
const emit: Emit = output => { process.stdout.write(JSON.stringify(output) + '\n'); };
const text = (error: unknown) => error instanceof Error ? error.message : String(error);
let active: {id: string; live: boolean; abort: AbortController} | undefined;
let pending: {call: Call; receive: (result: Result) => void; reject: (error: Error) => void} | undefined;
let closed = false;
const expired = new Set<string>();

function problem(code: string, error: unknown, run_id: string | null = null, call_id: string | null = null) {
  emit({v: VERSION, type: 'error', run_id, call_id, code, message: text(error)});
}

const exchange: Exchange = (call, signal) => new Promise((resolve, reject) => {
  const interrupt = () => {
    expired.add(call.run_id + '\0' + call.call_id);
    finish(() => reject(signal.reason));
  };
  const finish = (callback: () => void) => {
    pending = undefined;
    signal.removeEventListener('abort', interrupt);
    callback();
  };
  if (signal.aborted) {
    reject(signal.reason);
    return;
  }
  pending = {call, receive: result => finish(() => resolve(result)), reject: error => finish(() => reject(error))};
  signal.addEventListener('abort', interrupt, {once: true});
  emit(call);
});

async function start(request: Start | Catalog) {
  const id = request.run_id;
  const abort = new AbortController();
  active = {id, abort, live: request.mode === 'execute'};
  const began = Date.now();
  const base = {v: VERSION, run_id: id, type: 'done' as const};
  const terminal = (status: Done['status'], reason: string | null): Done => ({
    ...base, status, reason, started_at: new Date(began).toISOString(), elapsed_ms: Date.now() - began,
    draft: null, retries: 0, stage_timings: [], document: null, document_issues: [], preview: null,
  });
  let done: Done;
  try {
    // Re-read the identity before each job. Replay checks content as well as the checked-out commit.
    const environment = describeConstructor();
    if (request.mode === 'catalog') {
      emit({v: VERSION, run_id: id, type: 'trace', event_index: 0, event: 'environment',
        timestamp: new Date().toISOString(), offset_ms: 0, call_id: null, stage: null, section_index: null,
        attempt: null, data: environment});
      done = terminal('completed', null);
    } else {
      if (closed && request.mode === 'execute') abort.abort(new Error('stdin_closed'));
      done = await run(request, environment, emit, exchange, abort.signal);
    }
  } catch (error) {
    problem('start_failed', error, id);
    done = terminal('infra', text(error));
  }
  active = undefined;
  expired.clear();
  emit(done);
}

input.on('line', line => {
  let data: {type?: string; run_id?: string; call_id?: string} | undefined;
  try {
    data = JSON.parse(line);
    canonicalJson(data);
    switch (data?.type) {
      case 'start':
        assertSchema<Start | Catalog>('bridge', 'Start', data);
        if (active) {
          problem('worker_busy', 'Wait for the active run to finish', data.run_id);
          return;
        }
        void start(data);
        break;
      case 'result':
        assertSchema<Result>('bridge', 'Result', data);
        if (expired.has(data.run_id + '\0' + data.call_id)) {
          problem('late_result', 'The call deadline or cancellation already ended this call', data.run_id, data.call_id);
          return;
        }
        if (pending?.call.run_id !== data.run_id || pending.call.call_id !== data.call_id) {
          problem('unexpected_result', 'No pending call for this result', data.run_id, data.call_id);
          return;
        }
        pending.receive(data);
        break;
      case 'cancel':
        assertSchema<Cancel>('bridge', 'Cancel', data);
        if (active?.id === data.run_id) active.abort.abort(new Error(data.reason));
        else problem('unknown_run', 'No active run for this cancellation', data.run_id);
        break;
      default:
        throw new Error('Expected start, result or cancel');
    }
  } catch (error) {
    const run = typeof data?.run_id === 'string' ? data.run_id : null;
    const call = typeof data?.call_id === 'string' ? data.call_id : null;
    if (data?.type === 'result' && pending?.call.run_id === run && pending.call.call_id === call) {
      pending.reject(new Error(text(error)));
    } else {
      problem('invalid_message', error, run, call);
    }
  }
});

input.on('close', () => {
  closed = true;
  if (active?.live) active.abort.abort(new Error('stdin_closed'));
});

for (const name of ['SIGINT', 'SIGTERM'] as const) {
  process.on(name, () => {
    active?.abort.abort(new Error(name));
    input.close();
    process.stdin.pause();
    process.exitCode = name === 'SIGINT' ? 130 : 143;
  });
}

process.stdout.on('error', error => {
  process.stderr.write('Bridge output failure: ' + text(error) + '\n');
  active?.abort.abort(error);
  input.close();
  process.stdin.pause();
  process.exitCode = 1;
});
