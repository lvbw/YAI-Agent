import type { JsonObject } from '../types';

export function toJson(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return JSON.stringify(value);
}

export function parseJsonObject(value: unknown): JsonObject | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as JsonObject;
  return null;
}

export function parseJsonArray<T>(value: unknown): T[] | null {
  return Array.isArray(value) ? (value as T[]) : null;
}

export function parseVector(value: unknown): number[] | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map((item) => Number(item));
  if (typeof value === 'string') {
    const inner = value.trim().replace(/^\[/, '').replace(/\]$/, '');
    if (!inner) return [];
    return inner.split(',').map((part) => Number(part.trim()));
  }
  return null;
}

export function formatVector(embedding: number[]): string {
  return `[${embedding.map((item) => (Number.isFinite(item) ? item : 0)).join(',')}]`;
}
