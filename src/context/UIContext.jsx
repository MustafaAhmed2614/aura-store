import { useMemo, useState } from 'react';
import { UIContext } from './contexts';

export function UIProvider({ children }) {
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const value = useMemo(
    () => ({ isCartOpen, setIsCartOpen, isChatOpen, setIsChatOpen }),
    [isCartOpen, isChatOpen]
  );
  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}
