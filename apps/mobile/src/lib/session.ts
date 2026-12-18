import { getString, setString } from './kv';

const KEY = 'session';

export const getToken = () => getString(KEY);
export const setToken = (token: string | null) => setString(KEY, token);
