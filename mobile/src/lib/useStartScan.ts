import { router } from 'expo-router';
import { useState } from 'react';

import { copy } from '@/copy';
import { startScan } from '@/state/scans';

import { NoCameraAccess, pickPhoto, type PickedPhoto } from './pickPhoto';

/** Take or choose a photo, start the scan and open its results. `notice` says why it couldn't. */
export function useStartScan(replace = false) {
  const [notice, setNotice] = useState<string | null>(null);

  async function start(kind: PickedPhoto['kind']) {
    setNotice(null);
    try {
      const photo = await pickPhoto(kind);
      if (!photo) return;
      const href = `/scan/${startScan(photo)}` as const;
      if (replace) router.replace(href);
      else router.push(href);
    } catch (e) {
      setNotice(e instanceof NoCameraAccess ? copy.home.noCamera : copy.home.badPhoto);
    }
  }
  return { start, notice };
}
