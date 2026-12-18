import { useEffect, useState } from 'react';
import { getToken } from './session';

/** The Authorization header for image requests (images are never public). */
export function useAuthHeader(): Record<string, string> | null {
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    void getToken().then((t) => setHeaders(t ? { Authorization: `Bearer ${t}` } : {}));
  }, []);
  return headers;
}
