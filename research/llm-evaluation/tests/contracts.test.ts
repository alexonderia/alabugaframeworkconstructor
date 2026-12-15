import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Dataset, validateCriterionApplicability} from '../bridge/dataset';
import {assertSchema, canonicalJson, hashJson, validate} from '../bridge/schema';

test('every Lumen input, version, payload hash and release reference resolves', () => {
  const dataset = new Dataset(fileURLToPath(new URL('./fixtures/lumen/', import.meta.url)));
  assert.equal(dataset.verify(), 5);
  for (const [set, refs] of Object.entries(dataset.release.datasets)) {
    for (const ref of refs) {
      const input = dataset.input(set as 'websites' | 'presentations', ref);
      assert.deepEqual(Object.keys(input.request).sort(), ['audience', 'count', 'kind', 'prompt', 'scope', 'sources']);
      assert.doesNotMatch(JSON.stringify(input), /crit_lumen|P_INVENTED|detectable_errors|review|requirements/);
      assert.throws(() => dataset.input(set as 'websites' | 'presentations', {...ref, version: 2}), /outside the release/);
    }
  }
});

test('positive and negative contract fixtures use the actual JSON Schema validators', () => {
  type Example = {file: Parameters<typeof validate>[0]; entity: string; value: unknown};
  const fixtures: {positive: Example[]; negative: Example[]} =
    JSON.parse(readFileSync(new URL('./fixtures/contract-cases.json', import.meta.url), 'utf8'));
  for (const {file, entity, value} of fixtures.positive) assertSchema(file, entity, value);
  for (const {file, entity, value} of fixtures.negative) {
    const validator = validate(file, entity);
    assert.equal(validator(value), false, file + '/' + entity);
  }
});

test('canonical digest preserves strings and array order with UTF-16 key ordering', () => {
  assert.equal(canonicalJson({10: 10, 2: 2, z: 'ё\n', '😀': 1, '\uE000': 0}),
    '{"10":10,"2":2,"z":"ё\\n","😀":1,"\uE000":0}');
  assert.equal(hashJson({b: 2, a: 1}), hashJson({a: 1, b: 2}));
  assert.notEqual(hashJson(['a', 'b']), hashJson(['b', 'a']));
  assert.notEqual(hashJson('ё'), hashJson('е\u0308'));
  assert.throws(() => hashJson({value: Infinity}));
  assert.throws(() => hashJson('\uD800'));
});

test('structured criterion methods validate their own parameters and preserve legacy methods', () => {
  const criterion = validate('dataset', 'criterion');
  const selector = {scope: 'widget', widget_type: 'text', field: '/content/0/text', cardinality: 'exactly_one'};
  const base = {id: 'CHECK_TEXT', description: 'Check a field', critical: false};
  const valid = [
    {method: 'semantic'},
    {method: 'literal', values: ['example']},
    {method: 'widget_href', values: ['https://example.test']},
    {method: 'widget_count', selector, expected: {minimum: 1}},
    {method: 'widget_count', selector: {...selector, section_role: 'content'}, expected: {minimum: 1}},
    {method: 'composition_type', selector, namespace: 'ai', values: ['table', 'comparison']},
    {method: 'field_exists', selector, exists: false},
    {method: 'field_equals', selector, comparison: 'exact', values: ['hello'], normalization: 'none'},
    {method: 'numeric_value', selector, expected: 10, tolerance: 0.5, unit: 'kg', parsing: 'number'},
    {method: 'asset_reference', selector, material_ref: {id: 'mat_example', version: 1}, sha256: 'a'.repeat(64)},
    {method: 'element_order', selector, relation: 'before_after', elements: [selector, selector]},
  ];
  for (const check of valid) assert.equal(criterion({...base, check}), true, JSON.stringify(criterion.errors));
  const invalid = [
    {method: 'unknown', selector},
    {method: 'widget_count', selector: {...selector, section_role: 'sidebar'}, expected: {minimum: 1}},
    {method: 'field_exists', selector: {...selector, field: '$.content[*]'}, exists: true},
    {method: 'field_exists', selector, exists: 'yes'},
    {method: 'field_equals', selector, comparison: 'exact', values: ['a', 'b'], normalization: 'none'},
    {method: 'numeric_value', selector, range: {minimum: 1}, expected: 2, tolerance: 0, unit: 'kg', parsing: 'number'},
    {method: 'element_order', selector, relation: 'before_after', elements: [selector, selector, selector]},
  ];
  for (const check of invalid) assert.equal(criterion({...base, check}), false, JSON.stringify(check));
  assert.equal(criterion({...base, critical: 'high', check: {method: 'semantic'}}), false);
});

test('criterion applicability respects stage, scope and composition freedom', () => {
  const criterion = validate('dataset', 'criterion');
  const base = {id: 'CRITERION_VISUAL', description: 'Visual hierarchy', critical: false,
    check: {method: 'semantic'}};
  const applicability = {kind: 'page', scale: 'document', stage: 'e2e', scope: 'document',
    artifact: 'rendered_document', freedom: 'free', characteristic: 'visual_coherence'};
  const quality_context = {representation: {mode: 'alternatives', compositions: ['text', 'features']}};
  assert.equal(criterion({...base, applicability, quality_context}), true, JSON.stringify(criterion.errors));
  for (const change of [
    {stage: 'outline'},
    {scope: 'section'},
    {artifact: 'outline'},
    {kind: 'presentation', scale: 'section'},
    {characteristic: 'composition_choice', stage: 'fill', freedom: 'fixed'},
    {characteristic: 'composition_diversity', scale: 'section'},
  ]) {
    assert.equal(criterion({...base, applicability: {...applicability, ...change}}), false, JSON.stringify(change));
  }
  assert.equal(criterion({...base, applicability, quality_context: {
    representation: {mode: 'alternatives', compositions: ['text']},
  }}), false);
  assert.equal(criterion({...base, applicability, quality_context: {
    representation: {mode: 'free', compositions: ['text']},
  }}), false);
});

test('criterion applicability is validated against the actual task', () => {
  const task = {kind: 'page', scale: 'document', stage: 'e2e', count: 2} as const;
  const applicability = {kind: 'page', scale: 'document', stage: 'e2e', scope: 'document',
    characteristic: 'composition_diversity', freedom: 'free'} as const;
  const rule = {id: 'DIVERSITY', applicability};
  assert.doesNotThrow(() => validateCriterionApplicability(task, rule));
  assert.doesNotThrow(() => validateCriterionApplicability(task, {id: 'OUTLINE_STAGE',
    applicability: {...applicability, stage: 'outline'}}));
  assert.doesNotThrow(() => validateCriterionApplicability(task, {id: 'FILL_STAGE',
    applicability: {...applicability, stage: 'fill'}}));
  assert.throws(() => validateCriterionApplicability(task, {id: 'FILL_CHOICE',
    applicability: {...applicability, stage: 'fill', characteristic: 'composition_choice'}}), /fixed composition/);
  assert.doesNotThrow(() => validateCriterionApplicability(task, {id: 'LEGACY'}));
  assert.throws(() => validateCriterionApplicability({...task, count: 1}, rule), /multiple sections/);
  assert.throws(() => validateCriterionApplicability({...task, stage: 'fill'}, rule), /does not match/);
  assert.throws(() => validateCriterionApplicability({...task, kind: 'presentation'}, rule), /does not match/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'RANGE', check: {
    method: 'widget_count', expected: {minimum: 3, maximum: 2},
  }}), /Invalid criterion range/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'POINTER', check: {
    method: 'field_exists', selector: {field: '/__proto__/value'},
  }}), /Forbidden criterion field/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_FIELD', check: {
    method: 'field_exists', selector: {scope: 'widget', field: '/unknown_field'},
  }}), /Unknown criterion field/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_WIDGET_FIELD', check: {
    method: 'field_exists', selector: {scope: 'widget', widget_type: 'cards', field: '/action/href'},
  }}), /incompatible with widget type/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_POSITION', check: {
    method: 'field_exists', selector: {scope: 'widget', widget_type: 'text', field: '/position/unknown'},
  }}), /Unknown nested widget field/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_INDEX', check: {
    method: 'field_exists', selector: {scope: 'widget', widget_type: 'cards', field: '/items/first/title'},
  }}), /Expected array index/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_CARD_PROPERTY', check: {
    method: 'field_exists', selector: {scope: 'widget', widget_type: 'cards', field: '/items/0/src'},
  }}), /Unknown nested array field/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_SCALAR_PATH', check: {
    method: 'field_exists', selector: {scope: 'widget', widget_type: 'button', field: '/label/text'},
  }}), /Widget field is a scalar/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_GRID_FIELD', check: {
    method: 'field_exists', selector: {scope: 'section', field: '/grid/frame/nonexistent'},
  }}), /Unknown nested section field/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_RESPONSIVE', check: {
    method: 'field_exists', selector: {scope: 'widget', field: '/responsive/mobile/nonexistent'},
  }}), /Unknown responsive widget field/);
  assert.doesNotThrow(() => validateCriterionApplicability(task, {id: 'VALID_GRID', check: {
    method: 'field_exists', selector: {scope: 'section', field: '/grid/frame/width'},
  }}));
  assert.doesNotThrow(() => validateCriterionApplicability(task, {id: 'VALID_NESTED', check: {
    method: 'field_equals', selector: {scope: 'widget', widget_type: 'text', field: '/content/0/text'},
  }}));
  assert.doesNotThrow(() => validateCriterionApplicability(task, {id: 'ROW_CELL', check: {
    method: 'numeric_value', selector: {scope: 'cells', field: ''},
  }}));
  assert.doesNotThrow(() => validateCriterionApplicability(task, {id: 'FORMS', quality_context: {
    representation: {compositions: ['features', 'table']},
  }}));
  assert.throws(() => validateCriterionApplicability(task, {id: 'WRONG_FORM', quality_context: {
    representation: {compositions: ['thesis']},
  }}), /Unknown AI composition/);
  assert.throws(() => validateCriterionApplicability(task, {id: 'UNKNOWN_FORM', check: {
    method: 'composition_type', namespace: 'ai', values: ['nonexistent'],
  }}), /Unknown AI composition/);
  assert.doesNotThrow(() => validateCriterionApplicability(task, {id: 'RENDER_FORM', check: {
    method: 'composition_type', namespace: 'render', values: ['nonstandard'],
  }}));
});

test('lineage and resources keep unknown provenance distinct from evidence', () => {
  const digest = 'a'.repeat(64);
  const blob = {path: 'runs/run-1/document.json', sha256: digest, media_type: 'application/json'};
  const lineage = {id: 'lineage-1', version: 1, run_id: 'run-1', source_bundle_digest: digest,
    assignment_id: 'assignment-1', stage: 'fill', layer: 'final', policy: 'automatic', snapshot_ref: blob,
    section_index: 0, call_id: null, attempt: null, outline_origin: 'unknown', outline_item_index: null,
    section_id: 'section-1', widget_id: null, slot: null, ai_composition_id: null,
    renderer_composition_id: 'text', identity_status: 'unknown', decision_origin: 'unknown',
    evidence: [], normalization: []};
  const validator = validate('artifacts', 'SnapshotLineage');
  assert.equal(validator(lineage), true, JSON.stringify(validator.errors));
  assert.equal(validator({...lineage, ai_composition_id: 'table'}), false);
  assert.equal(validator({...lineage, identity_status: 'mapped', ai_composition_id: 'table'}), false);
  assert.equal(validator({...lineage, identity_status: 'mapped', ai_composition_id: 'table', evidence: [blob]}),
    true, JSON.stringify(validator.errors));
  const resource = {logical_uri: 'asset:abc', asset_id: 'abc', source_ref: null,
    media_type: 'application/json', sha256: null, blob_ref: null, origin: 'dataset',
    resolution_status: 'missing', reason: 'not captured'};
  const validateResource = validate('artifacts', 'ResourceEntry');
  assert.equal(validateResource(resource), true, JSON.stringify(validateResource.errors));
  assert.equal(validateResource({...resource, resolution_status: 'available'}), false);
  assert.equal(validateResource({...resource, resolution_status: 'available', sha256: digest,
    blob_ref: blob, reason: null}), true, JSON.stringify(validateResource.errors));
});

test('render profiles pin environment and reject invalid viewport and stabilization', () => {
  const renderProfile = validate('configurations', 'RenderProfile');
  const digest = 'a'.repeat(64);
  const ref = {id: 'render_resources', version: 1, sha256: digest};
  const profile = {id: 'render_desktop', version: 1, route: 'saved_document', render_mode: 'standalone',
    constructor_commit: 'abc', constructor_render_sha256: digest, framework_version: '1.4.0',
    framework_sha256: digest, browser: {name: 'chromium', version: '1', revision: '123', headless: true},
    operating_system: 'test', locale: 'ru-RU', timezone: 'Europe/Moscow',
    viewport: {width: 1440, height: 900, device_pixel_ratio: 1, zoom: 1, mobile: false, touch: false},
    resources_ref: ref, fonts_ref: ref, animations: 'settled', scenario_ref: ref,
    resource_policy: {network: 'offline', timeout_ms: 5000, require_fonts: true, require_images: true},
    stabilization: {frames: 3, tolerance_css_px: 0.5, timeout_ms: 5000},
    checks: {inspect_quality: true, check_overflow: false, dom_rules_ref: ref}, screenshot_format: 'png'};
  assert.equal(renderProfile(profile), true, JSON.stringify(renderProfile.errors));
  assert.equal(renderProfile({...profile, viewport: {...profile.viewport, width: 0}}), false);
  assert.equal(renderProfile({...profile, stabilization: {...profile.stabilization, frames: 1}}), false);
  assert.equal(renderProfile({...profile, route: 'unrecorded'}), false);
  assert.equal(renderProfile({...profile, framework_sha256: 'invalid'}), false);
});

test('render artifacts retain evidence and distinguish diagnostic copies', () => {
  const digest = 'a'.repeat(64);
  const blob = {path: 'renders/image.png', sha256: digest, media_type: 'image/png'};
  const profile = {id: 'render_desktop', version: 1, sha256: digest};
  const rect = {x: 0, y: 0, width: 1440, height: 900};
  const visual = {id: 'visual-1', version: 1, render_id: 'render-1', source_document: blob,
    render_profile_ref: profile, type: 'slide', section_id: 'section-1', file: blob,
    pixel_width: 1440, pixel_height: 900, device_pixel_ratio: 1, css_region: rect, coverage: 'full',
    source_images: [], blind_id: 'blind-1'};
  const validateVisual = validate('artifacts', 'VisualArtifact');
  assert.equal(validateVisual(visual), true, JSON.stringify(validateVisual.errors));
  assert.equal(validateVisual({...visual, section_id: null}), false);
  assert.equal(validateVisual({...visual, type: 'contact_sheet', coverage: 'overview'}), false);
  const dom = {id: 'dom-1', version: 1, render_id: 'render-1', extractor_version: '1',
    coordinate_unit: 'css_px', viewport: rect, elements: [], observations: [], framework_checks: [], image_ref: blob};
  const validateDom = validate('artifacts', 'DOMSnapshot');
  assert.equal(validateDom(dom), true, JSON.stringify(validateDom.errors));
  const overlap = {id: 'observation-1', type: 'overlap', status: 'candidate', element_ids: ['a', 'b'],
    axis: 'both', extent_css_px: null, region: rect, reason: 'Rectangles intersect', evidence: []};
  assert.equal(validateDom({...dom, observations: [overlap]}), true, JSON.stringify(validateDom.errors));
  assert.equal(validateDom({...dom, observations: [{...overlap, status: 'confirmed'}]}), false);
  assert.equal(validateDom({...dom, observations: [{...overlap, element_ids: ['a']}]}), false);
  const render = {id: 'render-1', version: 1, run_id: 'run-1', source_bundle_digest: digest,
    source_document: blob, profile_ref: profile, route: 'saved_document', section_ids: ['section-1'],
    status: 'rendered', resources: [], environment_errors: [], visual_artifacts: [blob], dom_snapshots: [blob],
    diagnostic_parent: null, transformations: [], product_route_evidence: null, elapsed_ms: 1};
  const validateRender = validate('artifacts', 'RenderArtifact');
  assert.equal(validateRender(render), true, JSON.stringify(validateRender.errors));
  assert.equal(validateRender({...render, route: 'diagnostic_copy'}), false);
  assert.equal(validateRender({...render, route: 'diagnostic_copy', diagnostic_parent: blob,
    transformations: ['change widget size']}), true, JSON.stringify(validateRender.errors));
  assert.equal(validateRender({...render, route: 'product_route'}), false);
  assert.equal(validateRender({...render, visual_artifacts: []}), false);
  assert.equal(validateRender({...render, source_bundle_digest: 'bad'}), false);
});

test('metric results preserve missingness and enforce rubric scales', () => {
  const digest = 'a'.repeat(64);
  const blob = {path: 'runs/run-1/document.json', sha256: digest, media_type: 'application/json'};
  const profile = {id: 'evaluation_profile', version: 1, sha256: digest};
  const result = {metric_id: 'IA_ORG', metric_version: 1, rubric_version: 'comprehensive_v1',
    run_id: 'run-1', source_bundle_digest: digest, snapshot_ref: blob, scope: 'document',
    unit: 'score', stage: 'e2e', method: 'text_judge', method_version: '1', evaluation_profile_ref: profile,
    category: 'criterion', status: 'measured', value: 2, reason: null, evidence: [blob], assessor_ref: profile,
    direction: 'information_architecture', applicability: 'applicable', section_id: null, widget_id: null,
    document_kind: 'page', section_count: 3};
  const validator = validate('artifacts', 'QualityMetricResult');
  assert.equal(validator(result), true, JSON.stringify(validator.errors));
  assert.equal(validator({...result, value: 4}), false);
  assert.equal(validator({...result, metric_id: 'INVENTED'}), false);
  assert.equal(validator({...result, status: 'missing', value: 0, reason: 'no image'}), false);
  assert.equal(validator({...result, status: 'missing', value: null, reason: 'no image'}), true,
    JSON.stringify(validator.errors));
  assert.equal(validator({...result, status: 'not_applicable', value: null, reason: null}), false);
  assert.equal(validator({...result, assessor_ref: null}), false);
  assert.equal(validator({...result, metric_id: 'S_AUTO', value: 2}), false);
  assert.equal(validator({...result, metric_id: 'COMPOSITION_DIVERSITY', value: 1.2}), false);
  assert.equal(validator({...result, category: 'gate'}), false);
  assert.equal(validator({...result, metric_id: 'VIS_READ', stage: 'outline', method: 'expert'}), false);
  assert.equal(validator({...result, metric_id: 'VIS_READ', direction: 'visual', stage: 'outline',
    method: 'expert', status: 'not_applicable', applicability: 'not_applicable', value: null,
    reason: 'outline has no rendering'}), true, JSON.stringify(validator.errors));
  assert.equal(validator({...result, metric_id: 'COMP_FIT', direction: 'composition', stage: 'fill'}), false);
  assert.equal(validator({...result, metric_id: 'VIS_COH', direction: 'visual', method: 'expert',
    section_count: 1}), false);
  assert.equal(validator({...result, metric_id: 'VIS_READ', stage: 'e2e', method: 'text_judge'}), false);
  assert.equal(validator({...result, applicability: 'not_applicable'}), false);
  assert.equal(validator({...result, scope: 'section'}), false);
  assert.equal(validator({...result, direction: 'visual'}), false);
  const diagnostic = {...result, metric_id: 'COMP_COUNTS', method: 'deterministic', category: 'diagnostic',
    direction: 'composition',
    value: {unique_compositions: 2, total_sections: 3, catalog_union_size: 5, catalog_sizes: [4, 5, 4],
      frequencies: {text: 2, features: 1}, longest_run: 2, adjacent_same_fraction: 0.5}};
  assert.equal(validator(diagnostic), true, JSON.stringify(validator.errors));
  assert.equal(validator({...diagnostic, value: {...diagnostic.value, unique_compositions: -1}}), false);
  assert.equal(validator({...diagnostic, value: {...diagnostic.value, adjacent_same_fraction: 1.1}}), false);
  assert.equal(validator({...result, metric_id: 'N_CALL', category: 'diagnostic', method: 'telemetry',
    direction: 'performance', value: {generation: 3, status: 1, repair: 1}}), true, JSON.stringify(validator.errors));
  assert.equal(validator({...result, metric_id: 'U_GPU', category: 'diagnostic', method: 'telemetry',
    value: {mean_percent: 20, max_percent: 101}}), false);
});

test('judge results preserve modality, evidence and missing decisions', () => {
  const digest = 'a'.repeat(64);
  const blob = {path: 'inputs/document.json', sha256: digest, media_type: 'application/json'};
  const profile = {id: 'judge_profile', version: 1, sha256: digest};
  const evidence = {artifact_ref: blob, section_id: 'section-1', widget_id: null,
    json_pointer: '/pages/0', quote: 'Example', image_region: null};
  const decision = {criterion_id: 'IA_ORG', applicability: 'applicable', status: 'measured',
    value: 2, reason: 'Section has a distinct role', evidence: [evidence], defect_ids: [], uncertainty: 'low'};
  const result = {evaluation_id: 'eval-1', run_id: 'run-1', source_bundle_digest: digest,
    snapshot_ref: blob, blind_artifact_id: 'blind-1', modality: 'text', judge_profile_ref: profile,
    evaluation_profile_ref: profile, model_ref: profile, prompt_profile_ref: profile, rubric_version: '1',
    attempt: 1, status: 'valid', request_ref: blob, raw_response_ref: blob, parsed_response_ref: blob,
    error_reason: null, visual_artifacts: [], decisions: [decision], elapsed_ms: 100};
  const validator = validate('artifacts', 'JudgeResult');
  assert.equal(validator(result), true, JSON.stringify(validator.errors));
  assert.equal(validator({...result, modality: 'vision'}), false);
  assert.equal(validator({...result, modality: 'vision', visual_artifacts: [blob]}), true,
    JSON.stringify(validator.errors));
  assert.equal(validator({...result, decisions: [{...decision, status: 'missing', value: 0}]}), false);
  assert.equal(validator({...result, decisions: [{...decision, value: 4}]}), false);
  assert.equal(validator({...result, status: 'invalid_response', error_reason: null, decisions: []}), false);
  assert.equal(validator({...result, decisions: [{...decision, critical: false}]}), false);
});

test('judge profile distinguishes uncalibrated and calibrated configurations', () => {
  const digest = 'a'.repeat(64);
  const blob = {path: 'schema.json', sha256: digest, media_type: 'application/json'};
  const ref = {id: 'judge_profile', version: 1, sha256: digest};
  const profile = {id: 'text_judge', version: 1, modality: 'text', model_ref: ref,
    weights_version: '1', weights_sha256: digest, prompt_profile_ref: ref, generation_parameters: {},
    rubric_refs: [ref], output_schema_ref: blob, calibration_ref: null, calibration_status: 'uncalibrated'};
  const validateProfile = validate('configurations', 'JudgeProfile');
  assert.equal(validateProfile(profile), true, JSON.stringify(validateProfile.errors));
  assert.equal(validateProfile({...profile, calibration_status: 'calibrated'}), false);
  assert.equal(validateProfile({...profile, calibration_status: 'calibrated', calibration_ref: ref}),
    true, JSON.stringify(validateProfile.errors));
  assert.equal(validateProfile({...profile, calibration_ref: ref}), false);
});

test('defect attribution and calibration have explicit evidence and provenance', () => {
  const digest = 'a'.repeat(64);
  const blob = {path: 'inputs/document.json', sha256: digest, media_type: 'application/json'};
  const profile = {id: 'judge_profile', version: 1, sha256: digest};
  const cause = {category: 'unknown', status: 'unknown', confidence: 'unknown', diagnostic_method: null,
    evidence: [], counterevidence: [], diagnostic_artifacts: [], reviewer: null};
  const defect = {defect_id: 'defect-1', version: 1, issue_key: 'issue-1', type: 'clipping',
    severity: 'major', severity_source: 'expert', run_id: 'run-1', source_bundle_digest: digest,
    snapshot_ref: blob, stage: 'render', section_id: 'section-1', widget_id: null, viewport_ref: null,
    observations: ['Text is clipped'], impact: 'Text cannot be read', evidence: [blob],
    primary_criterion_id: 'DOM_CLIP', causes: [cause], previous_version_ref: null};
  const validateDefect = validate('artifacts', 'DefectRecord');
  assert.equal(validateDefect(defect), true, JSON.stringify(validateDefect.errors));
  assert.equal(validateDefect({...defect, causes: [{...cause, category: 'framework', status: 'confirmed'}]}), false);
  assert.equal(validateDefect({...defect, causes: [{...cause, category: 'framework', status: 'confirmed',
    diagnostic_method: 'minimal example', evidence: [blob], reviewer: 'expert'}]}), true,
    JSON.stringify(validateDefect.errors));
  const calibration = {id: 'calibration_case', version: 1, split: 'calibration', metric_id: 'VIS_READ',
    rubric_version: '1', judge_profile_ref: profile, baseline_artifact: blob, modified_artifact: blob,
    factor: 'content volume', controlled_properties: ['layout'], expected_direction: 'decrease',
    expert_annotations: [blob, blob], adjudication_ref: null, evidence: [blob], inclusion: 'calibration_only'};
  const validateCalibration = validate('artifacts', 'CalibrationCase');
  assert.equal(validateCalibration(calibration), true, JSON.stringify(validateCalibration.errors));
  assert.equal(validateCalibration({...calibration, inclusion: 'generation'}), false);
  assert.equal(validateCalibration({...calibration, expert_annotations: [blob]}), false);
  const annotation = {annotation_id: 'annotation-1', expert_id: 'expert-1',
    calibration_case_id: 'calibration_case', calibration_case_version: 1, metric_id: 'VIS_READ',
    rubric_version: '1', blind_artifact_id: 'blind-1', artifact_ref: blob, status: 'measured',
    value: 2, reason: 'Visible text can be read', evidence: [blob]};
  const validateAnnotation = validate('artifacts', 'ExpertAnnotation');
  assert.equal(validateAnnotation(annotation), true, JSON.stringify(validateAnnotation.errors));
  assert.equal(validateAnnotation({...annotation, value: 4}), false);
  assert.equal(validateAnnotation({...annotation, evidence: []}), false);
  assert.equal(validateAnnotation({...annotation, status: 'unresolved', value: 0}), false);
  const adjudication = {adjudication_id: 'agreement-1', calibration_case_id: 'calibration_case',
    calibration_case_version: 1, rubric_version: '1', metric_id: 'VIS_READ',
    expert_annotation_refs: [blob, blob], adjudicator_id: 'expert-3',
    decision: 'agreed', reason: 'Consistent evidence', evidence: [blob]};
  const validateAdjudication = validate('artifacts', 'ExpertAdjudication');
  assert.equal(validateAdjudication(adjudication), true, JSON.stringify(validateAdjudication.errors));
  assert.equal(validateAdjudication({...adjudication, expert_annotation_refs: [blob]}), false);
});
