export async function apiFetch(path: string, init: RequestInit = {}) {
  const endpoint = `/api/backend/${path.replace(/^\//, '')}`;
  let response = await fetch(endpoint, { ...init, cache: 'no-store' });
  if (response.status !== 401) return response;
  const refreshed = await fetch('/api/auth/refresh', { method: 'POST' });
  if (!refreshed.ok) return response;
  response = await fetch(endpoint, { ...init, cache: 'no-store' });
  return response;
}
