import {isIP} from 'node:net';
import type {Call, Messages, ProviderError, Result} from './protocol';
import {assertSchema} from './schema';

function localOrigin(endpoint: string) {
  const url = new URL(endpoint);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const ipv4 = host.split('.').map(Number);
  const privateIPv4 = isIP(host) === 4 && (ipv4[0] === 127 || ipv4[0] === 10 ||
    ipv4[0] === 192 && ipv4[1] === 168 || ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31);
  const privateIPv6 = isIP(host) === 6 && (host === '::1' || /^f[cd]/i.test(host));
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash || !(host === 'localhost' || privateIPv4 || privateIPv6)) {
    throw new Error('Constructor HTTP requires a loopback or private network origin');
  }
  return url.origin;
}

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

function usage(telemetry: unknown) {
  const fields = asObject(telemetry);
  const count = (key: string) => typeof fields[key] === 'number' &&
    Number.isSafeInteger(fields[key]) && fields[key] >= 0 ? fields[key] : null;
  const input = count('promptTokens');
  const output = count('outputTokens');
  const absent = {status: 'unsupported', reason: 'constructor_http_does_not_expose'};
  const missing = {status: 'missing', reason: 'provider_omitted_usage'};
  return {input, output, cache_read: null, cache_write: null, reasoning: null, raw_ref: null, semantics_ref: null,
    field_status: {'/cache_read': absent, '/cache_write': absent, '/reasoning': absent,
      ...(input === null ? {'/input': missing} : {}), ...(output === null ? {'/output': missing} : {})}};
}

function category(status: number, message: string): ProviderError['category'] {
  if (/out of memory|недостаточно памяти|allocation failed/i.test(message)) return 'oom';
  if (status === 409) return 'busy';
  if (status === 413) return 'context';
  if (/ответ модели не завершён/i.test(message)) return 'truncation';
  return 'transport';
}

// This is shared by the actual request and the durable pre-send intent.
export function constructorHttpRequest(call: Call, effective: Messages | null, model: string) {
  const args = call.arguments;
  if (Boolean(effective) !== Boolean(args) || (call.op === 'generate') !== Boolean(args)) {
    throw new Error('Effective messages are required for generate only');
  }
  const path = args ? '/api/ai/generate' : '/api/ai/status?' + new URLSearchParams({model});
  const method = args ? 'POST' : 'GET';
  const body = args && effective ? {system: effective.system, prompt: effective.user, format: args.format, model} : null;
  return {method, path, body};
}

// Reference adapter for clients of the JSONL worker. The worker itself has no HTTP dependency.
export function constructorHttp(endpoint: string, model: string, request: typeof fetch = fetch) {
  const origin = localOrigin(endpoint);
  return async (call: Call, effective: Messages | null, signal: AbortSignal): Promise<Result> => {
    const args = call.arguments;
    const {method, path, body} = constructorHttpRequest(call, effective, model);
    const base = {v: call.v, type: 'result' as const, run_id: call.run_id, call_id: call.call_id,
      effective_prompt: effective, wire_request: {method, path, body}};
    const failure = (kind: ProviderError['category'], message: string, status: number | null, text?: string): Result => ({
      ...base, outcome: 'error', raw_availability: args ? 'unavailable' : 'not_applicable',
      http_status: status, ...(text === undefined ? {} : {http_response: text}),
      error: {category: kind, message, engine_code: null, retry_triggered: null, evidence_ref: null},
    });

    let response: Response;
    let text: string;
    try {
      response = await request(origin + path, {
        method, ...(body ? {headers: {'content-type': 'application/json'}, body: JSON.stringify(body)} : {}),
        signal, redirect: 'error',
      });
      text = await response.text();
    } catch (error) {
      signal.throwIfAborted();
      return failure('transport', error instanceof Error ? error.message : String(error), null);
    }
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      return failure(response.ok ? 'json' : category(response.status, text),
        response.ok ? 'Constructor HTTP returned invalid JSON' : text || 'Constructor HTTP request failed',
        response.status, text);
    }
    const envelope = asObject(payload);
    if (!response.ok) {
      const detail = typeof envelope.error === 'string' && envelope.error ? envelope.error : 'Constructor HTTP request failed';
      return failure(category(response.status, detail), detail, response.status, text);
    }
    if (args && !Object.hasOwn(envelope, 'data')) return failure('schema', 'Missing data in HTTP envelope', response.status, text);
    if (!args) {
      try { assertSchema('bridge', 'StatusPayload', payload); } catch (error) {
        return failure('schema', error instanceof Error ? error.message : String(error), response.status, text);
      }
    }
    return {...base, outcome: 'ok', payload: args ? envelope.data : payload,
      raw_availability: args ? 'parsed_only' : 'not_applicable',
      http_status: response.status, http_response: text, ...(args ? {usage: usage(envelope.telemetry)} : {})};
  };
}
