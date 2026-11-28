const DNS_LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// A `*` in an allowed origin stands for exactly one DNS label, so
// `https://*.example.com` never matches `https://a.b.example.com`.
export function isAllowedOrigin(origin: string, allowed: string): boolean {
  if (!allowed.includes('*')) {
    return origin === allowed
  }
  const pattern = allowed.split('*').map(escapeRegExp).join(DNS_LABEL)
  return new RegExp(`^${pattern}$`).test(origin)
}
