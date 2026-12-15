import {test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {generateDraft, newDraft, type AIProvider, type DraftResult} from '@alabuga/ai';
import type {Section} from '@alabuga/framework/schema';
import {Dataset} from '../bridge/dataset';
import {assertSchema, hashJson} from '../bridge/schema';
import type {Arguments, Call, CallRecord, Done, History, Output, Phase, Result, Start, Trace} from '../bridge/protocol';
import {fixtureResponse, modelStatus} from './fixtures/provider';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const script = fileURLToPath(new URL('../bridge/constructor.ts', import.meta.url));
const dataset = new Dataset(fileURLToPath(new URL('./fixtures/lumen/', import.meta.url)));
const ref = (id: string) => ({id, version: 1});
const prompt = {...ref('constructor_default'), target: 'generation', base: 'constructor', overrides: {}};
const prompt_profile_ref = {...ref(prompt.id), sha256: hashJson(prompt)};
const route = (provider_id: string) => ({provider_id, configuration_ref: null, hardware_ref: null, transport_ref: null});

function job(task: string): Start {
  const set = task.startsWith('web_') ? 'websites' : 'presentations';
  return {v: '1.0', type: 'start', mode: 'execute', run_id: task, ...dataset.input(set, ref(task)),
    routing: {outline: route('fixture-outline'), fill: route('fixture-fill')},
    prompt_profile_ref, deadlines: {call_ms: 5000, run_ms: 20000}};
}

const response = (start: Start, call: Call): Result => ({
  v: '1.0', type: 'result', run_id: call.run_id, call_id: call.call_id, outcome: 'ok',
  effective_prompt: call.arguments ? {system: call.arguments.system, user: call.arguments.user} : null,
  raw_availability: call.arguments ? 'parsed_only' : 'not_applicable',
  payload: call.arguments ? fixtureResponse({args: call.arguments, index: call.section_index,
    count: start.request.count, kind: start.request.kind}) : modelStatus(call.route.provider_id),
});

type Send = (value: unknown) => void;
type Reply = (call: Call, send: Send) => Result | undefined;

async function worker(t: TestContext, start: Start, reply: Reply = c => response(start, c), setup?: (send: Send) => void) {
  const child = spawn(process.execPath, ['--import', 'tsx', script], {cwd: root, stdio: ['pipe', 'pipe', 'pipe']});
  t.after(() => { if (child.exitCode === null) child.kill(); });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const lines = createInterface({input: child.stdout, crlfDelay: Infinity});
  const send: Send = value => { child.stdin.write(JSON.stringify(value) + '\n'); };
  const messages: Output[] = [];
  setup?.(send);
  send(start);
  for await (const line of lines) {
    const data: Output = JSON.parse(line);
    assertSchema('bridge', data.type[0].toUpperCase() + data.type.slice(1), data);
    messages.push(data);
    if (data.type === 'call') {
      const result = reply(data, send);
      if (result) send(result);
    }
    if (data.type === 'done') {
      child.stdin.end();
      assert.equal(stderr, '');
      return {done: data, messages};
    }
  }
  assert.fail('No terminal message: ' + stderr);
}

function traces(messages: Output[], event: Trace['event']) {
  return messages.filter((item): item is Trace => item.type === 'trace' && item.event === event);
}

function history(messages: Output[]): History {
  const env = traces(messages, 'environment')[0].data as Pick<History, 'environment_digest' | 'context_digest'>;
  const records = traces(messages, 'model_result').map(item => (item.data as {record: CallRecord}).record);
  return {environment_digest: env.environment_digest, context_digest: env.context_digest,
    records, effective_requests: records.map(record => record.result.effective_prompt)};
}

function portable(value: unknown) {
  const ids = new Map<string, string>();
  return JSON.parse(JSON.stringify(value, (key, entry: unknown) => {
    if (key === 'updated' && typeof entry === 'number') return 0;
    if (typeof entry !== 'string') return entry;
    const match = entry.match(/^((?:section-|block-)?)[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
    if (!match) return entry;
    if (!ids.has(entry)) ids.set(entry, match[1] + 'fixture-id-' + (ids.size + 1));
    return ids.get(entry);
  }));
}

async function direct(start: Start, fixture = (call: Call) => response(start, call)) {
  const snapshots: DraftResult[] = [];
  const compiled: Section[] = [];
  const calls: (Arguments | null)[] = [];
  const save = async (d: DraftResult) => { snapshots.push(structuredClone(d)); };
  const check = async (section: Section) => { compiled.push(structuredClone(section)); return []; };
  const signal = new AbortController().signal;
  const attempts = new Map<string, number>();
  function provider(fixed?: Phase): AIProvider {
    return {
      contentOnly: true,
      status: async () => {
        calls.push(null);
        return modelStatus(start.routing[fixed ?? 'outline'].provider_id);
      },
      generate: async (system, user, format) => {
        const draft = snapshots.at(-1)!;
        const stage = draft.status.stage === 'outline' ? 'outline' : 'fill';
        const section_index = stage === 'fill' ? draft.status.current - 1 : null;
        const key = stage + ':' + section_index;
        const attempt = (attempts.get(key) ?? 0) + 1;
        attempts.set(key, attempt);
        const args = {system, user, format};
        calls.push(args);
        const result = fixture({v: '1.0', type: 'call', run_id: start.run_id, op: 'generate',
          call_id: 'call-' + calls.length, route: start.routing[fixed ?? stage], route_phase: fixed ?? stage,
          stage, section_index, attempt, started_at: '', offset_ms: 0, arguments: args, context: null});
        if (result.outcome === 'error') throw new Error(result.error.message);
        return result.payload;
      },
    };
  }

  let draft = newDraft(start.request, 'research', 'research', 'constructor-research');
  const state = start.verified_state;
  if (state) {
    draft.title = state.title;
    draft.outline = state.outline;
    draft.sections = Array.from({length: start.request.count}, (_, index) => state.prefix_sections[index] ?? null);
  }
  if (start.profile === 'outline_only' || start.profile === 'document_staged' && !state) {
    draft = await generateDraft(draft, provider('outline'), start.materials, signal, save, check, undefined, {outlineOnly: true});
  }
  if (start.profile !== 'outline_only' && draft.status.stage !== 'error') {
    draft = await generateDraft(draft, provider(start.profile === 'fragment_direct' ? undefined : 'fill'),
      start.materials, signal, save, check, state?.only ?? undefined);
  }
  return {draft, snapshots, compiled, calls};
}

async function parity(t: TestContext, start: Start, fixture = (call: Call) => response(start, call)) {
  const native = await direct(start, fixture);
  const actual = await worker(t, start, fixture);
  const {done, messages} = actual;
  const comparable = {draft: done.draft, snapshots: traces(messages, 'snapshot').map(trace => trace.data),
    compiled: traces(messages, 'compiled').map(trace => trace.data)};
  assert.deepEqual(portable(comparable), portable({draft: native.draft, snapshots: native.snapshots, compiled: native.compiled}));
  assert.deepEqual(messages.filter((m): m is Call => m.type === 'call').map(m => m.arguments), native.calls);
  return actual;
}

for (const task of ['web_lumen_strict', 'web_lumen_free', 'web_lumen_plan', 'pres_lumen_doc', 'pres_lumen_fill']) {
  test('Constructor parity for ' + task, {timeout: 30000}, async t => {
    const start = job(task);
    const {done, messages} = await parity(t, start);
    assert.equal(done.status, 'completed', JSON.stringify(done.draft?.errors));
    if (start.profile === 'outline_only') {
      assert.equal(done.draft?.awaitingOutline, true);
      assert.equal(done.document, null);
    } else {
      assert.equal(done.document?.kind, start.request.kind);
      if (task === 'web_lumen_strict') {
        const action = done.document.pages.at(-1)?.widgets.find(w => w.type === 'button')?.action;
        assert.deepEqual(action, {type: 'link', href: 'https://example.org/lumen/register'});
      }
    }
    for (const message of messages.filter(item => item.type === 'call')) {
      assert.doesNotMatch(JSON.stringify(message), /criteria|crit_lumen|P_INVENTED|detectable_errors|verified_input|split/);
    }
    if (start.profile === 'document_staged') {
      const calls = history(messages).records.map(record => record.call);
      assert.deepEqual(calls.filter(call => call.op === 'status').map(call => call.route.provider_id),
        ['fixture-outline', 'fixture-fill']);
      assert.equal(done.draft?.model, 'fixture-fill');
      assert.ok(calls.filter(call => call.stage === 'fill').every(call => call.route.provider_id === 'fixture-fill'));
    }
  });
}

for (const kind of ['page', 'presentation'] as const) {
  test('direct fragment ' + kind, {timeout: 30000}, async t => {
    const start = job('pres_lumen_fill');
    start.profile = 'fragment_direct';
    start.request = {...start.request, kind};
    start.verified_state = null;
    start.routing.fill = start.routing.outline;
    const {done, messages} = await parity(t, start);
    assert.equal(done.status, 'completed', JSON.stringify(done.draft?.errors));
    assert.equal(messages.filter(item => item.type === 'call' && item.op === 'status').length, 1);
    assert.equal(done.document?.pages.length, 1);
  });
}

test('isolated fill preserves a verified prefix and fixes the requested index', {timeout: 30000}, async t => {
  const start = job('pres_lumen_doc');
  const saved = await direct(start);
  assert.ok(saved.draft.sections[0]);
  const prefix = saved.draft.sections[0];
  start.profile = 'fill_snapshot';
  start.verified_state = {type: 'fill_snapshot', title: saved.draft.title, outline: saved.draft.outline,
    prefix_sections: [prefix], only: 1, origin: 'fixture-prefix'};
  const {done, messages} = await parity(t, start);
  assert.equal(done.status, 'completed');
  assert.deepEqual(done.draft?.sections[0], prefix);
  const fill = messages.find((item): item is Call => item.type === 'call' && item.op === 'generate');
  assert.equal(fill?.section_index, 1);
  assert.match(fill?.arguments?.user ?? '', /знакомит новых сотрудников/);
});

test('a substituted full outline enters the standard fill path without outline calls', {timeout: 30000}, async t => {
  const start = job('pres_lumen_doc');
  const previous = await direct(start);
  start.verified_state = {type: 'full_outline', title: previous.draft.title, outline: previous.draft.outline,
    prefix_sections: [], only: null, origin: 'E06/fixture'};
  const {done, messages} = await parity(t, start);
  assert.equal(done.status, 'completed');
  const calls = messages.filter((item): item is Call => item.type === 'call');
  assert.deepEqual(calls.map(call => call.stage), ['connection', 'fill', 'fill']);
  assert.ok(calls.every(call => call.route.provider_id === 'fixture-fill'));
});

function invalid(start: Start, stage: Phase, index: number | null, recover: boolean) {
  return (call: Call): Result => {
    const result = response(start, call);
    if (call.stage !== stage || call.section_index !== index || recover && call.attempt > 1) return result;
    return {...result, outcome: 'ok', payload: {invalid: true}, raw_availability: 'available', raw_response: '{invalid'};
  };
}

test('outline recovery and terminal outline failure both follow native retries', {timeout: 30000}, async t => {
  const start = job('web_lumen_plan');
  for (const recover of [true, false]) {
    const {done, messages} = await parity(t, start, invalid(start, 'outline', null, recover));
    assert.equal(done.status, recover ? 'completed' : 'failed');
    assert.equal(done.retries, 1);
    const attempts = messages.filter((m): m is Call => m.type === 'call' && m.stage === 'outline');
    assert.deepEqual(attempts.map(c => c.attempt), [1, 2]);
    assert.match(attempts[1].arguments!.user, /Исправь ошибку структуры/);
    const measured = traces(messages, 'model_result').find(item => item.call_id === attempts[0].call_id)!
      .data as Record<string, unknown>;
    const invalidMeasurement = {status: 'measured', value: false, reason: null};
    assert.deepEqual(measured.raw_validation, invalidMeasurement);
    assert.deepEqual(measured.parsed_validation, invalidMeasurement);
    assert.equal(traces(messages, 'compiled').length, 0);
  }
});

test('second fill can fail twice while the earlier section stays saved', {timeout: 30000}, async t => {
  const start = job('pres_lumen_doc');
  const {done, messages} = await parity(t, start, invalid(start, 'fill', 1, false));
  assert.equal(done.status, 'failed');
  assert.ok(done.draft?.sections[0]);
  assert.equal(done.draft.sections[1], null);
  assert.equal(done.document?.pages.length, 1);
  const firstSaved = traces(messages, 'snapshot').map(trace => trace.data as DraftResult)
    .find(draft => draft.sections[0]);
  assert.deepEqual(done.draft.sections[0], firstSaved?.sections[0]);
});

test('preview obtains default and retry prompts without making calls', {timeout: 30000}, async t => {
  const start = job('web_lumen_plan');
  const recorded = await worker(t, start, invalid(start, 'outline', null, true));
  const log = history(recorded.messages);
  for (const attempt of [1, 2]) {
    const prefix = attempt === 1 ? undefined : {...log, records: log.records.slice(0, 2),
      effective_requests: log.effective_requests.slice(0, 2)};
    const preview = await worker(t, {...start, run_id: 'preview-' + attempt, mode: 'preview', history: prefix,
      preview_target: {stage: 'outline', section_index: null, attempt}}, () => assert.fail('Preview requested live model'));
    assert.equal(preview.done.status, 'preview', preview.done.reason ?? '');
    assert.deepEqual(preview.done.preview?.arguments, log.records[attempt].call.arguments);
  }
  const fill = job('pres_lumen_fill');
  const preview = await worker(t, {...fill, mode: 'preview'}, () => assert.fail('Preview requested live model'));
  assert.equal(preview.done.preview?.stage, 'fill');
  assert.equal(preview.done.preview?.section_index, 0);
});

test('offline replay reproduces recovery and first stops before a repair', {timeout: 30000}, async t => {
  const start = job('pres_lumen_doc');
  const live = await worker(t, start, invalid(start, 'fill', 1, true));
  assert.equal(live.done.status, 'completed');
  const log = history(live.messages);
  const replay = (policy: 'first' | 'automatic', source: History = log, changes: Partial<Start> = {}) =>
    worker(t, {...start, run_id: 'replay', mode: 'replay', policy, history: source, ...changes},
      () => assert.fail('Replay requested live model'));
  const automatic = await replay('automatic');
  assert.equal(automatic.done.status, 'completed');
  assert.deepEqual(portable(automatic.done.draft), portable(live.done.draft));
  const first = await replay('first');
  assert.equal(first.done.status, 'first_stopped');
  assert.deepEqual(portable(first.done.draft?.sections[0]), portable(live.done.draft?.sections[0]));
  assert.equal(first.done.draft?.sections[1], null);

  const incompatible = [
    await replay('automatic', {...log, environment_digest: 'f'.repeat(64)}),
    await replay('automatic', log, {request: {...start.request, audience: 'Другая аудитория'}}),
    await replay('automatic', {...log, effective_requests: log.effective_requests.map((messages, i) =>
      i === 1 && messages ? {...messages, system: 'different'} : messages)}),
  ];
  const edited = structuredClone(log);
  const {call, result} = edited.records[1];
  call.arguments!.format = {type: 'string'};
  edited.records[1].sha256 = hashJson({call, result});
  incompatible.push(await replay('automatic', edited));
  for (const {done, messages} of incompatible) {
    assert.equal(done.status, 'infra');
    assert.ok(messages.find(m => m.type === 'error' && m.code === 'replay_incompatible'));
  }
});

test('replay verifies an effective prompt that differs from the constructor prompt', {timeout: 30000}, async t => {
  const start = job('pres_lumen_fill');
  const edit = {target: 'generation', base: 'constructor', ...ref('fixture_override'),
    overrides: {fill: {default: {system: '{{base}}\nТестовый профиль.'}}}};
  start.prompt_profile_ref = {...ref(edit.id), sha256: hashJson(edit)};
  const received = await worker(t, start, call => {
    const result = response(start, call);
    if (!result.effective_prompt) return result;
    return {...result, effective_prompt: {...result.effective_prompt,
      system: result.effective_prompt.system + '\nТестовый профиль.'}};
  });
  const log = history(received.messages);
  log.effective_requests = log.records.map(({call}) => call.arguments
    ? {system: call.arguments.system + '\nТестовый профиль.', user: call.arguments.user} : null);
  const replay = await worker(t, {...start, mode: 'replay', policy: 'automatic', history: log},
    () => assert.fail('Replay requested live model'));
  assert.equal(replay.done.status, 'completed');
  assert.deepEqual(portable(replay.done.draft), portable(received.done.draft));
});

test('OOM, parsed-only validity and unknown host telemetry survive capture and replay', {timeout: 30000}, async t => {
  const start = job('pres_lumen_fill');
  const hardware = {...ref('fixture_host'), sha256: '1'.repeat(64)};
  start.routing.fill.hardware_ref = hardware;
  const live = await parity(t, start, call => {
    const result = response(start, call);
    if (call.op !== 'generate') return result;
    if (call.attempt === 2) return result;
    return {...result, outcome: 'error', payload: undefined, raw_availability: 'unavailable',
      error: {category: 'oom', message: 'fixture out of memory', retry_triggered: null,
        engine_code: 'FIXTURE_OOM', evidence_ref: null},
      telemetry: [{run_id: call.run_id, call_id: call.call_id, stage: 'fill', layer: 'host',
        hardware_ref: hardware, metric_id: 'VRAM_PEAK', value: null, status: 'missing', reason: 'collector_offline',
        unit: 'bytes', scope: 'host', device_id: null, relative_ms: 0, clock_id: 'fixture-host',
        method: 'fixture', raw_ref: null, correlation: null}]};
  });
  assert.equal(live.done.status, 'completed');
  const log = history(live.messages);
  const failure = log.records[1].result;
  assert.equal(failure.outcome, 'error');
  assert.equal(failure.error.engine_code, 'FIXTURE_OOM');
  assert.equal(failure.telemetry?.[0].value, null);
  const measurements = traces(live.messages, 'model_result').at(-1)!.data as Record<string, unknown>;
  assert.deepEqual(measurements.raw_validation, {status: 'missing', value: null, reason: 'parsed_only'});
  assert.deepEqual(measurements.parsed_validation, {status: 'measured', value: true, reason: null});
  assert.match(log.records[2].call.arguments!.user, /fixture out of memory/);
  const replay = await worker(t, {...start, mode: 'replay', history: log, policy: 'automatic'},
    () => assert.fail('Replay requested live model'));
  assert.equal(replay.done.status, 'completed');
  assert.deepEqual(portable(replay.done.draft), portable(live.done.draft));
});

test('cancellation preserves prior output and marks in-flight result unknown', {timeout: 30000}, async t => {
  const start = job('pres_lumen_doc');
  const {done, messages} = await worker(t, start, (call, send) => {
    if (call.stage !== 'fill' || call.section_index !== 1) return response(start, call);
    send({v: '1.0', type: 'cancel', run_id: start.run_id, reason: 'fixture cancel'});
  });
  assert.equal(done.status, 'cancelled');
  assert.equal(done.draft?.status.stage, 'cancelled');
  assert.equal(done.document?.pages.length, 1);
  const record = history(messages).records.at(-1)!;
  assert.equal(record.result.raw_availability, 'unknown');
  assert.equal(record.result.outcome, 'error');
  assert.equal(record.result.error.category, 'cancelled');
  const replay = await worker(t, {...start, mode: 'replay', policy: 'automatic', history: history(messages)},
    () => assert.fail('Replay requested live model'));
  assert.equal(replay.done.status, 'cancelled');
  assert.deepEqual(portable(replay.done.draft), portable(done.draft));
});

test('malformed input is reported and a call timeout uses one Constructor retry', {timeout: 30000}, async t => {
  const start = job('pres_lumen_fill');
  start.deadlines.call_ms = 200;
  const {done, messages} = await worker(t, start, call => {
    if (call.op === 'status' || call.attempt > 1) return response(start, call);
  }, send => send({v: '0', type: 'start', run_id: 'wrong-version'}));
  assert.equal(done.status, 'completed');
  assert.equal(done.retries, 1);
  assert.ok(messages.find(item => item.type === 'error' && item.code === 'invalid_message'));
  const record = history(messages).records[1];
  assert.equal(record.result.outcome, 'error');
  assert.equal(record.result.error.category, 'timeout');
  assert.equal(record.result.raw_availability, 'unknown');
});
