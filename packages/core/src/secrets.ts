const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'x-proxybro-key',
  'x-csrf-token',
  'x-xsrf-token'
]);

const SENSITIVE_KEY_PATTERN = /(?:^|[_-])(token|secret|password|passwd|apikey|api_key|authorization|cookie|credential|session)(?:$|[_-])/i;

export function isSensitiveHeader(headerName: string): boolean {
  const lower = headerName.trim().toLowerCase();
  if (SENSITIVE_HEADER_NAMES.has(lower)) return true;
  return SENSITIVE_KEY_PATTERN.test(lower);
}

export function isSensitiveFieldName(fieldName: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(fieldName.trim());
}

export function maskSecretValue(value: string): string {
  if (value.length <= 6) return '••••••';
  return `${value.slice(0, 3)}••••••${value.slice(-2)}`;
}
