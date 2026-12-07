import { createContext, useCallback, useContext, useMemo } from 'react';
import { Toaster, toast } from 'sonner';

type ToastTone = 'success' | 'error' | 'info';

const ToastContext = createContext<{ push: (tone: ToastTone, message: string) => void } | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const push = useCallback((tone: ToastTone, message: string) => {
    const options = { duration: tone === 'error' ? 6000 : 4000 };
    if (tone === 'success') toast.success(message, options);
    else if (tone === 'error') toast.error(message, options);
    else toast.info(message, options);
  }, []);

  const value = useMemo(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Toaster
        position="bottom-right"
        richColors
        closeButton
        offset={16}
        gap={10}
        toastOptions={{ className: 'text-[13px] shadow-popover' }}
      />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast 必须在 ToastProvider 内使用');
  return context;
}
