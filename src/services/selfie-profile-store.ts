import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { parseProfile, type SelfieProfile } from '../domain/selfie-setup';

/**
 * 내 얼굴 알려 주기에서 얻은 숫자 몇 개(직선의 기울기와 높이 등)를 폰의 앱 폴더에 둔다.
 * 사진도 얼굴 점도 담지 않고, 밖으로 보내지 않는다. 여기서 실패해도 앱은 기본 높이로 그대로 쓸 수 있어야 한다.
 */
const NAME = 'selfie-profile.json';
const saved = () => new File(Paths.document, NAME);
/** 브라우저에서 화면을 확인할 때만 쓰는 자리. */
const web = () => (globalThis as { localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void } }).localStorage;

export function loadSelfieProfile(): SelfieProfile | null {
  try {
    if (Platform.OS === 'web') { const raw = web()?.getItem(NAME); return raw ? parseProfile(JSON.parse(raw)) : null; }
    const file = saved();
    return file.exists ? parseProfile(JSON.parse(file.textSync())) : null;
  } catch (cause) {
    console.warn('could not load selfie profile', cause);
    return null;
  }
}

/** null을 주면 지운다. */
export function saveSelfieProfile(profile: SelfieProfile | null): void {
  try {
    if (Platform.OS === 'web') { if (profile) web()?.setItem(NAME, JSON.stringify(profile)); else web()?.removeItem(NAME); return; }
    const file = saved();
    if (!profile) { if (file.exists) file.delete(); return; }
    if (!file.exists) file.create();
    file.write(JSON.stringify(profile));
  } catch (cause) {
    console.warn('could not save selfie profile', cause);
  }
}
