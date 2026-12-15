import type {GenerationRequest, Material, OutlineItem, DraftResult, AIProvider} from '@alabuga/ai';
import type {AFDocument, Section} from '@alabuga/framework/schema';

export const VERSION = '1.0' as const;

export type Ref = {id: string; version: number};
export type HashRef = Ref & {sha256: string};
export type BlobRef = {path: string; sha256: string; media_type: string};
export type Profile = 'document_staged' | 'fragment_direct' | 'outline_only' | 'fill_snapshot';
export type Phase = 'outline' | 'fill';
export type Stage = Phase | 'connection' | 'check';
export type Terminal = 'completed' | 'failed' | 'cancelled' | 'infra' | 'preview' | 'first_stopped';
export type Position = {stage: Phase; section_index: number | null; attempt: number};
export type Messages = {system: string; user: string};
export type Arguments = Messages & {format: Record<string, unknown>};
export type Route = {provider_id: string; configuration_ref: HashRef | null;
  hardware_ref: HashRef | null; transport_ref: HashRef | null};
export type VerifiedState = {type: 'full_outline' | 'fill_snapshot'; title: string;
  outline: OutlineItem[]; only: number | null; prefix_sections: Section[]; origin: string};

type Message<T extends string> = {v: typeof VERSION; type: T; run_id: string};
export type Start = Message<'start'> & {mode: 'execute' | 'preview' | 'replay'; profile: Profile;
  request: GenerationRequest; materials: Material[]; verified_state: VerifiedState | null;
  routing: Record<Phase, Route>; prompt_profile_ref: HashRef;
  deadlines: {call_ms: number; run_ms: number | null}; history?: History;
  policy?: 'automatic' | 'first'; preview_target?: Position};
export type Catalog = Message<'start'> & {mode: 'catalog'};
export type Cancel = Message<'cancel'> & {reason: string};
export type Call = Message<'call'> & {
  call_id: string; op: 'status' | 'generate'; stage: Phase | 'connection';
  route_phase: Phase; section_index: number | null; attempt: number; started_at: string;
  offset_ms: number; route: Route; arguments: Arguments | null;
  context: {request: Pick<GenerationRequest, 'prompt' | 'audience' | 'sources'>; prompt_profile_ref: HashRef} | null;
};
export type ProviderError = {category: 'transport' | 'busy' | 'context' | 'timeout' | 'truncation' |
  'json' | 'schema' | 'compile' | 'content' | 'oom' | 'cancelled' | 'infra';
  message: string; retry_triggered: boolean | null; engine_code: string | null; evidence_ref: BlobRef | null};
export type MeasurementStatus = 'measured' | 'unsupported' | 'not_applicable' | 'missing';
export type RawAvailability = 'available' | 'parsed_only' | 'unavailable' | 'unknown' | 'not_applicable';
export type Validation = {status: MeasurementStatus; value: boolean | null; reason: string | null};
export type TelemetrySample = {run_id: string; call_id: string | null; stage: Stage | 'run';
  layer: 'client' | 'engine' | 'host'; hardware_ref: HashRef; metric_id: string;
  status: MeasurementStatus; value: number | null; reason: string | null; unit: string;
  scope: 'request' | 'process_tree' | 'device' | 'host'; device_id: string | null; relative_ms: number;
  clock_id: string; method: string; raw_ref: BlobRef | null;
  correlation: {method: string; uncertainty_ms: number} | null};
export type Result = Message<'result'> & {call_id: string; effective_prompt: Messages | null;
  raw_availability: RawAvailability; raw_response?: string; telemetry?: TelemetrySample[];
  wire_request?: unknown; http_status?: number | null; http_response?: string; finish_reason?: string | null;
  usage?: unknown; requested_parameters?: unknown; effective_parameters?: unknown; residency_state?: string}
  & ({outcome: 'ok'; payload: unknown} | {outcome: 'error'; error: ProviderError});
export type StatusPayload = Awaited<ReturnType<AIProvider['status']>>;
export type CallRecord = {call: Call; result: Result; sha256: string};
export type History = {environment_digest: string; context_digest: string;
  records: CallRecord[]; effective_requests: (Messages | null)[]};
export type Trace = Message<'trace'> & {event_index: number; event: 'environment' | 'snapshot' | 'compiled' |
  'stage_start' | 'stage_end' | 'model_result' | 'preview'; timestamp: string; offset_ms: number;
  call_id: string | null; stage: Stage | null; section_index: number | null;
  attempt: number | null; data: unknown};
export type TracePosition = Pick<Trace, 'stage' | 'section_index' | 'call_id' | 'attempt'>;
export type Timing = {stage: Stage; section_index: number | null; start_ms: number; end_ms: number;
  status: 'completed' | 'failed' | 'cancelled' | 'preview' | 'interrupted'};
export type Done = Message<'done'> & {status: Terminal; reason: string | null; started_at: string;
  elapsed_ms: number; retries: number; stage_timings: Timing[]; draft: DraftResult | null;
  document: AFDocument | null; document_issues: string[]; preview: Call | null};
export type Problem = Omit<Message<'error'>, 'run_id'> & {run_id: string | null; call_id: string | null;
  code: string; message: string};
export type Output = Call | Trace | Done | Problem;
