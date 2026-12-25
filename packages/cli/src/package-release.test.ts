import { expect, test } from 'bun:test';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = join(import.meta.dir, '..');
const platforms = [
  'darwin-arm64',
  'darwin-x64',
  'linux-arm64',
  'linux-x64',
  'linux-arm64-musl',
  'linux-x64-musl',
  'windows-x64.exe',
];

test('checksums.txt lists bare file names', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bloque-release-'));
  try {
    cpSync(join(cli, 'scripts'), join(dir, 'scripts'), { recursive: true });
    cpSync(join(cli, 'package.json'), join(dir, 'package.json'));
    mkdirSync(join(dir, 'dist/bin'), { recursive: true });
    for (const platform of platforms) {
      writeFileSync(join(dir, `dist/bin/bloque-${platform}`), platform);
    }

    await Bun.$`${process.execPath} scripts/package-release.ts`
      .cwd(dir)
      .quiet();

    const lines = readFileSync(join(dir, 'dist/release/checksums.txt'), 'utf8')
      .trim()
      .split('\n');
    expect(lines).toHaveLength(platforms.length);
    for (const line of lines) {
      expect(line).toMatch(/^[0-9a-f]{64} {2}bloque-[^/]+\.(tar\.gz|zip)$/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
