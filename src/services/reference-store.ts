import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { fileNameOf, packReferences, unpackReferences } from '../domain/saved-references';
import type { Photo } from '../domain/session';

/** 고른 레퍼런스를 폰의 앱 폴더에 복사해 둔다. 밖으로 보내지 않는다. 여기서 실패해도 앱은 그대로 쓸 수 있어야 한다. */
const LIST = 'references.json';
const folder = () => new Directory(Paths.document, 'references');

export function loadReferences(): { photos: Photo[]; activeId: string | null } {
  const nothing = { photos: [], activeId: null };
  if (Platform.OS === 'web') return nothing;
  try {
    const list = new File(folder(), LIST);
    if (!list.exists) return nothing;
    return unpackReferences(JSON.parse(list.textSync()), (name) => {
      const file = new File(folder(), name);
      return file.exists ? file.uri : null;
    });
  } catch (cause) {
    console.warn('could not load references', cause);
    return nothing;
  }
}

let queue: Promise<void> = Promise.resolve();

/** 지금 목록을 적어 두고, 목록에 없는 파일은 지운다. 연달아 불러도 차례대로 한다. */
export function saveReferences(photos: readonly Photo[], activeId: string | null): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  queue = queue.then(async () => {
    try {
      const directory = folder();
      if (!directory.exists) directory.create({ intermediates: true });
      const { saved, files } = packReferences(photos, activeId);
      for (const uri of files) {
        const kept = new File(directory, fileNameOf(uri));
        if (!kept.exists) await new File(uri).copy(kept);
      }
      const list = new File(directory, LIST);
      if (!list.exists) list.create();
      await list.write(JSON.stringify(saved));
      const wanted = new Set([LIST, ...files.map(fileNameOf)]);
      for (const item of directory.list()) if (item instanceof File && !wanted.has(item.name)) item.delete();
    } catch (cause) {
      console.warn('could not save references', cause);
    }
  });
  return queue;
}
