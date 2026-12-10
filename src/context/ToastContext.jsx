import { useCallback, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ToastContext } from './contexts';

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback((message, options = {}) => {
    const id = ++idRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, type: options.type || 'success', action: options.action }]);
    setTimeout(() => dismiss(id), options.duration || 3800);
  }, [dismiss]);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 left-4 right-20 z-[70] flex flex-col items-start gap-2 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:items-center"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            className="toast-enter pointer-events-auto flex max-w-full items-center gap-3 rounded-xl bg-forest px-4 py-3 text-sm text-cream shadow-lift"
          >
            {t.type === 'error'
              ? <AlertCircle className="h-5 w-5 shrink-0 text-red-300" aria-hidden="true" />
              : <CheckCircle2 className="h-5 w-5 shrink-0 text-gold-light" aria-hidden="true" />}
            <span className="min-w-0">{t.message}</span>
            {t.action && (
              <Link to={t.action.to} onClick={() => dismiss(t.id)} className="on-dark shrink-0 font-bold text-gold-light underline-offset-2 hover:underline">
                {t.action.label}
              </Link>
            )}
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss notification" className="on-dark shrink-0 rounded p-0.5 text-cream/70 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
