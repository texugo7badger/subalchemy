/**
 * Log/string secret redaction.
 *
 * Applied to every log line and every error text that can reach a client or
 * an evidence file. API keys, tokens, cookies and authorization headers must
 * never survive this function, even when they arrive inside a URL query
 * string, a JSON body or a provider error message.
 */

interface Rule {
  readonly name: string;
  readonly pattern: RegExp;
  readonly replacement: string;
}

const RULES: Rule[] = [
  // Credentials embedded in a URL authority: https://user:pass@host/
  {
    name: 'url-userinfo',
    pattern: /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi,
    replacement: '$1[redacted]@',
  },
  // Query-string secrets. The param name is kept, the value is not.
  {
    name: 'query-secret',
    pattern:
      /([?&](?:api[_-]?key|apikey|api-key|key|token|access[_-]?token|refresh[_-]?token|secret|password|passwd|auth|authorization|code|cookie)=)[^&#\s'"]*/gi,
    replacement: '$1[redacted]',
  },
  // Cookie / Set-Cookie headers: the whole value is sensitive.
  {
    name: 'cookie-header',
    pattern: /((?:set-)?cookie\s*:\s*)[^\r\n]+/gi,
    replacement: '$1[redacted]',
  },
  {
    name: 'authorization-header',
    pattern: /(authorization\s*:\s*)[^\r\n]+/gi,
    replacement: '$1[redacted]',
  },
  // JSON / object-literal form: "apiKey": "sk-…", 'token': '…'
  {
    name: 'json-secret',
    pattern:
      /((["']?(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|cookie)["']?)\s*:\s*)"[^"]*"/gi,
    replacement: '$1"[redacted]"',
  },
  // key=value / key: value in free text.
  {
    name: 'kv-secret',
    pattern:
      /(\b(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|cookie)\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    replacement: '$1[redacted]',
  },
  // Bearer tokens without a label.
  {
    name: 'bearer-token',
    pattern: /\bBearer\s+[A-Za-z0-9._~+/\-=]+/gi,
    replacement: 'Bearer [redacted]',
  },
];

/** Scrub every known secret shape from a string. Idempotent. */
export function redact(input: string): string {
  let out = input;
  for (const rule of RULES) out = out.replace(rule.pattern, rule.replacement);
  return out;
}

/** Safe error text for logs and health rows. Never throws. */
export function redactError(error: unknown): string {
  const text =
    error instanceof Error
      ? error.message || error.name
      : typeof error === 'string'
        ? error
        : 'unknown error';
  return redact(text).replace(/\s+/g, ' ').trim().slice(0, 240);
}

/** Exposed for the regex contract test. */
export const REDACTION_RULES: readonly Rule[] = RULES;
