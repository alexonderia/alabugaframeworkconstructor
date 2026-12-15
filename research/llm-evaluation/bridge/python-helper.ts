// Small adapter for Python: reuse the bridge's dataset, schema and provider contracts.
import {Dataset} from './dataset';
import {constructorHttp, constructorHttpRequest} from './constructor-http';
import {assertSchema, hashJson} from './schema';
import {fixtureResponse, modelStatus} from '../tests/fixtures/provider';
import {createInterface} from 'node:readline';
import {validateDocument} from '@alabuga/framework/schema';

const input = createInterface({input: process.stdin, crlfDelay: Infinity});
for await (const line of input) {
  try {
    const command = JSON.parse(line);
    let value: unknown;
    if (command.op === 'verify') value = new Dataset(command.root).verify();
    else if (command.op === 'list') value = new Dataset(command.root).list();
    else if (command.op === 'input') value = new Dataset(command.root).input(command.set, command.ref, command.verified ?? false);
    else if (command.op === 'inputs') {
      const dataset = new Dataset(command.root);
      value = command.inputs.map((item: {set: 'websites' | 'presentations'; ref: {id: string; version: number}; verified?: boolean}) =>
        dataset.input(item.set, item.ref, item.verified ?? false));
    }
    else if (command.op === 'provenance') value = new Dataset(command.root).provenance(command.set, command.ref);
    else if (command.op === 'hash') value = hashJson(command.value);
    else if (command.op === 'hash_batch') value = command.values.map((entry: unknown) => hashJson(entry));
    else if (command.op === 'validate_prompt') { assertSchema('configurations', 'PromptProfile', command.value); value = true; }
    else if (command.op === 'validate_batch') {
      for (const item of command.items) assertSchema(item.file, item.entity, item.value);
      value = true;
    }
    else if (command.op === 'validate_documents') {
      for (const document of command.values) {
        const result = validateDocument(document);
        if (!result.success) throw new Error('Invalid Framework document: ' + result.issues.map(issue => issue.message).join('; '));
      }
      value = true;
    }
    else if (command.op === 'fixture') {
      const {call, start, effective} = command;
      value = {v: '1.0', type: 'result', run_id: call.run_id, call_id: call.call_id, outcome: 'ok',
        effective_prompt: effective, raw_availability: call.arguments ? 'parsed_only' : 'not_applicable',
        payload: call.arguments ? fixtureResponse({args: call.arguments, index: call.section_index,
          count: start.request.count, kind: start.request.kind}) : modelStatus(call.route.provider_id)};
    } else if (command.op === 'http_intent') {
      constructorHttp(command.endpoint, command.model); // Validate the local origin without making a request.
      value = constructorHttpRequest(command.call, command.effective, command.model);
    } else if (command.op === 'http') {
      value = await constructorHttp(command.endpoint, command.model)(command.call, command.effective, AbortSignal.timeout(command.timeout_ms));
    } else throw new Error('Unknown helper operation');
    process.stdout.write(JSON.stringify({ok: true, value}) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({ok: false, error: error instanceof Error ? error.message : String(error)}) + '\n');
  }
}
