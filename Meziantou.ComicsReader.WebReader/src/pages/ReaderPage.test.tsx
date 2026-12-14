import { describe, it, expect, vi, afterEach, beforeEach, type MockInstance } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ReaderPage } from './ReaderPage';
import type { AppSettings, BookResponse, ReaderLocationState } from '../types';

const book: BookResponse = {
  path: 'comics/book.cbz',
  title: 'Test Book',
  pageCount: 10,
  fileSize: 1024,
  coverImageFileName: null,
  directory: null,
  firstDirectory: null,
  currentPage: 0,
  isCompleted: false,
  lastRead: null,
};

const settings: AppSettings = {
  serverUrl: 'https://example.com',
  token: 'token',
  autoDownloadNewBooks: false,
  largeFullscreenProgressBar: false,
  useNativeFullscreen: false,
};

const appState = vi.hoisted(() => ({
  books: [] as BookResponse[],
  isLoading: false,
  error: null as string | null,
}));

// Keep references stable across renders so effects depending on them don't re-run
const stableApp = vi.hoisted(() => ({
  apiClient: {},
  refreshData: () => Promise.resolve(),
  removeFromReadingList: () => Promise.resolve(),
}));

vi.mock('../context', () => ({
  useApp: () => ({
    apiClient: stableApp.apiClient,
    books: appState.books,
    isLoading: appState.isLoading,
    error: appState.error,
    refreshData: stableApp.refreshData,
    removeFromReadingList: stableApp.removeFromReadingList,
    settings,
  }),
}));

interface SwipeHandlers {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  onSwipeUp?: () => void;
  onSwipeDown?: () => void;
}

const swipeState = vi.hoisted(() => ({
  handlers: null as SwipeHandlers | null,
}));

vi.mock('../hooks', () => ({
  usePinchZoom: () => ({
    containerRef: { current: null },
    scale: 1,
    translateX: 0,
    translateY: 0,
    resetZoom: vi.fn(),
    isZoomed: false,
    isInteracting: false,
  }),
  useSwipe: (handlers: SwipeHandlers) => {
    swipeState.handlers = handlers;
    return {
      handleTouchStart: vi.fn(),
      handleTouchMove: vi.fn(),
      handleTouchEnd: vi.fn(),
    };
  },
}));

vi.mock('../hooks/usePWAUpdate', () => ({
  restoreStateAfterUpdate: () => null,
}));

vi.mock('../services', () => ({
  getPageWithCache: vi.fn(() => Promise.resolve('blob:page')),
  updateReadingProgress: vi.fn(() => Promise.resolve()),
  downloadBookForOffline: vi.fn(() => Promise.resolve()),
  getBookCacheStatus: vi.fn(() => Promise.resolve({
    isCached: false,
    isFullyDownloaded: false,
    cachedPages: 0,
    totalPages: book.pageCount,
  })),
  isOnline: () => true,
  isOnMeteredConnection: () => false,
}));

vi.mock('../services/storage', () => ({
  removeCachedBook: vi.fn(() => Promise.resolve()),
}));

function renderReader(state?: ReaderLocationState) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: `/read/${encodeURIComponent(book.path)}`, state }]}>
      <Routes>
        <Route path="/read/:path" element={<ReaderPage />} />
      </Routes>
    </MemoryRouter>
  );
}

async function getPageInput() {
  const input = await screen.findByLabelText<HTMLInputElement>('Page number');
  return input;
}

function submitPage(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.submit(input.form!);
}

describe('ReaderPage book loading', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appState.books = [];
    appState.isLoading = false;
    appState.error = null;
  });

  afterEach(() => {
    cleanup();
  });

  it('should show a loading message while the app is loading', () => {
    appState.isLoading = true;

    renderReader();

    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('← Back to library')).not.toBeInTheDocument();
  });

  it('should show the app error when the book cannot be loaded', () => {
    appState.error = 'Unable to reach the server https://example.com.';

    renderReader();

    expect(screen.getByRole('alert')).toHaveTextContent('Unable to reach the server https://example.com.');
    expect(screen.getByText('← Back to library')).toBeInTheDocument();
  });

  it('should show book not found when the app loaded without the book', () => {
    appState.books = [{ ...book, path: 'comics/other.cbz' }];

    renderReader();

    expect(screen.getByRole('alert')).toHaveTextContent('Book not found');
  });
});

describe('ReaderPage page number navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appState.books = [book];
    appState.isLoading = false;
    appState.error = null;
  });

  afterEach(() => {
    cleanup();
  });

  it('should display the current page number in the input', async () => {
    renderReader();

    const input = await getPageInput();
    expect(input).toHaveValue(1);
    expect(screen.getByText('/ 10')).toBeInTheDocument();
  });

  it('should navigate to the page entered by the user', async () => {
    renderReader();

    const input = await getPageInput();
    submitPage(input, '5');

    expect(await screen.findByAltText('Page 5')).toBeInTheDocument();
    expect(input).toHaveValue(5);
  });

  it('should navigate when the input loses focus', async () => {
    renderReader();

    const input = await getPageInput();
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.blur(input);

    expect(await screen.findByAltText('Page 3')).toBeInTheDocument();
  });

  it('should clamp a page number greater than the page count to the last page', async () => {
    renderReader();

    const input = await getPageInput();
    submitPage(input, '999');

    expect(await screen.findByAltText('Page 10')).toBeInTheDocument();
    expect(input).toHaveValue(10);
  });

  it('should clamp a page number lower than one to the first page', async () => {
    renderReader();

    const input = await getPageInput();
    submitPage(input, '5');
    expect(await screen.findByAltText('Page 5')).toBeInTheDocument();

    submitPage(input, '0');

    expect(await screen.findByAltText('Page 1')).toBeInTheDocument();
    expect(input).toHaveValue(1);
  });

  it('should restore the current page when the input is not a number', async () => {
    renderReader();

    const input = await getPageInput();
    submitPage(input, '5');
    expect(await screen.findByAltText('Page 5')).toBeInTheDocument();

    submitPage(input, '');

    await waitFor(() => expect(input).toHaveValue(5));
    expect(screen.getByAltText('Page 5')).toBeInTheDocument();
  });

  it('should not change page when using arrow keys inside the page input', async () => {
    renderReader();

    const input = await getPageInput();
    submitPage(input, '5');
    expect(await screen.findByAltText('Page 5')).toBeInTheDocument();

    input.focus();
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    fireEvent.keyDown(input, { key: 'ArrowLeft' });

    expect(screen.getByAltText('Page 5')).toBeInTheDocument();
  });

  it('should still navigate with arrow keys outside the page input', async () => {
    renderReader();

    await getPageInput();
    expect(await screen.findByAltText('Page 1')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });

    expect(await screen.findByAltText('Page 2')).toBeInTheDocument();
  });
});

describe('ReaderPage fullscreen', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    appState.books = [book];
    appState.isLoading = false;
    appState.error = null;
    settings.useNativeFullscreen = false;
  });

  afterEach(() => {
    cleanup();
  });

  it('should use the in-app fullscreen when native fullscreen is disabled', async () => {
    const requestFullscreen = vi.spyOn(Element.prototype, 'requestFullscreen');
    const { container } = renderReader();

    fireEvent.click(await screen.findByRole('button', { name: 'Fullscreen' }));

    expect(requestFullscreen).not.toHaveBeenCalled();
    expect(container.querySelector('.reader-page')).toHaveClass('fullscreen');
    expect(screen.queryByLabelText('Page number')).not.toBeInTheDocument();
  });

  it('should use the native fullscreen when enabled', async () => {
    settings.useNativeFullscreen = true;
    const requestFullscreen = vi.spyOn(Element.prototype, 'requestFullscreen');
    const { container } = renderReader();

    fireEvent.click(await screen.findByRole('button', { name: 'Fullscreen' }));

    const readerPage = container.querySelector('.reader-page');
    expect(requestFullscreen).toHaveBeenCalledOnce();
    expect(requestFullscreen.mock.contexts[0]).toBe(readerPage);
    expect(readerPage).toHaveClass('fullscreen');
  });

  it('should fall back to the in-app fullscreen when native fullscreen fails', async () => {
    settings.useNativeFullscreen = true;
    vi.spyOn(Element.prototype, 'requestFullscreen').mockRejectedValue(new Error('Not supported'));
    const { container } = renderReader();

    fireEvent.click(await screen.findByRole('button', { name: 'Fullscreen' }));

    await waitFor(() => expect(container.querySelector('.reader-page')).toHaveClass('fullscreen'));
  });

  it('should leave the in-app fullscreen with the Escape key', async () => {
    const exitFullscreen = vi.spyOn(document, 'exitFullscreen');
    const { container } = renderReader();

    fireEvent.click(await screen.findByRole('button', { name: 'Fullscreen' }));
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(exitFullscreen).not.toHaveBeenCalled();
    expect(container.querySelector('.reader-page')).not.toHaveClass('fullscreen');
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toBeInTheDocument();
  });

  it('should open in fullscreen when requested by the navigation state', async () => {
    const { container } = renderReader({ fullscreen: true });

    expect(await screen.findByAltText('Page 1')).toBeInTheDocument();
    expect(container.querySelector('.reader-page')).toHaveClass('fullscreen');
  });
});

describe('ReaderPage fullscreen swipe gestures', () => {
  let fullscreenElement: Element | null = null;
  let requestFullscreen: MockInstance<Element['requestFullscreen']>;
  let exitFullscreen: MockInstance<Document['exitFullscreen']>;

  beforeEach(() => {
    vi.restoreAllMocks();
    appState.books = [book];
    appState.isLoading = false;
    appState.error = null;
    settings.useNativeFullscreen = true;
    swipeState.handlers = null;
    fullscreenElement = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement });
    requestFullscreen = vi.spyOn(Element.prototype, 'requestFullscreen').mockImplementation(function (this: Element) {
      fullscreenElement = this;
      return Promise.resolve();
    });
    exitFullscreen = vi.spyOn(document, 'exitFullscreen').mockImplementation(() => {
      fullscreenElement = null;
      return Promise.resolve();
    });
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(document, 'fullscreenElement');
  });

  function swipe(direction: 'onSwipeUp' | 'onSwipeDown') {
    act(() => {
      swipeState.handlers?.[direction]?.();
    });
  }

  it.each(['onSwipeUp', 'onSwipeDown'] as const)('should enter fullscreen when %s', async (direction) => {
    const { container } = renderReader();
    await getPageInput();

    swipe(direction);

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(exitFullscreen).not.toHaveBeenCalled();
    expect(container.querySelector('.reader-page')).toHaveClass('fullscreen');
    expect(screen.queryByLabelText('Page number')).not.toBeInTheDocument();
  });

  it.each(['onSwipeUp', 'onSwipeDown'] as const)('should exit fullscreen when %s in fullscreen', async (direction) => {
    const { container } = renderReader();
    await getPageInput();

    swipe('onSwipeUp');
    swipe(direction);

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.reader-page')).not.toHaveClass('fullscreen');
    expect(await getPageInput()).toBeInTheDocument();
  });
});

describe('ReaderPage actions menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appState.books = [book];
    appState.isLoading = false;
    appState.error = null;
  });

  afterEach(() => {
    cleanup();
  });

  it('should render navigation and actions on a single toolbar', async () => {
    const { container } = renderReader();
    await getPageInput();

    const toolbar = container.querySelector('.reader-controls')!;
    for (const name of ['First page', 'Previous page', 'Next page', 'Last page', 'Fullscreen', 'Download', 'More actions']) {
      expect(toolbar).toContainElement(screen.getByRole('button', { name }));
    }
    expect(container.querySelector('.reader-actions')).not.toBeInTheDocument();
  });

  it('should hide the remove actions until the menu is opened', async () => {
    renderReader();
    await getPageInput();

    expect(screen.queryByRole('menuitem', { name: 'Remove from list' })).not.toBeInTheDocument();

    const moreButton = screen.getByRole('button', { name: 'More actions' });
    expect(moreButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(moreButton);

    expect(moreButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: 'Remove from list' })).toBeInTheDocument();
  });

  it('should show remove from cache in the menu when the book is cached', async () => {
    const services = await import('../services');
    vi.mocked(services.getBookCacheStatus).mockResolvedValue({
      isCached: true,
      isFullyDownloaded: false,
      cachedPages: 3,
      totalPages: book.pageCount,
    });

    renderReader();
    await getPageInput();

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));

    expect(await screen.findByRole('menuitem', { name: 'Remove from cache' })).toBeInTheDocument();
  });

  it('should close the menu when clicking outside', async () => {
    renderReader();
    await getPageInput();

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.pointerDown(document.body);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('should close the menu when pressing Escape', async () => {
    renderReader();
    await getPageInput();

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('ReaderPage local book', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appState.books = [];
    appState.isLoading = false;
    appState.error = null;
  });

  afterEach(() => {
    cleanup();
  });

  it('should read the book without using the server', async () => {
    const services = await import('../services');
    const localBook = {
      book: { ...book, path: 'local:1', pageCount: 2 },
      getPage: vi.fn(() => Promise.resolve(new Blob())),
    };

    render(
      <MemoryRouter>
        <ReaderPage localBook={localBook} />
      </MemoryRouter>
    );

    expect(await screen.findByAltText('Page 1')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await screen.findByAltText('Page 2')).toBeInTheDocument();
    expect(localBook.getPage).toHaveBeenLastCalledWith(1);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await screen.findByRole('button', { name: /Back to library/ })).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
    expect(services.getPageWithCache).not.toHaveBeenCalled();
    expect(services.updateReadingProgress).not.toHaveBeenCalled();
    expect(services.getBookCacheStatus).not.toHaveBeenCalled();
  });
});
