"""Operational observations only; no semantic scores or monetary metrics."""
from collections import Counter
from typing import Protocol


class Collector(Protocol):
    """Collector reports a specific client, engine or inference-host scope."""
    def start(self, run_id: str) -> None: ...
    def stop(self, run_id: str) -> list[dict]: ...


def summarize(messages):
    calls = [m for m in messages if m.get('type') == 'call']
    done = next((m for m in reversed(messages) if m.get('type') == 'done'), {})
    client_timing = next((m for m in reversed(messages) if m.get('type') == 'client_run_timing'), None)
    runner_error = next((m for m in reversed(messages) if m.get('type') == 'runner_error'), None)
    records = [m.get('data', {}).get('record', {}) for m in messages if m.get('event') == 'model_result']
    results = [r.get('result', {}) for r in records]
    generation_results = [r.get('result', {}) for r in records if r.get('call', {}).get('op') == 'generate']
    samples = [sample for result in results for sample in result.get('telemetry', [])]
    samples += [m['sample'] for m in messages if m.get('type') == 'collector_sample']
    errors = [r['error'] for r in results if r.get('outcome') == 'error']
    errors += [m for m in messages if m.get('type') in ('error', 'runner_error', 'collector_error', 'provider_cancel_error')]
    timings = done.get('stage_timings') or []
    stage_totals = {}
    for stage in ('outline', 'fill'):
        windows = [t for t in timings if t['stage'] == stage]
        stage_totals[stage] = sum(t['end_ms'] - t['start_ms'] for t in windows) if windows else None
    server_timings = []
    for result in results:
        if result.get('http_response'):
            import json
            try: envelope = json.loads(result['http_response'])
            except (ValueError, TypeError): continue
            telemetry = envelope.get('telemetry') if isinstance(envelope, dict) else None
            if isinstance(telemetry, dict) and isinstance(telemetry.get('elapsedMs'), (int, float)):
                server_timings.append(telemetry['elapsedMs'])
    def resource(metric):
        relevant = [s for s in samples if s.get('metric_id') == metric and s.get('layer') == 'host']
        measured = [s['value'] for s in relevant if s.get('status') == 'measured' and s.get('value') is not None]
        if measured: return {'status': 'measured', 'value': max(measured), 'reason': None}
        if relevant: return {'status': relevant[-1]['status'], 'value': None, 'reason': relevant[-1]['reason']}
        return {'status': 'missing', 'value': None, 'reason': 'no_host_collector'}
    return {'calls': len(calls), 'retries': done.get('retries'),
            'generate_calls': sum(call.get('op') == 'generate' for call in calls),
            'status_calls': sum(call.get('op') == 'status' for call in calls),
            'elapsed_ms': client_timing['elapsed_ms'] if client_timing else
                          (runner_error.get('elapsed_ms') if runner_error else done.get('elapsed_ms')),
            'bridge_elapsed_ms': done.get('elapsed_ms'),
            'termination_reason': done.get('reason'), 'stage_timings': timings, 'stage_total_ms': stage_totals,
            'errors': errors, 'usage': [r['usage'] for r in generation_results if r.get('usage') is not None],
            'usage_coverage': {'observed': sum(r.get('usage') is not None for r in generation_results), 'total': len(generation_results)},
            'samples': samples,
            'call_elapsed_ms': [r['data']['elapsed_ms'] for r in messages if r.get('event') == 'model_result'
                                and r['data']['elapsed_ms'] is not None],
            'server_elapsed_ms': server_timings,
            'ram': resource('RAM_PEAK'), 'vram': resource('VRAM_PEAK')}


def analyze(journals):
    summaries = [summarize(journal) for journal in journals]
    durations = sorted(s['elapsed_ms'] for s in summaries if s['elapsed_ms'] is not None)
    def percentile(values, q):
        if not values: return None
        pos = (len(values) - 1) * q
        low = int(pos)
        high = min(low + 1, len(values) - 1)
        return values[low] + (values[high] - values[low]) * (pos - low)
    statuses = Counter()
    errors = Counter()
    terminal_reasons = Counter()
    partial_runs = 0
    successful_durations = []
    for journal, summary in zip(journals, summaries):
        done = next((m for m in reversed(journal) if m.get('type') == 'done'), None)
        statuses[done['status'] if done else 'interrupted'] += 1
        if done and done.get('reason'): terminal_reasons[done['reason']] += 1
        if done and done['status'] != 'completed' and done.get('draft') and any(done['draft'].get('sections') or []):
            partial_runs += 1
        if done and done['status'] == 'completed' and summary['elapsed_ms'] is not None:
            successful_durations.append(summary['elapsed_ms'])
        for error in summary['errors']: errors[error.get('category', error.get('code', 'unknown'))] += 1
    def measurement(metric, allowed_layer):
        observations = []
        for summary in summaries:
            measured = [s['value'] for s in summary['samples'] if s.get('metric_id') == metric and
                        s.get('layer') in allowed_layer and s.get('status') == 'measured' and s.get('value') is not None]
            if measured: observations.append(max(measured))
        if observations:
            return {'status': 'measured', 'value': max(observations),
                    'coverage': {'observed': len(observations), 'total': len(journals)}}
        return {'status': 'missing', 'value': None, 'reason': 'no_measured_samples',
                'coverage': {'observed': 0, 'total': len(journals)}}
    successful_durations.sort()
    retries_observed = [s['retries'] for s in summaries if s['retries'] is not None]
    stages = {}
    for stage in ('outline', 'fill'):
        observed = sorted(s['stage_total_ms'][stage] for s in summaries if s['stage_total_ms'][stage] is not None)
        stages[stage] = {'observed': len(observed), 'total': len(journals),
                         'p50_ms': percentile(observed, .5), 'p95_ms': percentile(observed, .95)}
    return {'runs': len(journals), 'statuses': dict(statuses), 'partial_runs': partial_runs,
            'errors': dict(errors), 'terminal_reasons': dict(terminal_reasons),
            'duration_coverage': {'observed': len(durations), 'total': len(journals)},
            'p50_ms': percentile(durations, .5), 'p95_ms': percentile(durations, .95),
            'completed_duration_coverage': {'observed': len(successful_durations), 'total': statuses.get('completed', 0)},
            'completed_p50_ms': percentile(successful_durations, .5),
            'completed_p95_ms': percentile(successful_durations, .95),
            'stages': stages,
            'calls': sum(s['calls'] for s in summaries),
            'generate_calls': sum(s['generate_calls'] for s in summaries),
            'status_calls': sum(s['status_calls'] for s in summaries),
            'retries': sum(retries_observed),
            'retry_rate': (sum(value > 0 for value in retries_observed) / len(retries_observed)) if retries_observed else None,
            'retry_coverage': {'observed': len(retries_observed), 'total': len(journals)},
            'usage_coverage': {'observed': sum(s['usage_coverage']['observed'] for s in summaries),
                               'total': sum(s['usage_coverage']['total'] for s in summaries)},
            'ram': measurement('RAM_PEAK', {'host'}), 'vram': measurement('VRAM_PEAK', {'host'}),
            'decode_rate': measurement('TPS', {'engine'})}

