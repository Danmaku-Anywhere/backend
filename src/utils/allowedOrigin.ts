const WILDCARD_PREFIX = 'https://*.'
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

// Only a leading `https://*.` is a wildcard, and it matches exactly one DNS
// label. Better Auth reads the same pattern as any number of labels.
export function isAllowedOrigin(origin: string, allowed: string): boolean {
  if (!allowed.startsWith(WILDCARD_PREFIX)) {
    return origin === allowed
  }
  const suffix = `.${allowed.slice(WILDCARD_PREFIX.length)}`
  if (!origin.startsWith('https://') || !origin.endsWith(suffix)) {
    return false
  }
  const label = origin.slice('https://'.length, -suffix.length)
  return DNS_LABEL.test(label)
}
