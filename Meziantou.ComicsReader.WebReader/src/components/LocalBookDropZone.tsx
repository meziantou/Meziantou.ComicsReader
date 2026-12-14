import { useEffect, useRef, useState } from 'react';
import { isCbzFile, openLocalBook } from '../services/localBook';
import type { LocalBook } from '../types';
import './LocalBookDropZone.css';

interface LocalBookDropZoneProps {
  onOpen: (book: LocalBook) => void;
}

function hasFiles(e: DragEvent): e is DragEvent & { dataTransfer: DataTransfer } {
  return e.dataTransfer?.types.includes('Files') ?? false;
}

/**
 * Let the user drop a cbz file anywhere on the page
 */
export function LocalBookDropZone({ onOpen }: LocalBookDropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastDropId = useRef(0);

  useEffect(() => {
    const handleDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;

      // Required to allow the drop
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setIsDragging(true);
    };

    const handleDragLeave = (e: DragEvent) => {
      // relatedTarget is null when the pointer leaves the window
      if (e.relatedTarget === null) {
        setIsDragging(false);
      }
    };

    const handleDrop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;

      // Prevent the browser from opening or downloading the file
      e.preventDefault();
      setIsDragging(false);
      setError(null);

      const dropId = ++lastDropId.current;
      const file = Array.from(e.dataTransfer.files).find(isCbzFile);
      if (!file) {
        setError('Only cbz files are supported');
        return;
      }

      try {
        const book = await openLocalBook(file);
        if (dropId === lastDropId.current) {
          onOpen(book);
        }
      } catch (err) {
        if (dropId === lastDropId.current) {
          const errMsg = err instanceof Error ? err.message : String(err);
          setError(`Cannot open ${file.name}: ${errMsg}`);
        }
      }
    };

    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [onOpen]);

  return (
    <>
      {isDragging && <div className="drop-overlay">Drop a cbz file to read it</div>}
      {error && (
        <div className="drop-error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}
    </>
  );
}
