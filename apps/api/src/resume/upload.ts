import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
export const uploadOptions = {
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 4, fieldSize: 4096, parts: 5 },
};
export function requireFile(file?: Express.Multer.File) {
  if (!file?.buffer?.length) throw new BadRequestException('Нужен непустой файл в поле file.');
  if (file.buffer.length > 10 * 1024 * 1024)
    throw new PayloadTooLargeException('Файл больше 10 МБ.');
  return file;
}
