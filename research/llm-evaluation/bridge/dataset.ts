import {readFileSync, realpathSync} from 'node:fs';
import {isAbsolute, relative, resolve, sep} from 'node:path';
import {catalog, requestSchema, type Material} from '@alabuga/ai';
import {parseMaterials, verifyState} from './core';
import {assertSchema, sha256} from './schema';
import type {Profile, Ref, VerifiedState} from './protocol';

const key = ({id, version}: Ref) => id + '@' + version;
const same = (a: Ref, b: Ref) => key(a) === key(b);
type Split = 'development' | 'control';
type Set = 'websites' | 'presentations';
type Task = Ref & {kind: 'page' | 'presentation'; scope: 'section' | 'document'; count: number;
  audience: string; prompt: string; stage: 'e2e' | 'outline' | 'fill'; family: Ref; variant: string;
  scale: 'document' | 'section' | 'slide';
  source_refs: Ref[]; material_refs: Ref[]; verified_input: Ref | null; criteria: Ref; split: Split;
  complexity: {level: 'low' | 'medium' | 'high'; counts: Record<string, number>}};
type Source = Ref & {role: 'generation_text' | 'generation_material' | 'evaluation_text'; text?: string;
  payload_hash: string; material?: Material; asset_path?: string};
type Family = Ref & {split: Split; base_task: Ref; links: {task: Ref}[]};
type EvaluationSelector = {scope?: 'document' | 'outline' | 'section' | 'widget' | 'items' | 'rows' | 'cells';
  field?: string; widget_type?: string; composition_id?: string; composition_namespace?: 'ai' | 'render'};
type Criterion = {id: string; applicability?: {kind: Task['kind']; scale: Task['scale']; stage: Task['stage'];
  scope: 'document' | 'section' | 'component' | 'outline'; characteristic: string; freedom: string};
  quality_context?: {representation?: {compositions?: string[]}};
  check?: {method: string; expected?: {minimum?: number; maximum?: number}; range?: {minimum?: number; maximum?: number};
    namespace?: 'ai' | 'render'; values?: string[]; selector?: EvaluationSelector; elements?: EvaluationSelector[]}};
type Criteria = Ref & {evidence_refs: Ref[]; requirements: Criterion[]; facts: Criterion[]; prohibitions: Criterion[]};
type Release = {schema_version: '1.0'; release_id: string; datasets: Record<Set, Ref[]>; files: Record<string, string>};

const selectorFields: Record<Exclude<NonNullable<EvaluationSelector['scope']>, 'rows' | 'cells'>, readonly string[]> = {
  document: ['schemaVersion', 'kind', 'title', 'pages', 'modals'],
  outline: ['composition', 'title', 'purpose'],
  section: ['id', 'title', 'role', 'composition', 'grid', 'widgets', 'appearance', 'transition', 'chrome', 'layoutVariant'],
  widget: ['id', 'type', 'title', 'slot', 'position', 'responsive', 'style', 'typography', 'align', 'motion',
    'mobileOrder', 'tabletOrder', 'surface', 'label', 'action', 'variant', 'text', 'author', 'items',
    'content', 'textStyle', 'src', 'alt', 'fit', 'focalPoint', 'mobileFocalPoint', 'focal', 'caption',
    'value', 'note', 'date', 'wrap', 'columns', 'rows', 'pageSize'],
  items: ['title', 'text', 'src', 'alt', 'caption'],
};

const widgetSpecificFields: Record<string, readonly string[]> = {
  button: ['label', 'action', 'variant'],
  quote: ['text', 'author'],
  cards: ['items'],
  gallery: ['items'],
  text: ['content', 'textStyle'],
  image: ['src', 'alt', 'fit', 'focalPoint', 'mobileFocalPoint', 'focal', 'caption'],
  metric: ['value', 'note'],
  calendar: ['date'],
  table: ['wrap', 'variant', 'columns', 'rows', 'pageSize'],
};
const widgetBaseFields = ['id', 'type', 'title', 'slot', 'position', 'responsive', 'style', 'typography',
  'align', 'motion', 'mobileOrder', 'tabletOrder', 'surface'];
const nestedWidgetFields: Record<string, readonly string[]> = {
  position: ['col', 'row', 'width', 'height', 'free'],
  action: ['type', 'href', 'target'],
  motion: ['effect', 'speed', 'intensity', 'step'],
  style: ['size', 'color', 'padding', 'locked'],
  typography: ['heading', 'body', 'cardTitle', 'caption', 'table', 'metric'],
  textStyle: ['family', 'size', 'color', 'face', 'lineHeight', 'letterSpacing', 'align'],
  focalPoint: ['x', 'y'],
  mobileFocalPoint: ['x', 'y'],
};
const scalarWidgetFields = ['id', 'type', 'title', 'slot', 'align', 'mobileOrder', 'tabletOrder', 'surface',
  'label', 'variant', 'text', 'author', 'src', 'alt', 'fit', 'focal', 'caption', 'value', 'note',
  'date', 'wrap', 'pageSize'];
const nestedSectionFields: Record<string, readonly string[]> = {
  grid: ['columns', 'rowHeight', 'gap', 'frame', 'responsive'],
  appearance: ['backgroundId', 'backgroundPlacement', 'fitted', 'theme', 'spacing', 'width', 'layout',
    'decoration', 'background', 'focalPoint', 'mobileFocalPoint', 'focal', 'shade'],
  chrome: ['header', 'number'],
};

export function validateCriterionApplicability(task: Pick<Task, 'kind' | 'scale' | 'stage' | 'count'>,
  criterion: Criterion) {
  const check = criterion.check;
  const supported = new Set(catalog(task.kind).map(composition => composition.id));
  const aiCompositions = [
    ...(criterion.quality_context?.representation?.compositions ?? []),
    ...(check?.method === 'composition_type' && check.namespace === 'ai' ? check.values ?? [] : []),
    ...[check?.selector, ...(check?.elements ?? [])].flatMap(selector =>
      selector?.composition_namespace === 'ai' && selector.composition_id ? [selector.composition_id] : []),
  ];
  if (aiCompositions.some(id => !supported.has(id))) {
    throw new Error('Unknown AI composition for document kind: ' + criterion.id);
  }
  if (check) {
    for (const range of [check.expected, check.range]) {
      if (range && range.minimum !== undefined && range.maximum !== undefined && range.minimum > range.maximum) {
        throw new Error('Invalid criterion range: ' + criterion.id);
      }
    }
    for (const selector of [check.selector, ...(check.elements ?? [])]) {
      if (selector?.field?.split('/').some(part => ['__proto__', 'prototype', 'constructor'].includes(part))) {
        throw new Error('Forbidden criterion field: ' + criterion.id);
      }
      if (selector?.field && selector.scope) {
        const parts = selector.field.slice(1).split('/').map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'));
        const [first, second] = parts;
        if (selector.scope === 'cells' || (selector.scope !== 'rows' && !selectorFields[selector.scope].includes(first))) {
          throw new Error('Unknown criterion field for selected scope: ' + criterion.id);
        }
        if (second !== undefined && ['outline', 'items', 'rows'].includes(selector.scope)) {
          throw new Error('Selected field is a scalar: ' + criterion.id);
        }
        if (selector.scope === 'document' && second !== undefined) {
          throw new Error('Select the appropriate document level: ' + criterion.id);
        }
        if (selector.scope === 'section' && second !== undefined) {
          if (!nestedSectionFields[first] || !nestedSectionFields[first].includes(second)) {
            throw new Error('Unknown nested section field: ' + criterion.id);
          }
          if (parts.length > 2) {
            const third = parts[2];
            const deeper = first === 'grid' && second === 'frame' ? ['width', 'height', 'left', 'right', 'top', 'bottom'] :
              first === 'grid' && second === 'responsive' ? ['tabletColumns', 'mobileColumns'] :
              first === 'appearance' && ['focalPoint', 'mobileFocalPoint'].includes(second) ? ['x', 'y'] :
              first === 'chrome' && second === 'header' ? ['visible', 'text'] :
              first === 'chrome' && second === 'number' ? ['visible', 'value', 'format', 'position', 'background', 'color'] : [];
            if (!deeper.includes(third) || parts.length > 3) {
              throw new Error('Unknown nested section field: ' + criterion.id);
            }
          }
        }
        if (selector.scope === 'widget' && selector.widget_type &&
            !widgetBaseFields.includes(first) && !widgetSpecificFields[selector.widget_type]?.includes(first)) {
          throw new Error('Criterion field is incompatible with widget type: ' + criterion.id);
        }
        if (selector.scope === 'widget' && second !== undefined && scalarWidgetFields.includes(first)) {
          throw new Error('Widget field is a scalar: ' + criterion.id);
        }
        if (selector.scope === 'widget' && second !== undefined && nestedWidgetFields[first] &&
            (!nestedWidgetFields[first].includes(second) || parts.length > 2)) {
          throw new Error('Unknown nested widget field: ' + criterion.id);
        }
        if (selector.scope === 'widget' && first === 'responsive' && second !== undefined &&
            (!['tablet', 'mobile'].includes(second) || (parts.length > 2 &&
              (!['width', 'minHeight'].includes(parts[2]) || parts.length > 3)))) {
          throw new Error('Unknown responsive widget field: ' + criterion.id);
        }
        if (selector.scope === 'widget' && ['content', 'items', 'columns', 'rows'].includes(first) &&
            second !== undefined && !/^(0|[1-9]\d*)$/.test(second)) {
          throw new Error('Expected array index in widget field: ' + criterion.id);
        }
        if (selector.scope === 'widget' && parts.length > 2) {
          const third = parts[2];
          const nested = first === 'content' ? ['type', 'text', 'dropCap', 'items', 'ordered', 'decorative', 'tone', 'href'] :
            first === 'columns' ? ['key', 'label'] :
            first === 'items' && selector.widget_type === 'cards' ? ['title', 'text'] :
            first === 'items' && selector.widget_type === 'gallery' ? ['src', 'alt', 'caption'] :
            first === 'items' ? ['title', 'text', 'src', 'alt', 'caption'] : null;
          if (nested && (!nested.includes(third) || (parts.length > 3 &&
              !(first === 'content' && third === 'items' && parts.length === 4 && /^(0|[1-9]\d*)$/.test(parts[3]))))) {
            throw new Error('Unknown nested array field: ' + criterion.id);
          }
          if (first === 'rows' && parts.length > 3) {
            throw new Error('Table cell is a scalar: ' + criterion.id);
          }
        }
      }
    }
  }
  const applicability = criterion.applicability;
  if (!applicability) return;
  const allowedStages = task.stage === 'e2e' ? ['outline', 'fill', 'e2e'] : [task.stage];
  if (applicability.kind !== task.kind || applicability.scale !== task.scale ||
      !allowedStages.includes(applicability.stage)) throw new Error('Criterion applicability does not match task: ' + criterion.id);
  if (applicability.characteristic === 'composition_diversity' && task.count < 2) {
    throw new Error('Composition diversity requires multiple sections: ' + criterion.id);
  }
  if (applicability.characteristic === 'visual_coherence' && task.count < 2) {
    throw new Error('Visual coherence requires multiple sections: ' + criterion.id);
  }
  if (applicability.stage === 'fill' && applicability.characteristic === 'composition_choice') {
    throw new Error('Fill uses a fixed composition: ' + criterion.id);
  }
}

export class Dataset {
  readonly release: Release;
  readonly digest: string;
  private readonly root: string;

  constructor(root: string) {
    this.root = realpathSync(root);
    const bytes = readFileSync(resolve(this.root, 'release.json'));
    this.digest = sha256(bytes);
    const release: unknown = JSON.parse(bytes.toString('utf8'));
    assertSchema<Release>('dataset', 'DatasetRelease', release);
    this.release = release;
  }

  private read(path: string): Buffer {
    const expected = Object.hasOwn(this.release.files, path) ? this.release.files[path] : null;
    if (!expected) throw new Error('Unlisted release path: ' + path);
    const file = realpathSync(resolve(this.root, path));
    const rel = relative(this.root, file);
    if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
      throw new Error('Path escapes release root: ' + path);
    }
    const area = path.split('/')[0];
    if (['generation', 'evaluation'].includes(area) && !rel.startsWith(area + sep)) {
      throw new Error('Path crosses the dataset access boundary: ' + path);
    }
    const bytes = readFileSync(file);
    if (sha256(bytes) !== expected) throw new Error('Release digest mismatch: ' + path);
    return bytes;
  }

  private entity<T extends Ref>(folder: string, kind: string, ref: Ref): T {
    assertSchema<Ref>('dataset', 'ref', ref);
    const path = folder + '/' + key(ref) + '.json';
    const data: unknown = JSON.parse(this.read(path).toString('utf8'));
    assertSchema<T>('dataset', kind, data);
    if (!same(data, ref)) throw new Error('Entity identity does not match its path: ' + path);
    return data;
  }

  private source(ref: Ref, role: Source['role']) {
    const access = role === 'evaluation_text' ? 'evaluation' : 'generation';
    const source = this.entity<Source>(access + '/sources', 'Source', ref);
    if (source.role !== role) throw new Error('Source role does not match reference: ' + key(ref));
    let payload: string | Buffer = source.text ?? '';
    if (role === 'generation_material') {
      if (source.material?.src !== source.asset_path) throw new Error('Material src must match its bundle asset_path');
      payload = this.read('generation/' + source.asset_path);
    }
    if (sha256(payload) !== source.payload_hash) throw new Error('Source payload digest mismatch: ' + key(ref));
    return source;
  }

  private task(set: Set, ref: Ref): Task {
    if (!this.release.datasets[set].some(allowed => same(allowed, ref))) throw new Error('Task is outside the release');
    const task = this.entity<Task>('generation/' + set, 'Task', ref);
    if ((set === 'websites') !== (task.kind === 'page')) throw new Error('Wrong task set: ' + key(ref));
    return task;
  }

  private verified(task: Task, request: ReturnType<typeof requestSchema.parse>): VerifiedState | null {
    if (!task.verified_input) return null;
    const data = this.entity<Ref & Omit<VerifiedState, 'origin'> & {
      stage_kind: Task['kind']; request_ref: Ref; review: string;
    }>('generation/verified_inputs', 'VerifiedInput', task.verified_input);
    if (!same(data.request_ref, task) || data.stage_kind !== task.kind ||
        (task.stage === 'fill') !== (data.type === 'fill_snapshot')) throw new Error('Wrong verified input: ' + key(data));
    const {type, title, outline, only, prefix_sections} = data;
    const state = {type, title, outline, only, prefix_sections, origin: key(data)};
    verifyState(state, request);
    return state;
  }

  // Callers select the substituted E06 arm explicitly. The normal arm never reads its plan.
  input(set: Set, ref: Ref, useVerifiedOutline = false) {
    const task = this.task(set, ref);
    const text = task.source_refs.map(source => this.source(source, 'generation_text').text).join('\n\n');
    const {kind, scope, count, prompt, audience} = task;
    const request = requestSchema.parse({kind, scope, count, prompt, audience, sources: text});
    const materials = parseMaterials(task.material_refs.map(source => this.source(source, 'generation_material').material));
    const verified_state = task.stage === 'fill' || useVerifiedOutline ? this.verified(task, request) : null;
    if (useVerifiedOutline && (task.stage !== 'e2e' || verified_state?.type !== 'full_outline')) {
      throw new Error('Expected a verified E06 document plan');
    }
    const profile: Profile = task.stage === 'outline' ? 'outline_only' : task.stage === 'fill' ? 'fill_snapshot' :
      scope === 'document' ? 'document_staged' : 'fragment_direct';
    return {profile, request, materials, verified_state};
  }

  // Public research metadata only. Criteria references and other evaluation fields stay private.
  list() {
    return (['websites', 'presentations'] as const).flatMap(set =>
      this.release.datasets[set].map(ref => {
        const task = this.task(set, ref) as Task & {goal: string; topic: string; scale: string;
          structure: string; source_state: string; content_types: string[]};
        this.input(set, ref);
        const {kind, scope, stage, count, family, complexity, goal, topic, scale, structure, source_state, content_types} = task;
        return {set, ref, kind, scope, stage, count, family, complexity: complexity.level,
          goal, topic, scale, structure, source_state, content_types};
      }));
  }

  // References are needed for provenance; no evaluation document is opened here.
  provenance(set: Set, ref: Ref) {
    const task = this.task(set, ref);
    return {task_ref: ref, family_ref: task.family, source_refs: task.source_refs,
      material_refs: task.material_refs, criteria_ref: task.criteria, verified_input_ref: task.verified_input};
  }

  // The dataset reviewer owns both packages. Generation only uses input().
  verify() {
    for (const path of Object.keys(this.release.files)) this.read(path);
    const tasks = new Map<string, Task>();
    const families = new Map<string, Family>();
    const sourceSplits = new Map<string, Split>();
    const criteriaRefs = new Set<string>();
    for (const set of ['websites', 'presentations'] as const) {
      for (const ref of this.release.datasets[set]) {
        const task = this.task(set, ref);
        if (tasks.has(key(task))) throw new Error('Duplicate task: ' + key(task));
        tasks.set(key(task), task);
        const family = this.entity<Family>('generation/families', 'Family', task.family);
        if (family.split !== task.split) throw new Error('Family crosses splits: ' + key(family));
        families.set(key(family), family);
        const {request} = this.input(set, ref, task.stage === 'e2e' && task.verified_input !== null);
        const counts = task.complexity.counts;
        const score = [counts.source_chars > 2500, counts.parts >= 4, counts.requirements >= 5,
          counts.facts >= 6, counts.free_choices >= 3, counts.dependencies >= 2, counts.transformations >= 1,
          counts.slot_constraints >= 2].filter(Boolean).length;
        const level = score < 2 ? 'low' : score < 4 ? 'medium' : 'high';
        if (counts.source_chars !== request.sources.length || counts.parts !== task.count ||
            task.complexity.level !== level) throw new Error('Invalid task complexity: ' + key(task));
        for (const source of [...task.source_refs.map(ref => this.source(ref, 'generation_text')),
          ...task.material_refs.map(ref => this.source(ref, 'generation_material'))]) {
          for (const id of [source.id, source.payload_hash]) {
            if (sourceSplits.has(id) && sourceSplits.get(id) !== task.split) throw new Error('Source crosses splits: ' + id);
            sourceSplits.set(id, task.split);
          }
        }
        const criteria = this.entity<Criteria>('evaluation/criteria', 'Criteria', task.criteria);
        if (criteriaRefs.has(key(criteria))) throw new Error('Criteria reused across tasks: ' + key(criteria));
        criteriaRefs.add(key(criteria));
        for (const ref of criteria.evidence_refs) this.source(ref, 'evaluation_text');
        const rules = [...criteria.requirements, ...criteria.facts, ...criteria.prohibitions];
        if (new Set(rules.map(rule => rule.id)).size !== rules.length) throw new Error('Duplicate criterion id');
        for (const rule of rules) validateCriterionApplicability(task, rule);
      }
    }
    for (const family of families.values()) {
      const {id: familyId, version} = family;
      const expected = this.entity<Ref & {links: {task: Ref}[]}>('evaluation/families', 'FamilyEvaluation', {id: familyId, version});
      const members = [family.base_task, ...family.links.map(link => link.task)].map(key);
      const linked = new Set(family.links.map(link => key(link.task)));
      const expectedKeys = new Set(expected.links.map(link => key(link.task)));
      if (linked.size + 1 !== members.length || new Set(members).size !== members.length ||
          expectedKeys.size !== expected.links.length || linked.size !== expectedKeys.size ||
          [...linked].some(id => !expectedKeys.has(id))) throw new Error('Invalid family links: ' + key(family));
      for (const [id, task] of tasks) {
        if (same(task.family, family) !== members.includes(id)) throw new Error('Invalid family membership: ' + id);
        if (members.includes(id) && (task.variant === 'base') !== (id === key(family.base_task))) {
          throw new Error('Invalid base task: ' + id);
        }
      }
      if (members.some(id => !tasks.has(id))) throw new Error('Dangling family task: ' + key(family));
    }
    return tasks.size;
  }
}
