import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LocalBookDropZone } from './LocalBookDropZone';
import { openLocalBook } from '../services/localBook';
import type { LocalBook } from '../types';

vi.mock('../services/localBook', async importOriginal => ({
  ...await importOriginal<typeof import('../services/localBook')>(),
  openLocalBook: vi.fn(),
}));

function dataTransfer(...names: string[]) {
  return { dataTransfer: { types: ['Files'], files: names.map(name => new File([], name)) } };
}

describe('LocalBookDropZone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('should open the dropped cbz file', async () => {
    const book = {} as LocalBook;
    vi.mocked(openLocalBook).mockResolvedValue(book);
    const onOpen = vi.fn();
    render(<LocalBookDropZone onOpen={onOpen} />);

    fireEvent.dragOver(document.body, dataTransfer());
    expect(screen.getByText('Drop a cbz file to read it')).toBeInTheDocument();

    // fireEvent returns false when the default action is prevented
    expect(fireEvent.drop(document.body, dataTransfer('book.cbz'))).toBe(false);

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(book));
    expect(screen.queryByText('Drop a cbz file to read it')).not.toBeInTheDocument();
  });

  it('should reject other files', async () => {
    const onOpen = vi.fn();
    render(<LocalBookDropZone onOpen={onOpen} />);

    expect(fireEvent.drop(document.body, dataTransfer('book.cbr'))).toBe(false);

    expect(await screen.findByRole('alert')).toHaveTextContent('Only cbz files are supported');
    expect(openLocalBook).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('should show an error when the file cannot be opened', async () => {
    vi.mocked(openLocalBook).mockRejectedValue(new Error('Invalid archive'));
    render(<LocalBookDropZone onOpen={vi.fn()} />);

    fireEvent.drop(document.body, dataTransfer('book.cbz'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot open book.cbz: Invalid archive');
  });

  it('should ignore content that is not a file', () => {
    render(<LocalBookDropZone onOpen={vi.fn()} />);

    expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true);

    expect(screen.queryByText('Drop a cbz file to read it')).not.toBeInTheDocument();
  });
});
