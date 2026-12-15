"""Validate and freeze the existing research configuration schemas."""
from ._node import helper

ENTITIES = {'ModelConfig', 'HardwareProfile', 'TransportProfile', 'PromptProfile'}


def model_config(id, model_id, engine, *, version=1, family='unknown', weights_version=None,
                 weights_digest=None, quantization=None, engine_version=None, context_window=None,
                 sampling=None, max_output=None, reasoning=None, seed_support=None, endpoint_ref='local_endpoint',
                 effective_context=None, effective_max_output=None, capabilities=None, weights_format=None,
                 parameter_count=None, accelerator=None, placement=None, parallelism=None):
    """Record requested settings without claiming that the server applied them."""
    missing = {'status': 'missing', 'reason': 'not_reported'}
    fields = ('/weights_version', '/weights_digest', '/parameter_count', '/weights_format',
              '/quantization/method', '/quantization/level', '/quantization/origin', '/engine_version',
              '/context_window_tokens/effective', '/seed_support', '/max_output_tokens/effective',
              '/accelerator/backend', '/accelerator/build', '/placement/cpu_offload', '/placement/distribution',
              '/parallelism/cpu_threads', '/parallelism/batching', '/parallelism/slots')
    quantization_info = ({'method': None, 'level': None, 'origin': None, **quantization}
                         if isinstance(quantization, dict) else {'method': None, 'level': quantization, 'origin': None})
    result = {'id': id, 'version': version, 'model_id': model_id, 'family': family,
              'weights_version': weights_version, 'weights_digest': weights_digest, 'parameter_count': parameter_count,
              'weights_format': weights_format, 'quantization': quantization_info,
              'engine': engine, 'engine_version': engine_version,
              'context_window_tokens': {'requested': context_window, 'effective': effective_context}, 'sampling': sampling or {},
              'seed_support': seed_support, 'reasoning': reasoning or {},
              'max_output_tokens': {'requested': max_output, 'effective': effective_max_output},
              'accelerator': {'backend': None, 'options': {}, 'build': None, **(accelerator or {})},
              'placement': {'gpus': [], 'cpu_offload': None, 'distribution': None, **(placement or {})},
              'parallelism': {'requests': 1, 'cpu_threads': None, 'batching': None, 'slots': None, **(parallelism or {})},
              'endpoint_ref': endpoint_ref, 'capabilities': capabilities or [], 'field_status': {key: dict(missing) for key in fields}}
    for key, value in [('/weights_version', weights_version), ('/weights_digest', weights_digest),
                       ('/engine_version', engine_version),
                       ('/seed_support', seed_support), ('/context_window_tokens/effective', effective_context),
                       ('/max_output_tokens/effective', effective_max_output), ('/weights_format', weights_format),
                       ('/parameter_count', parameter_count)]:
        if value is not None: result['field_status'].pop(key)
    for group, names in [('accelerator', ('backend', 'build')), ('placement', ('cpu_offload', 'distribution')),
                         ('parallelism', ('cpu_threads', 'batching', 'slots')),
                         ('quantization', ('method', 'level', 'origin'))]:
        for name in names:
            if result[group][name] is not None: result['field_status'].pop('/' + group + '/' + name)
    if context_window is None: result['field_status']['/context_window_tokens/requested'] = dict(missing)
    if max_output is None: result['field_status']['/max_output_tokens/requested'] = dict(missing)
    if capabilities is None: result['field_status']['/capabilities'] = dict(missing)
    if placement is None or 'gpus' not in placement: result['field_status']['/placement/gpus'] = dict(missing)
    return result


def hardware_profile(id, role, *, version=1, cpu_model=None, physical_cores=None, logical_cores=None,
                     ram_bytes=None, os_name=None, gpus=None, drivers=None, compute_runtime=None,
                     background_policy='unknown', collector_version=None):
    """Fingerprint the supplied description; unknown inference hosts stay unknown."""
    observation = {'cpu': {'model': cpu_model, 'physical_cores': physical_cores, 'logical_cores': logical_cores},
                   'ram_bytes': ram_bytes, 'os': os_name, 'gpus': gpus or [], 'drivers': drivers or {},
                   'compute_runtime': compute_runtime, 'background_policy': background_policy,
                   'collector_version': collector_version}
    fingerprint = helper({'op': 'hash', 'value': {'profile_id': id, 'role': role, 'observation': observation}})
    fields = {'/cpu/model': cpu_model, '/cpu/physical_cores': physical_cores, '/cpu/logical_cores': logical_cores,
              '/ram_bytes': ram_bytes, '/os': os_name, '/compute_runtime': compute_runtime,
              '/collector_version': collector_version, '/gpus': gpus, '/drivers': drivers}
    missing = {'status': 'missing', 'reason': 'not_reported'}
    return {'id': id, 'version': version, 'role': role, 'fingerprint': fingerprint, **observation,
            'field_status': {key: dict(missing) for key, value in fields.items() if value is None}}


def transport_profile(id, route='constructor_http', *, version=1, call_ms=120000, run_ms=300000,
                      warmup_residency='unknown', keep_alive_ms=None, warmup_id=None,
                      warmup_reason='not_probed', cache_policy='unknown'):
    unsupported = ['sampling', 'reasoning', 'seed', 'max_output_tokens'] if route == 'constructor_http' else []
    return {'id': id, 'version': version, 'route': route, 'streaming': False,
            'capability_probe': {'supported': [], 'unsupported': unsupported,
                                 'field_status': {'/supported': {'status': 'missing', 'reason': 'not_probed'}}},
            'schema_mode': 'unknown', 'schema_keywords': [],
            'timeouts': {'connect_ms': None, 'call_ms': call_ms, 'run_ms': run_ms}, 'client_concurrency': 1,
            'warmup': {'residency': warmup_residency, 'keep_alive_ms': keep_alive_ms,
                       'warmup_id': warmup_id, 'reason': warmup_reason}, 'cache_policy': cache_policy}


def registry(records):
    """Return exact versioned references for schema-validated records."""
    if any(entity not in ENTITIES for entity, _ in records):
        raise ValueError('Unknown configuration entity')
    helper({'op': 'validate_batch', 'items': [{'file': 'configurations', 'entity': entity, 'value': value}
                                              for entity, value in records]})
    values = [{k: v for k, v in value.items() if not (entity == 'PromptProfile' and k == 'sha256')}
              for entity, value in records]
    hashes = helper({'op': 'hash_batch', 'values': values})
    result = {}
    for (entity, value), digest in zip(records, hashes):
        if entity == 'PromptProfile' and 'sha256' in value and value['sha256'] != digest:
            raise ValueError('Prompt profile digest mismatch')
        key = (entity, value['id'], value['version'])
        if key in result: raise ValueError('Duplicate configuration identity')
        result[key] = {'id': value['id'], 'version': value['version'], 'sha256': digest}
    return result


def experiment_config(experiment, kind, arms, profile, rubric_version='pending_independent_evaluation'):
    if kind not in ('E01', 'E02', 'E03'): raise ValueError('Only E01, E02 and E03 are supported')
    plan = experiment.plan
    if kind != plan['experiment_kind'] or profile != plan['experiment_profile']:
        raise ValueError('Experiment kind or profile differs from the frozen plan')
    refs = []
    for item in plan['assignments']:
        if item['task']['ref'] not in refs: refs.append(item['task']['ref'])
    value = {'experiment_id': plan['experiment_id'], 'experiment_kind': kind, 'schema_version': '1.0',
             'dataset_release': plan['dataset_release'], 'dataset_hash': plan['dataset_sha256'],
             'criteria_release_ref': None, 'rubric_version': rubric_version, 'mode': 'comparable',
             'profile': profile, 'task_refs': refs, 'arms': arms, 'schedule_seed': plan['seed'],
             'repeats': plan['repeats'], 'limits': plan['limits'],
             'artifact_format_version': '1.0'}
    helper({'op': 'validate_batch', 'items': [{'file': 'configurations', 'entity': 'ExperimentConfig', 'value': value}]})
    return value
