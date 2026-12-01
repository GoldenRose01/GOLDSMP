const TOKEN_KEY = 'goldsmp_token';

export function clearAllSessionData() {
  try {
    sessionStorage.clear();
  } catch {}
  try {
    localStorage.removeItem(TOKEN_KEY);
    // Remove any legacy persisted session/cache keys
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('goldsmp_')) {
        localStorage.removeItem(key);
      }
    }
  } catch {}
  try {
    if (document.cookie) {
      for (const raw of document.cookie.split(';')) {
        const eq = raw.indexOf('=');
        const name = (eq > -1 ? raw.slice(0, eq) : raw).trim();
        if (name) {
          document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
        }
      }
    }
  } catch {}
}

export function getToken(): string | null {
  try {
    // Migrate away from any legacy localStorage token so closed sessions never persist
    if (localStorage.getItem(TOKEN_KEY)) {
      localStorage.removeItem(TOKEN_KEY);
    }
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    localStorage.removeItem(TOKEN_KEY);
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch {}
}

export async function api<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache',
    ...(options.headers as Record<string, string> || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers, cache: 'no-store' });
  if (res.status === 401 && !path.includes('/auth/login')) {
    clearAllSessionData();
    window.dispatchEvent(new Event('goldsmp-unauthorized'));
    throw new Error('Sessione scaduta');
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Errore HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export function consoleWsUrl(instanceId: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = getToken() || '';
  return `${proto}//${window.location.host}/api/instances/${instanceId}/console?token=${encodeURIComponent(token)}`;
}

export function formatDuration(secs: number): string {
  if (!secs || secs < 0) return '0s';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
