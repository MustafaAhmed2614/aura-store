import { useState } from 'react';
import { useToast } from '../hooks/useStore';
import { adminPost } from './api';

export function useAdminAction(reload) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (path, body, success) => {
    setBusy(true);
    try {
      const result = await adminPost(path, body);
      toast(typeof success === 'function' ? success(result) : success || 'Done.');
      reload?.();
      return result;
    } catch (e) {
      toast(e.message, { type: 'error' });
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export const copyText = (text, toast) =>
  navigator.clipboard?.writeText(String(text)).then(() => toast('Copied.')).catch(() => toast('Could not copy.', { type: 'error' }));

