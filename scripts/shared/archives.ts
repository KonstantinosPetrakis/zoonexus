import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

export interface ArchiveFileInput {
  sourcePath: string;
  archiveName: string;
  unixMode: number;
}

export interface PreparedZipEntry {
  archiveName: string;
  unixMode: number;
  crc32: number;
  uncompressedSize: number;
  compressedSize: number;
  dosTime: number;
  dosDate: number;
  compressedPath: string;
}

const MAX_UINT32 = 0xffffffff;
const CRC32_TABLE = buildCrc32Table();

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

function updateCrc32(crc: number, chunk: Buffer): number {
  let next = crc ^ 0xffffffff;
  for (let i = 0; i < chunk.length; i++) {
    next = CRC32_TABLE[(next ^ chunk[i]!) & 0xff]! ^ (next >>> 8);
  }
  return (next ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  return {
    dosTime: (hours << 11) | (minutes << 5) | seconds,
    dosDate: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function buildZipLocalHeader(entry: PreparedZipEntry, nameBuf: Buffer): Buffer {
  const header = Buffer.alloc(30 + nameBuf.length);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0x0800, 6);
  header.writeUInt16LE(8, 8);
  header.writeUInt16LE(entry.dosTime, 10);
  header.writeUInt16LE(entry.dosDate, 12);
  header.writeUInt32LE(entry.crc32, 14);
  header.writeUInt32LE(entry.compressedSize, 18);
  header.writeUInt32LE(entry.uncompressedSize, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  header.writeUInt16LE(0, 28);
  nameBuf.copy(header, 30);
  return header;
}

function buildZipCentralHeader(
  entry: PreparedZipEntry,
  nameBuf: Buffer,
  localHeaderOffset: number
): Buffer {
  const header = Buffer.alloc(46 + nameBuf.length);
  const unixAttr = ((0o100000 | (entry.unixMode & 0o7777)) << 16) >>> 0;
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE((3 << 8) | 20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(8, 10);
  header.writeUInt16LE(entry.dosTime, 12);
  header.writeUInt16LE(entry.dosDate, 14);
  header.writeUInt32LE(entry.crc32, 16);
  header.writeUInt32LE(entry.compressedSize, 20);
  header.writeUInt32LE(entry.uncompressedSize, 24);
  header.writeUInt16LE(nameBuf.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(unixAttr, 38);
  header.writeUInt32LE(localHeaderOffset, 42);
  nameBuf.copy(header, 46);
  return header;
}

function buildZipEocd(entryCount: number, centralDirSize: number, centralDirOffset: number): Buffer {
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entryCount, 8);
  eocd.writeUInt16LE(entryCount, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(centralDirOffset, 16);
  eocd.writeUInt16LE(0, 20);
  return eocd;
}

async function writeAll(handle: fs.promises.FileHandle, buf: Buffer): Promise<void> {
  let pos = 0;
  while (pos < buf.length) {
    const { bytesWritten } = await handle.write(buf, pos, buf.length - pos);
    pos += bytesWritten;
  }
}

async function copyFileIntoHandle(
  handle: fs.promises.FileHandle,
  sourcePath: string
): Promise<number> {
  const srcHandle = await fs.promises.open(sourcePath, 'r');
  const buf = Buffer.allocUnsafe(256 * 1024);
  let total = 0;
  try {
    while (true) {
      const { bytesRead } = await srcHandle.read(buf, 0, buf.length, null);
      if (bytesRead === 0) break;
      await writeAll(handle, buf.subarray(0, bytesRead));
      total += bytesRead;
    }
  } finally {
    await srcHandle.close();
  }
  return total;
}

export async function prepareZipEntry(
  input: ArchiveFileInput,
  tempDir: string
): Promise<PreparedZipEntry> {
  const stat = fs.statSync(input.sourcePath);
  if (stat.size >= MAX_UINT32) {
    throw new Error(`File "${input.archiveName}" exceeds standard 4 GiB ZIP entry limit.`);
  }

  fs.mkdirSync(tempDir, { recursive: true });
  const safeName = input.archiveName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const compressedPath = path.join(tempDir, `${safeName}.${process.hrtime.bigint()}.deflate`);

  let crc = 0;
  const crcPassThrough = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      crc = updateCrc32(crc, chunk);
      callback(null, chunk);
    },
  });

  await pipeline(
    fs.createReadStream(input.sourcePath),
    crcPassThrough,
    zlib.createDeflateRaw({ level: 6 }),
    fs.createWriteStream(compressedPath)
  );

  const compressedSize = fs.statSync(compressedPath).size;
  if (compressedSize >= MAX_UINT32) {
    throw new Error(`Compressed "${input.archiveName}" exceeds standard 4 GiB ZIP limit.`);
  }

  const { dosTime, dosDate } = toDosTimeDate(stat.mtime);
  return {
    archiveName: input.archiveName,
    unixMode: input.unixMode,
    crc32: crc,
    uncompressedSize: stat.size,
    compressedSize,
    dosTime,
    dosDate,
    compressedPath,
  };
}

export async function writeZipArchive(
  outputZipPath: string,
  entries: readonly PreparedZipEntry[]
): Promise<void> {
  const handle = await fs.promises.open(outputZipPath, 'w');
  const centralHeaders: Buffer[] = [];
  let offset = 0;

  try {
    for (const entry of entries) {
      if (offset >= MAX_UINT32) {
        throw new Error(`ZIP archive "${path.basename(outputZipPath)}" exceeds 4 GiB offset limit.`);
      }
      const nameBuf = Buffer.from(entry.archiveName, 'utf8');
      const localHeader = buildZipLocalHeader(entry, nameBuf);
      centralHeaders.push(buildZipCentralHeader(entry, nameBuf, offset));

      await writeAll(handle, localHeader);
      offset += localHeader.length;

      const written = await copyFileIntoHandle(handle, entry.compressedPath);
      offset += written;
    }

    const centralDir = Buffer.concat(centralHeaders);
    const eocd = buildZipEocd(entries.length, centralDir.length, offset);
    await writeAll(handle, centralDir);
    await writeAll(handle, eocd);
  } finally {
    await handle.close();
  }
}

function buildTarHeader(name: string, size: number, unixMode: number, mtimeSec: number): Buffer {
  const nameBytes = Buffer.byteLength(name, 'utf8');
  if (nameBytes > 100) {
    throw new Error(`TAR entry name exceeds 100 bytes: ${name}`);
  }

  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write(`${(unixMode & 0o7777).toString(8).padStart(7, '0')}\0`, 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write(`${mtimeSec.toString(8).padStart(11, '0')}\0`, 136, 12, 'ascii');
  header.fill(0x20, 148, 156);
  header.write('0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');

  let checksum = 0;
  for (let i = 0; i < 512; i++) {
    checksum += header[i]!;
  }
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

async function* generateTarChunks(entries: readonly ArchiveFileInput[]): AsyncGenerator<Buffer> {
  const chunkBuf = Buffer.allocUnsafe(256 * 1024);

  for (const entry of entries) {
    const stat = fs.statSync(entry.sourcePath);
    yield buildTarHeader(
      entry.archiveName,
      stat.size,
      entry.unixMode,
      Math.floor(stat.mtimeMs / 1000)
    );

    const handle = await fs.promises.open(entry.sourcePath, 'r');
    try {
      while (true) {
        const { bytesRead } = await handle.read(chunkBuf, 0, chunkBuf.length, null);
        if (bytesRead === 0) break;
        yield Buffer.from(chunkBuf.subarray(0, bytesRead));
      }
    } finally {
      await handle.close();
    }

    const remainder = stat.size % 512;
    if (remainder !== 0) {
      yield Buffer.alloc(512 - remainder);
    }
  }

  yield Buffer.alloc(1024);
}

export async function writeTarGzArchive(
  outputTarGzPath: string,
  entries: readonly ArchiveFileInput[]
): Promise<void> {
  await pipeline(
    Readable.from(generateTarChunks(entries)),
    zlib.createGzip({ level: 6 }),
    fs.createWriteStream(outputTarGzPath)
  );
}

function collectDirectoryFiles(rootDir: string, currentDir: string = rootDir): ArchiveFileInput[] {
  const entries: ArchiveFileInput[] = [];
  const items = fs.readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));

  for (const item of items) {
    const fullPath = path.join(currentDir, item.name);
    if (item.isDirectory()) {
      entries.push(...collectDirectoryFiles(rootDir, fullPath));
      continue;
    }
    if (item.isFile()) {
      const archiveName = path.relative(rootDir, fullPath).split(path.sep).join('/');
      entries.push({ sourcePath: fullPath, archiveName, unixMode: 0o644 });
    }
  }

  return entries;
}

export async function zipDirectory(sourceDir: string, outputZipPath: string): Promise<void> {
  const files = collectDirectoryFiles(sourceDir);
  const tempDir = path.resolve(process.cwd(), '.tmp', `zip-dir-${process.hrtime.bigint()}`);

  try {
    const prepared: PreparedZipEntry[] = [];
    for (const file of files) {
      prepared.push(await prepareZipEntry(file, tempDir));
    }
    await writeZipArchive(outputZipPath, prepared);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
