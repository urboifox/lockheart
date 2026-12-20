import { Directory, File, Paths } from 'expo-file-system';
import { API_URL } from './config';
import { getToken } from './session';

/** Voice messages on the phone: fetched as soon as they arrive, so playing one never has to wait. */
const folder = () => new Directory(Paths.document, 'voice');
const fileOf = (id: string) => new File(folder(), `${id}.m4a`);
const onTheWay = new Map<string, Promise<string>>();

function ready() {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}

/** Where it is, if it's on the phone already. */
export function voiceOnPhone(id: string): string | null {
  const file = fileOf(id);
  return file.exists ? file.uri : null;
}

/** Your own recording, kept under its message's name instead of being downloaded again some day. */
export async function keepVoice(id: string, uri: string): Promise<void> {
  ready();
  const file = fileOf(id);
  if (!file.exists) await new File(uri).copy(file);
}

/** Fetches it once, however many ask for it. */
export function fetchVoice(id: string): Promise<string> {
  const here = voiceOnPhone(id);
  if (here) return Promise.resolve(here);
  const coming = onTheWay.get(id);
  if (coming) return coming;
  const load = (async () => {
    ready();
    // Under another name until it's complete, so half a file is never played.
    const part = new File(folder(), `${id}.part`);
    const token = (await getToken()) ?? '';
    await File.downloadFileAsync(`${API_URL}/messages/${id}/voice`, part, {
      headers: { Authorization: `Bearer ${token}` },
      idempotent: true,
    });
    await part.move(fileOf(id));
    return fileOf(id).uri;
  })().finally(() => onTheWay.delete(id));
  onTheWay.set(id, load);
  return load;
}

/** Signing out or leaving the couple: forget them. */
export function clearVoices() {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {
    // Nothing there.
  }
}
