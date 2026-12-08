'use client';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}

/** Login page of the last tenant used on this browser (https://host/<tenant>), else the generic /login. */
export const loginPath = () => '/' + ((typeof window !== 'undefined' && localStorage.getItem('s3_tenant')) || 'login');

async function parse(res: Response) {
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const d = (typeof data === 'object' && data) || {};
    if (res.status === 401 && typeof window !== 'undefined' && !location.pathname.startsWith('/login')) location.href = `${loginPath()}?next=${encodeURIComponent(location.pathname)}`;
    throw new ApiError(res.status, (d as { error?: string }).error || 'HTTP_ERROR', (d as { message?: string }).message || String(data).slice(0, 200), (d as { details?: unknown }).details);
  }
  return data;
}

export const api = {
  get: <T = any>(url: string, params?: Record<string, unknown>) => {
    const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString() : '';
    return fetch(`/api/${url}${qs}`, { cache: 'no-store' }).then(parse) as Promise<T>;
  },
  post: <T = any>(url: string, body?: unknown) => fetch(`/api/${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }).then(parse) as Promise<T>,
  patch: <T = any>(url: string, body?: unknown) => fetch(`/api/${url}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }).then(parse) as Promise<T>,
  put: <T = any>(url: string, body?: unknown) => fetch(`/api/${url}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }).then(parse) as Promise<T>,
  del: <T = any>(url: string) => fetch(`/api/${url}`, { method: 'DELETE' }).then(parse) as Promise<T>,
  upload: <T = any>(url: string, form: FormData) => fetch(`/api/${url}`, { method: 'POST', body: form }).then(parse) as Promise<T>,
  /** download a binary response (PDF/XLSX/CSV) */
  download: async (url: string, body?: unknown, filename?: string) => {
    const res = await fetch(`/api/${url}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    if (!res.ok) await parse(res);
    const blob = await res.blob();
    const cd = res.headers.get('content-disposition') || '';
    const name = filename || decodeURIComponent(/filename="?([^";]+)"?/.exec(cd)?.[1] || 'export');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    if (blob.type === 'application/pdf' && !body) { window.open(a.href, '_blank'); return; }
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
};
