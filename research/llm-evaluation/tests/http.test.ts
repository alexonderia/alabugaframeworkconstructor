import {test} from 'node:test';
import assert from 'node:assert/strict';
import {constructorHttp} from '../bridge/constructor-http';
import {assertResult} from '../bridge/replay';
import {assertSchema} from '../bridge/schema';
import type {Call} from '../bridge/protocol';

const call: Call = {v: '1.0', type: 'call', run_id: 'http-fixture', call_id: 'call-1',
  op: 'generate', stage: 'outline', route_phase: 'outline', section_index: null, attempt: 1,
  started_at: '2026-12-12T00:00:00Z', offset_ms: 0, context: null,
  route: {provider_id: 'fixture', configuration_ref: null, hardware_ref: null, transport_ref: null},
  arguments: {system: 'base system', user: 'base user', format: {type: 'object'}}};
const effective = {system: 'effective system', user: 'effective user'};
const signal = new AbortController().signal;

test('Constructor HTTP captures the response envelope and preserves the model payload separately', async () => {
  const raw = '{"data":{"title":"fixture"},"telemetry":{"promptTokens":0,"outputTokens":12,"elapsedMs":99}}';
  const provider = constructorHttp('http://127.0.0.1:8811', 'fixture:model', async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:8811/api/ai/generate');
    assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(init?.body as string), {system: effective.system, prompt: effective.user,
      format: call.arguments?.format, model: 'fixture:model'});
    return new Response(raw);
  });
  const result = await provider(call, effective, signal);
  assertSchema('bridge', 'Result', result);
  assertResult(call, result);
  assert.equal(result.outcome, 'ok');
  assert.equal(result.raw_availability, 'parsed_only');
  assert.equal(result.http_response, raw);
  assert.equal(result.raw_response, undefined);
  assert.deepEqual(result.payload, {title: 'fixture'});
  assert.equal((result.usage as {input: number}).input, 0);
});

test('Constructor HTTP supports status and returns OOM without retrying', async () => {
  let count = 0;
  const provider = constructorHttp('http://192.168.1.15:8811', 'fixture:model', async url => {
    count++;
    if (String(url).includes('/status')) {
      assert.match(String(url), /model=fixture%3Amodel/);
      return Response.json({model: 'fixture:model', version: 'test', digest: 'test', context: 4096});
    }
    return Response.json({error: 'Недостаточно памяти'}, {status: 502});
  });
  const status: Call = {...call, op: 'status', stage: 'connection', arguments: null};
  assertResult(status, await provider(status, null, signal));
  const result = await provider(call, effective, signal);
  assertResult(call, result);
  assert.equal(result.outcome, 'error');
  assert.equal(result.error.category, 'oom');
  assert.equal(result.http_status, 502);
  assert.equal(count, 2);
});

test('Constructor HTTP accepts local origins and rejects credentials and external origins', () => {
  assert.doesNotThrow(() => constructorHttp('http://[::1]', 'model'));
  for (const endpoint of ['https://example.org', 'http://user:secret@localhost', 'http://localhost/subpath']) {
    assert.throws(() => constructorHttp(endpoint, 'model'), /origin/);
  }
});
