import { useProfileValue, writeProfile } from '../profilePreferences';

const key = 'manga-reader:server-library-enabled';

export function useServerLibraryEnabled() {
  return useProfileValue<boolean>(key, true) !== false;
}

export function setServerLibraryEnabled(enabled: boolean) {
  writeProfile(key, enabled);
}
