import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

/** Where the app under test is reachable. Locally: the dev servers. In CI: the Docker stack behind Caddy. */
export const BASE = (process.env.E2E_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** Screenshots land here (uploaded as a CI artifact). */
export const OUT = resolve(process.env.E2E_OUT ?? join(import.meta.dirname, 'out'));
mkdirSync(OUT, { recursive: true });

/** A real JPEG with metadata, generated on the fly so no binary fixtures live in the repo. */
export async function makeJpeg() {
  const file = join(tmpdir(), `repairdesk-e2e-${process.pid}.jpg`);
  writeFileSync(
    file,
    await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#336699' } })
      .withMetadata({ exif: { IFD0: { Copyright: 'e2e' } } })
      .jpeg()
      .toBuffer(),
  );
  return file;
}
