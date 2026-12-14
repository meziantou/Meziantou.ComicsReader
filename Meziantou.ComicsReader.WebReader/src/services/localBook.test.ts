import { describe, it, expect } from 'vitest';
import { isCbzFile, openLocalBook } from './localBook';

interface TestEntry {
  name: string;
  content: string;
  method?: number;
  flags?: number;
}

// Each field is [offset, size in bytes, value]
function createRecord(length: number, fields: [number, 2 | 4, number][]): Uint8Array<ArrayBuffer> {
  const view = new DataView(new ArrayBuffer(length));
  for (const [offset, size, value] of fields) {
    if (size === 2) {
      view.setUint16(offset, value, true);
    } else {
      view.setUint32(offset, value, true);
    }
  }

  return new Uint8Array(view.buffer);
}

async function deflate(content: string): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new CompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const result = new Response(stream.readable).arrayBuffer();
  await writer.write(new TextEncoder().encode(content));
  await writer.close();

  return new Uint8Array(await result);
}

async function createZip(entries: TestEntry[], comment = ''): Promise<File> {
  const encoder = new TextEncoder();
  const files: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  const getLength = (parts: Uint8Array[]) => parts.reduce((sum, part) => sum + part.length, 0);
  for (const { name, content, method = 8, flags = 0 } of entries) {
    const nameBytes = encoder.encode(name);
    const data = method === 8 ? await deflate(content) : encoder.encode(content);
    // The extra field only exists in the local header, as some tools do
    const extra = new Uint8Array(4);

    directory.push(createRecord(46, [
      [0, 4, 0x02014b50],
      [8, 2, flags],
      [10, 2, method],
      [20, 4, data.length],
      [24, 4, content.length],
      [28, 2, nameBytes.length],
      [42, 4, getLength(files)],
    ]), nameBytes);

    files.push(createRecord(30, [
      [0, 4, 0x04034b50],
      [6, 2, flags],
      [8, 2, method],
      [26, 2, nameBytes.length],
      [28, 2, extra.length],
    ]), nameBytes, extra, data);
  }

  const end = createRecord(22, [
    [0, 4, 0x06054b50],
    [8, 2, entries.length],
    [10, 2, entries.length],
    [12, 4, getLength(directory)],
    [16, 4, getLength(files)],
    [20, 2, comment.length],
  ]);

  return new File([...files, ...directory, end, encoder.encode(comment)], 'My Book.cbz');
}

describe('localBook', () => {
  it('should only accept cbz files', () => {
    expect(isCbzFile(new File([], 'book.cbz'))).toBe(true);
    expect(isCbzFile(new File([], 'BOOK.CBZ'))).toBe(true);
    expect(isCbzFile(new File([], 'book.cbr'))).toBe(false);
    expect(isCbzFile(new File([], 'book.zip'))).toBe(false);
  });

  it('should read stored and compressed pages in natural order', async () => {
    const file = await createZip([
      { name: 'page10.webp', content: 'ten' },
      { name: 'page2.png', content: 'two', method: 0 },
      { name: 'page1.JPG', content: 'one' },
    ], 'archive comment');

    const { book, getPage } = await openLocalBook(file);

    expect(book.title).toBe('My Book');
    expect(book.pageCount).toBe(3);
    const pages = await Promise.all([0, 1, 2].map(getPage));
    expect(await Promise.all(pages.map(page => page.text()))).toEqual(['one', 'two', 'ten']);
    expect(pages.map(page => page.type)).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });

  it('should ignore entries that are not pages', async () => {
    const file = await createZip([
      { name: 'book/', content: '', method: 0 },
      { name: 'book/ComicInfo.xml', content: '<xml />' },
      { name: 'book/1.jpg', content: 'one' },
      { name: '__MACOSX/book/._1.jpg', content: 'metadata' },
    ]);

    const { book, getPage } = await openLocalBook(file);

    expect(book.pageCount).toBe(1);
    expect(await (await getPage(0)).text()).toBe('one');
  });

  it('should reject files that cannot be read', async () => {
    await expect(openLocalBook(new File([], 'a.cbz'))).rejects.toThrow('not a valid cbz');
    await expect(openLocalBook(new File(['Rar!'.repeat(20)], 'a.cbz'))).rejects.toThrow('not a valid cbz');
    await expect(openLocalBook(await createZip([{ name: 'a.txt', content: 'a' }]))).rejects.toThrow('does not contain any image');
  });

  it('should reject encrypted and unsupported pages', async () => {
    const { getPage } = await openLocalBook(await createZip([
      { name: '1.jpg', content: 'one', flags: 1 },
      { name: '2.jpg', content: 'two', method: 14 },
    ]));

    await expect(getPage(0)).rejects.toThrow('Encrypted');
    await expect(getPage(1)).rejects.toThrow('Compression method 14');
  });
});
