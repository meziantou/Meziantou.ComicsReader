import type { BookResponse, LocalBook } from '../types';
import { generateId } from '../utils/strings';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const EOCD_SIZE = 22;
const CENTRAL_DIRECTORY_HEADER_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const MAX_COMMENT_SIZE = 0xffff;

const COMPRESSION_STORED = 0;
const COMPRESSION_DEFLATE = 8;

const ENCRYPTED_FLAG = 0x1;

const mimeTypes: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  webp: 'image/webp',
  tiff: 'image/tiff',
  heic: 'image/heic',
};

interface ZipEntry {
  name: string;
  flags: number;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

export function isCbzFile(file: File): boolean {
  return file.name.toLowerCase().endsWith('.cbz');
}

async function readView(file: Blob, start: number, length: number): Promise<DataView> {
  const buffer = await file.slice(start, start + length).arrayBuffer();
  if (buffer.byteLength !== length) {
    throw new Error('The file is truncated or corrupted');
  }

  return new DataView(buffer);
}

// Read the list of entries from the central directory, so the content of the archive is not loaded in memory
async function readZipEntries(file: Blob): Promise<ZipEntry[]> {
  // The end of central directory record is at the end of the file, followed by an optional comment
  const tailLength = Math.min(file.size, EOCD_SIZE + MAX_COMMENT_SIZE);
  const tail = await readView(file, file.size - tailLength, tailLength);

  let eocdOffset = tail.byteLength - EOCD_SIZE;
  while (eocdOffset >= 0 && tail.getUint32(eocdOffset, true) !== EOCD_SIGNATURE) {
    eocdOffset--;
  }

  if (eocdOffset < 0) {
    throw new Error('The file is not a valid cbz archive');
  }

  const entryCount = tail.getUint16(eocdOffset + 10, true);
  const directorySize = tail.getUint32(eocdOffset + 12, true);
  const directoryOffset = tail.getUint32(eocdOffset + 16, true);
  if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    throw new Error('Zip64 archives are not supported');
  }

  const directory = await readView(file, directoryOffset, directorySize);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let offset = 0;
  for (let i = 0; i < entryCount; i++) {
    if (offset + CENTRAL_DIRECTORY_HEADER_SIZE > directory.byteLength ||
        directory.getUint32(offset, true) !== CENTRAL_DIRECTORY_SIGNATURE) {
      throw new Error('The file is truncated or corrupted');
    }

    const nameLength = directory.getUint16(offset + 28, true);
    const extraLength = directory.getUint16(offset + 30, true);
    const commentLength = directory.getUint16(offset + 32, true);
    const nameOffset = offset + CENTRAL_DIRECTORY_HEADER_SIZE;
    if (nameOffset + nameLength > directory.byteLength) {
      throw new Error('The file is truncated or corrupted');
    }

    entries.push({
      name: decoder.decode(new Uint8Array(directory.buffer, nameOffset, nameLength)),
      flags: directory.getUint16(offset + 8, true),
      compressionMethod: directory.getUint16(offset + 10, true),
      compressedSize: directory.getUint32(offset + 20, true),
      localHeaderOffset: directory.getUint32(offset + 42, true),
    });

    offset = nameOffset + nameLength + extraLength + commentLength;
  }

  return entries;
}

function getExtension(name: string): string {
  return name.slice(name.lastIndexOf('.') + 1).toLowerCase();
}

function isPage(name: string): boolean {
  // Ignore the metadata files added by macOS (__MACOSX/._page.jpg)
  const fileName = name.slice(name.lastIndexOf('/') + 1);
  return !fileName.startsWith('.') && !name.startsWith('__MACOSX/') && Object.hasOwn(mimeTypes, getExtension(fileName));
}

async function readZipEntry(file: Blob, entry: ZipEntry): Promise<Blob> {
  if ((entry.flags & ENCRYPTED_FLAG) !== 0) {
    throw new Error('Encrypted archives are not supported');
  }

  // The name and extra field lengths may differ from the ones in the central directory
  const header = await readView(file, entry.localHeaderOffset, LOCAL_HEADER_SIZE);
  if (header.getUint32(0, true) !== LOCAL_HEADER_SIGNATURE) {
    throw new Error('The file is truncated or corrupted');
  }

  const type = mimeTypes[getExtension(entry.name)];
  const dataOffset = entry.localHeaderOffset + LOCAL_HEADER_SIZE + header.getUint16(26, true) + header.getUint16(28, true);
  const data = file.slice(dataOffset, dataOffset + entry.compressedSize, type);

  switch (entry.compressionMethod) {
    case COMPRESSION_STORED:
      return data;
    case COMPRESSION_DEFLATE: {
      const stream = data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const content = await new Response(stream).arrayBuffer();
      return new Blob([content], { type });
    }
    default:
      throw new Error(`Compression method ${entry.compressionMethod} is not supported`);
  }
}

/**
 * Open a cbz file from the device. Everything is done in the browser, nothing is sent to the server.
 */
export async function openLocalBook(file: File): Promise<LocalBook> {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const pages = (await readZipEntries(file))
    .filter(entry => isPage(entry.name))
    .sort((a, b) => collator.compare(a.name, b.name));

  if (pages.length === 0) {
    throw new Error('The file does not contain any image');
  }

  const book: BookResponse = {
    path: `local:${generateId()}`,
    title: file.name.replace(/\.cbz$/i, ''),
    pageCount: pages.length,
    fileSize: file.size,
    coverImageFileName: null,
    directory: null,
    firstDirectory: null,
    currentPage: null,
    isCompleted: false,
    lastRead: null,
  };

  return {
    book,
    getPage: index => readZipEntry(file, pages[index]),
  };
}
