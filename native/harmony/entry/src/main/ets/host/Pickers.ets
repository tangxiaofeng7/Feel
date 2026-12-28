import { common } from '@kit.AbilityKit';
import { camera, cameraPicker } from '@kit.CameraKit';
import { picker } from '@kit.CoreFileKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { writeText } from './LibraryFiles';

/** 系统选择器。只能读到用户选中的文件，因此不需要申请权限。取消时返回空列表。 */
export async function pickImage(): Promise<string[]> {
  const options = new photoAccessHelper.PhotoSelectOptions();
  options.MIMEType = photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE;
  options.maxSelectNumber = 1;
  return (await new photoAccessHelper.PhotoViewPicker().select(options)).photoUris;
}

export async function takePhoto(context: common.Context): Promise<string[]> {
  const profile: cameraPicker.PickerProfile = { cameraPosition: camera.CameraPosition.CAMERA_POSITION_BACK };
  const photo = await cameraPicker.pick(context, [cameraPicker.PickerMediaType.PHOTO], profile);
  return photo.resultUri ? [photo.resultUri] : [];
}

export async function pickDocument(context: common.Context): Promise<string[]> {
  const options = new picker.DocumentSelectOptions();
  options.maxSelectNumber = 1;
  return new picker.DocumentViewPicker(context).select(options);
}

/** 让用户选择保存位置。返回 false 表示用户取消。 */
export async function saveDocument(context: common.Context, name: string, text: string): Promise<boolean> {
  const options = new picker.DocumentSaveOptions();
  options.newFileNames = [name];
  const destinations = await new picker.DocumentViewPicker(context).save(options);
  if (destinations.length === 0) return false;
  await writeText(destinations[0], text);
  return true;
}
