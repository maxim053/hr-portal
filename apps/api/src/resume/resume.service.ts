import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { extname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { inflateRawSync } from 'node:zlib';
import { CandidatesService } from '../candidates/candidates.service';
import { UserRole } from '../users/user-role.enum';
import { parseResume } from './resume.parser';
import { requireFile } from './upload';
import { Transform } from 'class-transformer';
import { IsBoolean, IsString, Length, ValidateIf } from 'class-validator';
import { optional, trim } from '../dictionaries/dto/pagination.dto';
export class ResumeOptions {
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  apply = false;
  @ValidateIf(optional) @Transform(trim) @IsString() @Length(1, 255) full_name?: string;
}
function validateDocx(data: Buffer) {
  // Read central-directory size metadata before decompression; ZIP64/encrypted archives are rejected.
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--)
    if (data.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new BadRequestException('Повреждён DOCX.');
  const count = data.readUInt16LE(end + 10);
  let offset = data.readUInt32LE(end + 16),
    size = 0,
    document = false;
  if (count > 2000 || count === 65535) throw new BadRequestException('Слишком сложный DOCX.');
  for (let i = 0; i < count; i++) {
    if (offset + 46 > data.length || data.readUInt32LE(offset) !== 0x02014b50)
      throw new BadRequestException('Повреждён DOCX.');
    if (data.readUInt16LE(offset + 8) & 1)
      throw new BadRequestException('Зашифрованный DOCX не поддерживается.');
    const unpacked = data.readUInt32LE(offset + 24);
    size += unpacked;
    if (size > 30 * 1024 * 1024) throw new BadRequestException('Распакованный DOCX больше 30 МБ.');
    const packed = data.readUInt32LE(offset + 20);
    const local = data.readUInt32LE(offset + 42);
    if (local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50)
      throw new BadRequestException('Повреждён DOCX.');
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
    if (start + packed > data.length) throw new BadRequestException('Повреждён DOCX.');
    const method = data.readUInt16LE(offset + 10);
    try {
      const compressed = data.subarray(start, start + packed);
      const content =
        method === 0
          ? compressed
          : method === 8
            ? inflateRawSync(compressed, { maxOutputLength: Math.max(1, unpacked) })
            : null;
      if (!content || content.length !== unpacked) throw new Error('size mismatch');
    } catch {
      throw new BadRequestException('Повреждён DOCX или некорректный распакованный размер.');
    }
    const nameLen = data.readUInt16LE(offset + 28);
    const name = data.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    if (name === 'word/document.xml') document = true;
    offset += 46 + nameLen + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32);
  }
  if (!document || size > 30 * 1024 * 1024)
    throw new BadRequestException('Не DOCX или распакованный размер больше 30 МБ.');
}
@Injectable()
export class ResumeService {
  private active = 0;
  constructor(private readonly candidates: CandidatesService) {}
  private async extract(file: Express.Multer.File) {
    requireFile(file);
    const ext = extname(file.originalname).toLowerCase();
    const kind =
      ext === '.pdf' && file.buffer.subarray(0, 5).toString() === '%PDF-'
        ? 'pdf'
        : ext === '.docx' && file.buffer.subarray(0, 2).toString() === 'PK'
          ? 'docx'
          : null;
    if (!kind)
      throw new BadRequestException('Поддерживаются только PDF и DOCX с корректным содержимым.');
    if (kind === 'docx') validateDocx(file.buffer);
    if (this.active >= 2)
      throw new ServiceUnavailableException('Парсер занят, повторите запрос позже.');
    this.active++;
    try {
      const extension = extname(__filename);
      return await new Promise<string>((resolve, reject) => {
        const worker = new Worker(join(__dirname, `extract.worker${extension}`), {
          workerData: { kind, buffer: file.buffer },
          resourceLimits: { maxOldGenerationSizeMb: 256 },
          ...(extension === '.ts' ? { execArgv: ['-r', 'ts-node/register'] } : {}),
        });
        const timer = setTimeout(() => {
          void worker.terminate();
          reject(new UnprocessableEntityException('Превышено время разбора резюме.'));
        }, 15000);
        worker.once('message', (r: { text?: string; error?: boolean }) => {
          clearTimeout(timer);
          void worker.terminate();
          if (r.error)
            reject(
              new UnprocessableEntityException(
                'Не удалось извлечь текст: повреждённый/защищённый документ или превышен лимит.',
              ),
            );
          else resolve(r.text ?? '');
        });
        worker.once('error', () => {
          clearTimeout(timer);
          reject(new UnprocessableEntityException('Ошибка извлечения текста.'));
        });
        worker.once('exit', (code) => {
          clearTimeout(timer);
          if (code !== 0) reject(new UnprocessableEntityException('Разбор документа прерван.'));
        });
      });
    } finally {
      this.active--;
    }
  }
  async process(file: Express.Multer.File, options: ResumeOptions, role: UserRole, id?: string) {
    if (id) await this.candidates.get(id, role);
    const resume_text = await this.extract(file);
    const result = parseResume(resume_text);
    if (!options.apply) return { ...result, resume_text, applied: false };
    if (!resume_text)
      throw new UnprocessableEntityException({
        ...result,
        message: 'Нет текста. OCR в MVP не поддерживается.',
      });
    const fields = {
      ...result.parsed,
      ...(options.full_name ? { full_name: options.full_name } : {}),
      resume_text,
    };
    if (!id && !fields.full_name)
      throw new UnprocessableEntityException({
        ...result,
        message: 'Не распознано ФИО. Передайте full_name после проверки.',
      });
    const candidate = id
      ? await this.candidates.update(id, fields, role)
      : await this.candidates.create({ ...fields, full_name: fields.full_name! }, role);
    return { ...candidate, ...result, applied: true };
  }
}
