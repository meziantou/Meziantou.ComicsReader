import { BrowserRouter, Routes, Route, Link, Navigate, useNavigate } from 'react-router-dom';
import { useState, useEffect, useCallback } from 'react';
import { AppProvider, useApp } from './context';
import { HomePage, ReaderPage, SettingsPage } from './pages';
import { isOnMeteredConnection } from './services/offlineService';
import { LocalBookDropZone } from './components';
import { UpdateNotification } from './components/UpdateNotification';
import type { LocalBook } from './types';
import './App.css';

function Navigation() {
  const { online } = useApp();
  const [isMetered, setIsMetered] = useState(false);

  useEffect(() => {
    const checkMetered = () => {
      setIsMetered(isOnMeteredConnection());
    };

    // Check initially
    checkMetered();

    // Listen for connection changes
    const connection = (navigator as any).connection;
    if (connection) {
      connection.addEventListener('change', checkMetered);
      return () => connection.removeEventListener('change', checkMetered);
    }
  }, []);

  return (
    <nav className="app-nav">
      <Link to="/" className="nav-brand">
        📚 Comics Reader
      </Link>
      <div className="nav-links">
        {!online && <span className="offline-indicator">Offline</span>}
        {isMetered && <span className="metered-indicator" title="Data Saver mode enabled">💾</span>}
        <Link to="/settings" className="nav-link">
          ⚙️
        </Link>
      </div>
    </nav>
  );
}

function AppContent() {
  const navigate = useNavigate();
  const [localBook, setLocalBook] = useState<LocalBook | null>(null);

  const openBook = useCallback((book: LocalBook) => {
    setLocalBook(book);
    navigate('/local');
  }, [navigate]);

  return (
    <div className="app">
      <Navigation />
      <main className="app-main">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/reader/:path" element={<ReaderPage />} />
          <Route
            path="/local"
            element={localBook
              ? <ReaderPage key={localBook.book.path} localBook={localBook} />
              : <Navigate to="/" replace />}
          />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
      <LocalBookDropZone onOpen={openBook} />
      <UpdateNotification />
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </BrowserRouter>
  );
}

export default App;
