import { BadRequestException, PipeTransform } from '@nestjs/common';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ParseUuidPipe implements PipeTransform<string, string> {
  transform(value: string) {
    if (!UUID_RE.test(value)) throw new BadRequestException('Invalid id');
    return value;
  }
}
