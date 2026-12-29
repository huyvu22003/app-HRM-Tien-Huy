"use client";

import { updateEmployee, uploadEmployeeAvatar } from "./api";
import { setEmployeePhoto } from "./photo-store";

/** Profile photos are also recognition references: never shrink them to avatar size. */
export function encodeEmployeeReferencePhoto(image: HTMLImageElement): string {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!(width > 0 && height > 0)) throw new Error("Ảnh không có kích thước hợp lệ.");
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Thiết bị chưa xử lý được ảnh. Vui lòng thử lại.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

/** Do not replace the local photo or report success until a server write succeeds. */
export async function saveEmployeeReferencePhoto(id: string | number, photo: string): Promise<string> {
  let savedPhoto: string;
  try {
    savedPhoto = (await uploadEmployeeAvatar(id, photo)).url;
  } catch {
    await updateEmployee(id, { photoUrl: photo });
    savedPhoto = photo;
  }
  setEmployeePhoto(id, savedPhoto);
  return savedPhoto;
}
