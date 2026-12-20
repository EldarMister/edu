// PWA <input type="file" accept="image/…,application/pdf">: on a phone the browser offers to take a photo, to pick one
// from the gallery or to pick a file. The app asks the same before it opens the camera, the gallery or the files.
import { ActionSheetIOS, Linking, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Alert } from '@/components/typography';
import { translate } from '@/lib/i18n';
import { useLocale } from '@/store/locale';

export type FileSource = 'camera' | 'photos' | 'files';
export type PickedPhoto = { uri: string; name: string; mimeType?: string | null; size?: number | null };

const SOURCES: Array<[FileSource, string]> = [['camera', 'Сфотографировать'], ['photos', 'Выбрать фото'], ['files', 'Выбрать файл']];

/** Where the file comes from; null when the choice is dismissed. */
export function chooseFileSource(title: string): Promise<FileSource | null> {
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      const locale = useLocale.getState().locale;
      ActionSheetIOS.showActionSheetWithOptions({
        title: translate(title, locale),
        options: [...SOURCES.map(([, label]) => translate(label, locale)), translate('Отмена', locale)],
        cancelButtonIndex: SOURCES.length,
      }, (index) => resolve(SOURCES[index]?.[0] ?? null));
      return;
    }
    Alert.alert(title, undefined, SOURCES.map(([source, text]) => ({ text, onPress: () => resolve(source) })),
      { cancelable: true, onDismiss: () => resolve(null) });
  });
}

/** A camera or gallery image under a name the server reads by its extension (JPEG, or PNG when it is one). */
export function photoFileName(fileName: string | null | undefined, mimeType: string | null | undefined, at: number, index = 0) {
  if (fileName && /\.(jpe?g|png)$/i.test(fileName)) return fileName;
  return `photo-${at}${index ? `-${index + 1}` : ''}.${mimeType === 'image/png' ? 'png' : 'jpg'}`;
}

/** Takes a photo or picks up to `limit` images; [] when cancelled. Throws when the camera is not allowed. */
export async function pickPhotos(source: Exclude<FileSource, 'files'>, limit = 1): Promise<PickedPhoto[]> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 0.85,
    // iOS: HEIC photos come as JPEG, which the server reads.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  };
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Нет доступа к камере', 'Разрешите EDU POS доступ к камере в настройках телефона.', [
        { text: 'Отмена', style: 'cancel' },
        ...(permission.canAskAgain ? [] : [{ text: 'Открыть настройки', onPress: () => { void Linking.openSettings(); } }]),
      ]);
      return [];
    }
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    result = await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: limit > 1, selectionLimit: limit });
  }
  if (result.canceled) return [];
  const at = Date.now();
  return result.assets.slice(0, limit).map((asset, index) => ({
    uri: asset.uri,
    name: photoFileName(asset.fileName, asset.mimeType, at, index),
    mimeType: asset.mimeType === 'image/png' ? 'image/png' : 'image/jpeg',
    size: asset.fileSize ?? null,
  }));
}
