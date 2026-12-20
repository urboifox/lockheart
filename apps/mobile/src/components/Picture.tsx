import { Image, type ImageProps } from 'expo-image';
import { useEffect, useState } from 'react';
import { fetchPicture, pictureOnPhone, type Picture as Which } from '../lib/pictures';

/** Where a picture of yours is on the phone; null while it's on its way. */
export function usePicture({ of, id, size, version }: Which, wanted = true): string | null {
  const name = `${of}/${id}/${size}/${version ?? ''}`;
  const look = () => ({ name, uri: wanted ? pictureOnPhone({ of, id, size, version }) : null });
  const [found, setFound] = useState(look);
  // Another picture in the same place: never the old one for a moment.
  if (found.name !== name) setFound(look());
  const { uri } = found;
  useEffect(() => {
    if (uri || !wanted) return;
    let gone = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const load = () =>
      fetchPicture({ of, id, size, version }).then(
        (there) => {
          if (!gone) setFound({ name, uri: there });
        },
        () => {
          // No connection for a moment, or the key is still on its way.
          if (!gone && tries < 5) again = setTimeout(load, 1500 * 2 ** tries++);
        },
      );
    void load();
    return () => {
      gone = true;
      clearTimeout(again);
    };
  }, [uri, wanted, name, of, id, size, version]);
  return uri;
}

type Props = Omit<ImageProps, 'source' | 'placeholder'> & Which & { /** One that's on this phone already. */ localUri?: string };

/** A picture of the two of you. The full one shows its small version until it's there. */
export function Picture({ of, id, size, version, localUri, ...rest }: Props) {
  const uri = usePicture({ of, id, size, version }, !localUri);
  const small = usePicture({ of, id, size: 'thumb', version }, size === 'image' && !localUri);
  const source = localUri ?? uri;
  return <Image {...rest} source={source ? { uri: source } : null} placeholder={size === 'image' && small ? { uri: small } : null} />;
}
