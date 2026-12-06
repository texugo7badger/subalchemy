/**
 * Structured JSON-lines logger.
 *
 * One JSON object per line on stdout (errors also flush there so container
 * log collectors see a single stream). Secrets are redacted by key name
 * before serialization — API keys, tokens, cookies and authorization headers
 * must never reach disk or a log aggregator.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';
export type LogFields = Record<string, unknown>;
import { redact } from '../security/redact';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const SECRET_KEY_RE = /api.?key|authorization|cookie|token|secret/i;
const MAX_DEPTH = 4;

function redactValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return redact(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY_RE.test(key) ? '[redacted]' : redactValue(item, depth + 1);
  }
  return out;
}

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

export function createLogger(level: LogLevel, base: LogFields = {}): Logger {
  const threshold = LEVEL_WEIGHT[level];

  const emit = (entryLevel: Exclude<LogLevel, 'silent'>, message: string, fields?: LogFields): void => {
    if (LEVEL_WEIGHT[entryLevel] < threshold) return;
    const record: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level: entryLevel,
      msg: redact(message),
      ...redactValue({ ...base, ...fields }, 0) as Record<string, unknown>,
    };
    process.stdout.write(`${JSON.stringify(record)}\n`);
  };

  const make = (fields: LogFields): Logger => ({
    debug: (message, extra) => emit('debug', message, { ...fields, ...extra }),
    info: (message, extra) => emit('info', message, { ...fields, ...extra }),
    warn: (message, extra) => emit('warn', message, { ...fields, ...extra }),
    error: (message, extra) => emit('error', message, { ...fields, ...extra }),
    child: (extra) => make({ ...fields, ...extra }),
  });

  return make(base);
}

/** Build a child logger bound to one request id. */
export function requestLogger(logger: Logger, requestId: string): Logger {
  return logger.child({ requestId });
}
