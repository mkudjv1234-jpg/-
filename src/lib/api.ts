// Session token is held strictly in JS memory (never localStorage or sessionStorage).
let memoryToken: string | null = null;

export function setSessionToken(token: string | null) {
  memoryToken = token;
}

export function getSessionToken(): string | null {
  return memoryToken;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const res = await fetch(path, { ...options, headers });
  let data: unknown = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  }
  if (!res.ok) {
    const errMsg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `تعذر إتمام الطلب (${res.status})`);
    throw new Error(errMsg);
  }
  return data as T;
}

export async function uploadMediaFile(file: File): Promise<{
  url: string;
  kind: 'image' | 'video' | 'file';
  fileName: string;
  fileSize: number;
}> {
  const form = new FormData();
  form.append('file', file);
  return apiRequest('/api/upload', { method: 'POST', body: form });
}

export async function uploadBrandLogoFile(file: File): Promise<{
  logoUrl: string;
}> {
  const form = new FormData();
  form.append('file', file);
  return apiRequest('/api/admin/upload-logo', { method: 'POST', body: form });
}

export function formatTimeArabic(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ar-SD', { hour: '2-digit', minute: '2-digit' });
}

export function formatRelativeArabic(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return 'الآن';
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `منذ ${diffHrs} س`;
  return date.toLocaleDateString('ar-SD', { month: 'short', day: 'numeric' });
}
