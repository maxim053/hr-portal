export function readPublicEnv() {
  // Keep the literal property access: Next.js replaces it in the browser bundle.
  const value = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!value) throw new Error('Environment: NEXT_PUBLIC_API_URL is required.');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Environment: NEXT_PUBLIC_API_URL must be a valid HTTP(S) origin.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== value.replace(/\/$/, '')) {
    throw new Error('Environment: NEXT_PUBLIC_API_URL must be an HTTP(S) origin without a path.');
  }
  return { apiUrl: url.origin };
}
