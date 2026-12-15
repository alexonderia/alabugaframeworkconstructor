import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import type {ValidateFunction} from 'ajv';

const base = 'https://alabuga.local/llm-evaluation/';
const ajv = new Ajv2020({allErrors: true, strict: false, ownProperties: true});
ajv.addFormat('date-time', (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) &&
    date.toISOString() === (value.length === 20 ? value.replace('Z', '.000Z') : value);
});

export const schemaFiles = ['dataset', 'configurations', 'artifacts', 'bridge'] as const;
type SchemaFile = typeof schemaFiles[number];

for (const name of schemaFiles) {
  ajv.addSchema(JSON.parse(readFileSync(new URL('../schemas/' + name + '.schema.json', import.meta.url), 'utf8')));
}

export function validate(file: SchemaFile, entity: string): ValidateFunction {
  const validator = ajv.getSchema(base + file + '.schema.json#/$defs/' + entity);
  if (!validator) throw new Error('Unknown schema: ' + file + '/' + entity);
  return validator;
}

export function assertSchema<T>(file: SchemaFile, entity: string, data: unknown): asserts data is T {
  const validator = validate(file, entity);
  if (!validator(data)) {
    const errors = validator.errors?.slice(0, 5).map(e => (e.instancePath || '/') + ' ' + e.message);
    throw new Error(entity + ': ' + errors?.join(', '));
  }
}

export function modelValidator(format: Record<string, unknown>): ValidateFunction {
  // Each format is emitted by the core. A fresh registry avoids collisions on dynamic schema IDs.
  return new Ajv2020({strict: false, ownProperties: true}).compile(format);
}

export function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

// RFC 8785 ordering uses UTF-16 code units. JS also supplies its primitive encoding.
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value === 'string' && !/\p{Surrogate}/u.test(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + Array.from(value, canonicalJson).join(',') + ']';
  if (value && typeof value === 'object' &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return '{' + Object.entries(value).sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1)
      .map(([key, item]) => canonicalJson(key) + ':' + canonicalJson(item)).join(',') + '}';
  }
  throw new Error('Value is outside the canonical JSON domain');
}

export const hashJson = (value: unknown) => sha256(canonicalJson(value));
