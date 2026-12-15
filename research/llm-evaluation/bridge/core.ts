import {execFileSync} from 'node:child_process';
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {catalog, slots, draftDocument, requestSchema, newDraft, type Material} from '@alabuga/ai';
import {validateDocument} from '@alabuga/framework/schema';
import {assertSchema, hashJson, schemaFiles, sha256} from './schema';
import {VERSION, type Start, type VerifiedState} from './protocol';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const digest = (path: string) => sha256(read(path));
const files = (dir: string) => readdirSync(new URL(dir, root), {recursive: true, withFileTypes: true})
  .filter(entry => entry.isFile())
  .map(entry => entry.parentPath.replaceAll('\\', '/').slice(fileURLToPath(root).length) + '/' + entry.name);
const fileDigest = (paths: string[]) => hashJson(Object.fromEntries(paths.map(path => [path, digest(path)])));
const research = 'research/llm-evaluation/';

export function describeConstructor() {
  const kinds = ['page', 'presentation'] as const;
  const compositions = Object.fromEntries(kinds.map(kind => [
    kind, catalog(kind).map(entry => ({...entry, slots: slots(entry.id, kind)})),
  ]));
  const product = JSON.parse(read('package.json').toString('utf8'));
  const archive = product.dependencies['@alabuga/framework'].replace(/^file:/, '');
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd: fileURLToPath(root), encoding: 'utf8', windowsHide: true,
  }).trim();
  const identity = {
    constructor_commit: git('rev-parse', 'HEAD'),
    framework_version: product.alabugaFramework.version as string,
    framework_digest: digest(archive),
    npm_lock_digest: digest('package-lock.json'),
    bridge_lock_digest: digest(research + 'package-lock.json'),
    bridge_digest: fileDigest([...files(research + 'bridge'), ...schemaFiles.map(name => research + 'schemas/' + name + '.schema.json')]),
    prompt_digest: fileDigest(files('packages/ai/src')),
    contracts_digest: fileDigest([...files('packages/ai/src'), ...files('packages/document-core/src')]),
    catalog_sha256: hashJson(compositions),
    replay_version: VERSION,
  };
  const npm = process.env.npm_config_user_agent?.match(/\bnpm\/([^ ]+)/)?.[1] ?? null;
  return {
    ...identity,
    dirty: Boolean(git('status', '--porcelain')),
    node_version: process.version,
    npm_version: npm,
    python_version: null,
    platform: process.platform + '/' + process.arch,
    capabilities: ['text', 'contentOnly', 'preview', 'offline_replay', 'local_proxy'],
    environment_digest: hashJson({...identity, node_version: process.version}),
    catalog: compositions,
  };
}

export function parseMaterials(value: unknown[]): Material[] {
  const fields = ['id', 'name', 'description', 'src', 'category'] as const;
  const seen = new Set<string>();
  return value.map(item => {
    const material = exactObject(item, fields);
    for (const key of fields) {
      if (typeof material[key] !== 'string') throw new Error('Invalid Material.' + key);
    }
    if (!material.id || !material.src || seen.has(material.id as string)) {
      throw new Error('Missing material id/src or duplicate Material.id');
    }
    seen.add(material.id as string);
    return material as Material;
  });
}

function exactObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) {
    throw new Error('Expected fields: ' + keys.join(', '));
  }
  return value as Record<string, unknown>;
}

export function verifyState(state: VerifiedState, request: Start['request']) {
  assertSchema<VerifiedState>('bridge', 'VerifiedState', state);
  if (state.title.length > 100 || state.outline.length !== request.count) throw new Error('Verified outline count/title');
  const compositions = new Set(catalog(request.kind).map(entry => entry.id));
  for (const item of state.outline) {
    const fields = exactObject(item, ['composition', 'title', 'purpose']);
    if ([fields.composition, fields.title, fields.purpose].some(value => typeof value !== 'string') ||
        !compositions.has(item.composition) || !item.title.length || item.title.length > 40 ||
        !item.purpose.length || item.purpose.length > 6000) throw new Error('Invalid verified outline item');
  }
  if (state.type === 'full_outline') {
    if (request.scope !== 'document' || state.only !== null || state.prefix_sections.length) {
      throw new Error('Full outline requires a document and no prefix/index');
    }
  } else if (state.only === null || state.only >= request.count || state.prefix_sections.length !== state.only) {
    throw new Error('Fill snapshot requires exactly the preceding sections');
  }
  if (state.prefix_sections.length) {
    const validation = validateDocument({
      schemaVersion: 3, kind: request.kind, title: state.title, pages: state.prefix_sections,
    });
    if (!validation.success) throw new Error('Invalid verified prefix: ' + validation.issues.map(i => i.message).join(', '));
  }
}

export function prepare(start: Start) {
  const request = requestSchema.parse(start.request);
  const materials = parseMaterials(start.materials);
  const state = start.verified_state;
  if (state) verifyState(state, request);
  const applicable = {
    document_staged: request.scope === 'document' && (!state || state.type === 'full_outline'),
    fragment_direct: request.scope === 'section' && !state,
    outline_only: !state,
    fill_snapshot: state?.type === 'fill_snapshot',
  };
  if (!applicable[start.profile]) {
    throw new Error('The profile, request scope and verified state do not match');
  }
  if (start.profile === 'fragment_direct' && hashJson(start.routing.outline) !== hashJson(start.routing.fill)) {
    throw new Error('fragment_direct requires the same route at both stages');
  }
  const target = start.preview_target;
  if (target && (target.attempt > 2 || (target.stage === 'outline' ? target.section_index !== null :
      target.section_index === null || target.section_index >= request.count))) throw new Error('Invalid preview target');
  const initial = newDraft(request, 'research', 'research', 'constructor-research');
  if (state) {
    initial.title = state.title;
    initial.outline = state.outline;
    initial.sections = Array.from({length: request.count}, (_, i) => state.prefix_sections[i] ?? null);
  }
  const context_digest = hashJson({request, materials, verified_state: state, profile: start.profile,
    routing: start.routing, prompt_profile_ref: start.prompt_profile_ref});
  return {request, materials, initial, context_digest};
}

export function inspectDraft(draft: Parameters<typeof draftDocument>[0]) {
  if (!draft.sections.some(Boolean)) return {document: null, document_issues: []};
  const validation = validateDocument(draftDocument(draft));
  if (validation.success) return {document: validation.data, document_issues: []};
  return {document: null, document_issues: validation.issues.map(issue => issue.message)};
}
