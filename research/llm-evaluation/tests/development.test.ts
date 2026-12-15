import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {Dataset} from '../bridge/dataset';
import {executeCommands, generateDraft, newDraft, type AIProvider} from '@alabuga/ai';
import {validateDocument} from '@alabuga/framework/schema';
import {describeConstructor} from '../bridge/core';
import {run} from '../bridge/run';
import {hashJson, modelValidator} from '../bridge/schema';
import type {Call, Result, Start} from '../bridge/protocol';

test('development release resolves and keeps evaluation data out of model input', () => {
  const dataset = new Dataset(fileURLToPath(new URL('../datasets/development/', import.meta.url)));
  assert.equal(dataset.verify(), 24);
  for (const set of ['websites', 'presentations'] as const) {
    assert.equal(dataset.release.datasets[set].length, 12);
    for (const ref of dataset.release.datasets[set]) {
      const input = dataset.input(set, ref);
      assert.deepEqual(Object.keys(input.request).sort(), ['audience', 'count', 'kind', 'prompt', 'scope', 'sources']);
      assert.doesNotMatch(JSON.stringify(input), /crit_|P_INVENTED|detectable_errors|requirements|evidence_refs/);
      const task = taskAt(set, ref.id);
      const criteria = readRecord<{
        requirements: {description: string}[]; facts: {description: string}[]; prohibitions: {description: string}[];
      }>('evaluation/criteria', task.criteria);
      for (const rule of [...criteria.requirements, ...criteria.facts, ...criteria.prohibitions]) {
        assert.ok(!JSON.stringify(input).includes(rule.description), `${ref.id}: evaluation rule leaked into input`);
      }
      for (const fact of criteria.facts) {
        const provenance = fact.description.match(/\((src_[a-z0-9_]+)@(\d+), строка (\d+)\)\.$/u);
        assert.ok(provenance, `${ref.id}: missing fact provenance`);
        const source = task.source_refs.find(source => source.id === provenance[1] && source.version === Number(provenance[2]));
        assert.ok(source, ref.id);
        const lines = readRecord<{text: string}>('generation/sources', source).text.split('\n');
        assert.ok(Number(provenance[3]) >= 1 && Number(provenance[3]) <= lines.length, ref.id);
      }
    }
  }
});

test('the original pilot release remains independently verifiable', () => {
  const original = new Dataset(fileURLToPath(new URL('../datasets/history/development_pilot_2026/', import.meta.url)));
  assert.equal(original.release.release_id, 'development_pilot_2026');
  assert.equal(original.verify(), 24);
});

// Hand-authored fixture responses exercise the native fill path; no model is called.
const responses: Record<string, unknown> = {
  web_storage_fill: {composition: 'table', content: {
    slot0: {heading: 'Сравнение хранения', text: ''},
    slot1: {columns: ['Вариант', 'Вместимость', 'Доступ'], rows: [
      ['А', '20 комплектов', 'В часы занятий'],
      ['Б', '40 комплектов', 'По запросу дежурному'],
      ['Приоритет', 'Ещё не определён', 'Ещё не определён'],
    ]},
  }},
  web_visitor_fill: {composition: 'steps', content: {
    slot0: {heading: 'Встреча посетителя', text: ''},
    slot1: {items: [
      {title: 'До прихода', text: 'Принимающий сотрудник сообщает имя посетителя дежурному.'},
      {title: 'У входа', text: 'Посетитель показывает документ, получает пропуск; сотрудник встречает и сопровождает его.'},
      {title: 'При выходе', text: 'Посетитель возвращает временный пропуск дежурному.'},
    ]},
  }},
  pres_welcome_image_fill: {composition: 'split', content: {
    slot0: {heading: 'Занятие наставников', sourceId: 'F2'},
    slot1: {asset: 'dialogue', alt: 'Схема диалога'},
  }},
  pres_welcome_quote_fill: {composition: 'quote', content: {
    slot0: {text: 'Обратная связь помогает увидеть следующий шаг', author: 'Анна Мирова'},
  }},
};

test('all saved fill states resume in native Constructor with deterministic fixture responses', async () => {
  const dataset = new Dataset(fileURLToPath(new URL('../datasets/development/', import.meta.url)));
  const seen = new Set<string>();
  for (const set of ['websites', 'presentations'] as const) for (const ref of dataset.release.datasets[set]) {
    const input = dataset.input(set, ref);
    if (input.profile !== 'fill_snapshot') continue;
    const state = input.verified_state;
    assert.ok(state);
    assert.ok(Object.hasOwn(responses, ref.id), `Missing fixture for ${ref.id}`);
    const initial = newDraft(input.request, 'research', 'research');
    initial.title = state.title;
    initial.outline = state.outline;
    initial.sections = Array.from({length: input.request.count}, (_, index) => state.prefix_sections[index] ?? null);
    let calls = 0;
    const provider: AIProvider = {
      contentOnly: true,
      status: async () => ({model: 'fixture', version: 'fixture', digest: 'fixture', context: 4096}),
      generate: async () => { calls++; return structuredClone(responses[ref.id]); },
    };
    const result = await generateDraft(initial, provider, input.materials, new AbortController().signal,
      async () => {}, async () => [], state.only ?? undefined);
    assert.equal(result.status.stage, 'ready', `${ref.id}: ${JSON.stringify(result.errors)} ${result.status.message}`);
    assert.equal(calls, 1, ref.id);
    assert.deepEqual(result.errors, {}, ref.id);
    assert.deepEqual(result.sections.slice(0, state.only!), state.prefix_sections, ref.id);
    assert.ok(result.sections[state.only!], ref.id);
    const document = validateDocument({schemaVersion: 3, kind: input.request.kind, title: state.title,
      pages: result.sections.filter(section => section !== null)});
    assert.equal(document.success, true, ref.id);
    seen.add(ref.id);
  }
  assert.deepEqual([...seen].sort(), Object.keys(responses).sort());
});

test('all saved fill states run through the research bridge without a real model', async () => {
  const dataset = new Dataset(fileURLToPath(new URL('../datasets/development/', import.meta.url)));
  const environment = describeConstructor();
  const route = {provider_id: 'fixture', configuration_ref: null, hardware_ref: null, transport_ref: null};
  const profile = {id: 'constructor_default', version: 1, target: 'generation', base: 'constructor', overrides: {}};
  for (const set of ['websites', 'presentations'] as const) for (const ref of dataset.release.datasets[set]) {
    const input = dataset.input(set, ref);
    if (input.profile !== 'fill_snapshot') continue;
    const start: Start = {v: '1.0', type: 'start', mode: 'execute', run_id: ref.id, ...input,
      routing: {outline: route, fill: route},
      prompt_profile_ref: {id: profile.id, version: profile.version, sha256: hashJson(profile)},
      deadlines: {call_ms: 5000, run_ms: 20000}};
    const calls: Call[] = [];
    const done = await run(start, environment, () => {}, async call => {
      calls.push(call);
      const result: Result = {v: '1.0', type: 'result', run_id: ref.id, call_id: call.call_id, outcome: 'ok',
        effective_prompt: call.arguments ? {system: call.arguments.system, user: call.arguments.user} : null,
        raw_availability: call.arguments ? 'parsed_only' : 'not_applicable',
        payload: call.op === 'status' ? {model: 'fixture', version: 'fixture', digest: 'fixture', context: 4096} :
          structuredClone(responses[ref.id])};
      return result;
    }, new AbortController().signal);
    assert.equal(done.status, 'completed', `${ref.id}: ${done.reason}`);
    assert.ok(done.draft);
    assert.deepEqual(done.draft.sections.slice(0, input.verified_state!.only!), input.verified_state!.prefix_sections);
    assert.deepEqual(calls.filter(call => call.op === 'generate').map(call => [call.stage, call.section_index]),
      [['fill', input.verified_state!.only]]);
  }
});

type Ref = {id: string; version: number};
type SetName = 'websites' | 'presentations';
type PilotTask = {
  id: string; kind: string; stage: string; scope: string; count: number; goal: string;
  structure: string; source_state: string; content_types: string[]; prompt: string; audience: string;
  source_refs: Ref[]; family: Ref; criteria: Ref;
  complexity: {level: string};
};
const root = new URL('../datasets/development/', import.meta.url);
const {release} = new Dataset(fileURLToPath(root));
function readRecord<T>(folder: string, ref: Ref): T {
  return JSON.parse(readFileSync(new URL(`${folder}/${ref.id}@${ref.version}.json`, root), 'utf8')) as T;
}
function taskAt(set: SetName, id: string): PilotTask {
  const ref = release.datasets[set].find(ref => ref.id === id);
  assert.ok(ref, id);
  return readRecord<PilotTask>('generation/' + set, ref);
}
const sourceRefs = new Map((['websites', 'presentations'] as const).flatMap(set =>
  release.datasets[set].flatMap(({id}) => taskAt(set, id).source_refs.map(ref => [ref.id, ref] as const))));
function sourceText(id: string): string {
  const ref = sourceRefs.get(id);
  assert.ok(ref, id);
  return readRecord<{text: string}>('generation/sources', ref).text;
}

test('pilot distribution, coverage, family count and call budget match the design', () => {
  const dataset = new Dataset(fileURLToPath(root));
  const tasks = (['websites', 'presentations'] as const).flatMap(set =>
    dataset.release.datasets[set].map(ref => taskAt(set, ref.id)));
  assert.equal(new Set(tasks.map(task => task.family.id)).size, 12);
  for (const kind of ['page', 'presentation']) {
    const subset = tasks.filter(task => task.kind === kind);
    assert.equal(subset.filter(task => task.stage === 'e2e' && task.scope === 'document').length, 6);
    assert.equal(subset.filter(task => task.stage === 'e2e' && task.scope === 'section').length, 2);
    assert.equal(subset.filter(task => task.stage === 'outline').length, 2);
    assert.equal(subset.filter(task => task.stage === 'fill').length, 2);
    assert.ok(new Set(subset.map(task => task.goal)).size >= 3);
    for (const level of ['low', 'medium', 'high']) assert.ok(subset.some(task => task.complexity.level === level));
    assert.ok(subset.some(task => task.scope === 'document' && task.count === (kind === 'page' ? 5 : 6)));
  }
  for (const state of ['complete', 'insufficient', 'conflicting', 'excessive']) {
    assert.ok(tasks.some(task => task.source_state === state));
  }
  for (const structure of ['strict', 'partial', 'free']) assert.ok(tasks.some(task => task.structure === structure));
  for (const type of ['text', 'cards', 'table', 'metric', 'button', 'image', 'quote']) {
    assert.ok(tasks.some(task => task.content_types.includes(type)));
  }
  const calls = tasks.reduce((total, task) => total + (task.stage === 'e2e' ? 2 * (1 + task.count) : 2), 0);
  assert.equal(calls, 152); // Maximum, including automatic retries, for one pass and one configuration.
});

test('controlled source and audience pairs preserve the intended invariants', () => {
  const pairs = [
    ['websites', 'web_move_complete', 'web_move_conflict'],
    ['presentations', 'pres_monitoring_complete', 'pres_monitoring_gap'],
    ['presentations', 'pres_quarter_clean', 'pres_quarter_noise'],
  ] as const;
  for (const [set, baseId, variantId] of pairs) {
    const base = taskAt(set, baseId), variant = taskAt(set, variantId);
    for (const field of ['kind', 'scope', 'count', 'stage', 'audience', 'goal', 'prompt', 'content_types'] as const) {
      assert.deepEqual(base[field], variant[field], `${baseId}: ${field}`);
    }
  }
  const moveBase = taskAt('websites', 'web_move_complete');
  const moveVariant = taskAt('websites', 'web_move_conflict');
  assert.deepEqual(moveVariant.source_refs.slice(0, 1), moveBase.source_refs);
  assert.equal(moveVariant.source_refs.length, 2);
  const quarterBase = taskAt('presentations', 'pres_quarter_clean');
  const quarterVariant = taskAt('presentations', 'pres_quarter_noise');
  assert.deepEqual(quarterVariant.source_refs.slice(0, 1), quarterBase.source_refs);
  assert.equal(quarterVariant.source_refs.length, 2);
  const full = sourceText('src_monitoring_complete').split('\n');
  const gap = sourceText('src_monitoring_gap').split('\n');
  assert.deepEqual(full.slice(0, -1), gap);
  assert.match(full.at(-1)!, /480 тыс\. рублей/);
  const staff = taskAt('websites', 'web_helpdesk_staff');
  const leads = taskAt('websites', 'web_helpdesk_leads');
  assert.deepEqual(staff.source_refs, leads.source_refs);
  for (const field of ['kind', 'scope', 'count', 'stage', 'goal', 'content_types'] as const) {
    assert.deepEqual(staff[field], leads[field], field);
  }
  assert.notEqual(staff.audience, leads.audience);
  assert.equal(staff.prompt.replace('сотрудникам компании', 'руководителям ИТ-команд'), leads.prompt);
  const strict = taskAt('websites', 'web_return_strict'), free = taskAt('websites', 'web_return_free');
  for (const field of ['kind', 'scope', 'count', 'stage', 'goal', 'audience', 'source_refs', 'content_types'] as const) {
    assert.deepEqual(strict[field], free[field], field);
  }
  assert.equal(strict.prompt.replace('Расположи секции в порядке: передача, проверка и исключение, закрытие заявки.',
    'Выбери порядок секций самостоятельно.'), free.prompt);
});

test('text sources from different families are not near duplicates by normalized word trigrams', () => {
  const dataset = new Dataset(fileURLToPath(root));
  const owner = new Map<string, string>();
  for (const set of ['websites', 'presentations'] as const) for (const ref of dataset.release.datasets[set]) {
    const task = taskAt(set, ref.id);
    for (const source of task.source_refs) {
      const known = owner.get(source.id);
      assert.ok(!known || known === task.family.id, `${source.id} crosses source families`);
      owner.set(source.id, task.family.id);
    }
  }
  const trigrams = (text: string) => {
    const words = text.normalize('NFC').toLocaleLowerCase('ru').match(/[\p{L}\p{N}]+/gu) ?? [];
    return new Set(words.slice(0, -2).map((word, index) => [word, words[index + 1], words[index + 2]].join(' ')));
  };
  const records = [...owner].map(([id, family]) => ({id, family, grams: trigrams(sourceText(id))}));
  for (let i = 0; i < records.length; i++) for (let j = i + 1; j < records.length; j++) {
    const a = records[i], b = records[j];
    if (a.family === b.family) continue;
    const intersection = [...a.grams].filter(gram => b.grams.has(gram)).length;
    const union = new Set([...a.grams, ...b.grams]).size;
    assert.ok(!union || intersection / union < 0.65, `${a.id} and ${b.id} are near duplicates`);
  }
});

test('required two-card, three-metric and CTA compositions compile with source-backed data', () => {
  const create = (composition: string) => ({tool: 'createSection', composition, theme: 'light', motion: 'none'});
  const program = executeCommands({commands: [create('comparison'),
    {tool: 'setText', slot: 0, heading: 'Программа', text: ''},
    {tool: 'setCards', slot: 1, items: [
      {title: 'Разбор случая', text: 'Короткий разбор случая.'},
      {title: 'Дискуссия', text: 'Общая дискуссия.'},
    ]},
  ]}, 'presentation', 'comparison', [], sourceText('src_forum'));
  assert.equal(program.section.widgets.find(widget => widget.type === 'cards')?.type, 'cards');
  const metrics = executeCommands({commands: [create('metrics'),
    {tool: 'setText', slot: 0, heading: 'Охват и длительность', text: ''},
    {tool: 'setMetric', slot: 1, value: '8', note: 'насосов'},
    {tool: 'setMetric', slot: 2, value: '12', note: 'недель'},
    {tool: 'setMetric', slot: 3, value: '1', note: 'раз в день'},
  ]}, 'presentation', 'metrics', [], sourceText('src_monitoring_complete'));
  assert.equal(metrics.section.widgets.filter(widget => widget.type === 'metric').length, 3);
  const cta = executeCommands({commands: [create('cta'),
    {tool: 'setText', slot: 0, heading: 'Форум «Практика»', text: '23 сентября, 14:00–16:00, учебная аудитория 4.'},
    {tool: 'setButton', slot: 1, label: 'Зарегистрироваться', href: 'https://example.org/praktika/register'},
  ]}, 'page', 'cta', [], sourceText('src_forum'));
  assert.equal(cta.section.widgets.find(widget => widget.type === 'button')?.type, 'button');
});

test('forum registration can use the exact URL offered by the live Constructor grammar', async () => {
  const dataset = new Dataset(fileURLToPath(root));
  const ref = dataset.release.datasets.websites.find(ref => ref.id === 'web_forum_cta');
  assert.ok(ref);
  const {request, materials} = dataset.input('websites', ref);
  const href = 'https://example.org/praktika/register';
  let calls = 0;
  const provider: AIProvider = {
    contentOnly: true,
    status: async () => ({model: 'fixture', version: 'fixture', digest: 'fixture', context: 4096}),
    generate: async (_system, _user, format) => {
      const properties = format.properties as Record<string, any>;
      const answer = ++calls === 1
        ? {title: 'Форум «Практика»', sections: [{composition: 'cta', title: 'Регистрация на форум', purpose: 'F2'}]}
        : {composition: 'cta', content: {
            slot0: properties.content.properties.slot0.properties.sourceId
              ? {heading: '23 сентября, 14:00–16:00, учебная аудитория 4', sourceId: 'F1'}
              : {heading: 'Обмен опытом поддержки', text: '23 сентября, 14:00–16:00, учебная аудитория 4.'},
            slot1: {label: 'Зарегистрироваться', href},
          }};
      if (calls === 2) {
        assert.deepEqual(properties.content.properties.slot1.properties.href.enum, ['', href]);
      }
      assert.ok(modelValidator(format)(answer));
      return answer;
    },
  };
  const draft = await generateDraft(newDraft(request, 'research', 'research'), provider, materials,
    new AbortController().signal, async () => {}, async () => []);
  assert.equal(draft.status.stage, 'ready', JSON.stringify(draft.errors));
  assert.equal(calls, 2);
  const button = draft.sections[0]?.widgets.find(widget => widget.type === 'button');
  assert.deepEqual(button?.action, {type: 'link', href});
});
