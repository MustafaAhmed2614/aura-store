import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { useUI } from '../hooks/useStore';
import { CHAT_ANSWERS } from '../utils/siteInfo';

// Same canned answers and keyword matching as the original support bot.
export default function ChatWidget() {
  const { isChatOpen, setIsChatOpen } = useUI();
  const [messages, setMessages] = useState([
    { sender: 'bot', text: 'Assalam-o-Alaikum! 👋 Bazaar Retail AI Support mein khushamdeed. Aap kis baare mein poochna chahte hain?' }
  ]);
  const [query, setQuery] = useState('');
  const endRef = useRef(null);

  // Keep the mobile sheet above the on-screen keyboard (visualViewport shrinks, layout viewport may not).
  useEffect(() => {
    const vv = window.visualViewport;
    if (!isChatOpen || !vv) return undefined;
    const sync = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty('--kb', `${kb}px`);
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      document.documentElement.style.removeProperty('--kb');
    };
  }, [isChatOpen]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, isChatOpen]);

  const option = (question, type) =>
    setMessages((prev) => [...prev, { sender: 'user', text: question }, { sender: 'bot', text: CHAT_ANSWERS[type] }]);

  const send = (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    const input = query.toLowerCase();
    let reply = 'Shukriya! Aapka sawal record ho gaya hai. Hamare support agent jald hi aap se rabta karenge.';

    if (input.includes('delivery') || input.includes('time') || input.includes('dino') || input.includes('kab')) reply = CHAT_ANSWERS.delivery;
    else if (input.includes('cod') || input.includes('cash') || input.includes('pay') || input.includes('paisa')) reply = CHAT_ANSWERS.cod;
    else if (input.includes('return') || input.includes('refund') || input.includes('wapas') || input.includes('damage')) reply = CHAT_ANSWERS.returns;
    else if (input.includes('track') || input.includes('status') || input.includes('order')) reply = CHAT_ANSWERS.tracking;
    else if (input.includes('hi') || input.includes('hello') || input.includes('slam') || input.includes('assalam')) reply = 'Walaikum Assalam! Main Bazaar Retail Bot hoon. Delivery, COD ya Return policy ke hawale se koi sawal ho toh zaroor batayein.';

    setMessages((prev) => [...prev, { sender: 'user', text: query }, { sender: 'bot', text: reply }]);
    setQuery('');
  };

  const chip = 'rounded-full border border-forest/20 bg-white px-3 py-1.5 text-xs font-medium text-forest transition hover:bg-forest hover:text-cream';

  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end sm:bottom-6 sm:right-6">
      {isChatOpen && (
        <section
          aria-label="Support chat"
          className="modal-enter fixed inset-x-0 bottom-[var(--kb,0px)] z-50 flex h-[min(78dvh,560px)] w-full flex-col overflow-hidden rounded-t-3xl border border-gold/40 bg-cream pb-[env(safe-area-inset-bottom)] shadow-lift sm:static sm:mb-4 sm:h-[min(480px,calc(100dvh-110px))] sm:w-[370px] sm:max-w-[calc(100vw-2rem)] sm:rounded-3xl sm:pb-0"
        >
          <div className="on-dark flex shrink-0 items-center justify-between bg-forest p-4 text-cream">
            <div>
              <h2 className="text-sm font-bold leading-none">Bazaar Retail support</h2>
              <p className="mt-1 text-[11px] text-gold-light">Instant AI support 24/7</p>
            </div>
            <button type="button" onClick={() => setIsChatOpen(false)} aria-label="Close chat" className="rounded-full p-1.5 text-cream/80 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-cream-deep/50 p-4 text-[13px] leading-relaxed" role="log" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl p-3 ${m.sender === 'user' ? 'rounded-br-sm bg-forest text-cream' : 'rounded-bl-sm border border-forest/10 bg-white text-forest shadow-sm'}`}>{m.text}</div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5 border-t border-gold/20 bg-cream-deep p-2">
            <button type="button" className={chip} onClick={() => option('Delivery time kya hai?', 'delivery')}>Delivery time</button>
            <button type="button" className={chip} onClick={() => option('Cash on delivery available hai?', 'cod')}>COD available</button>
            <button type="button" className={chip} onClick={() => option('Return policy kya hai?', 'returns')}>Return policy</button>
          </div>
          <form onSubmit={send} className="flex shrink-0 gap-2 border-t border-gold/20 bg-cream p-3">
            <label htmlFor="chat-input" className="sr-only">Ask a question</label>
            <input id="chat-input" type="text" placeholder="Ask a question..." value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-gold/30 bg-white px-3 py-2.5 text-sm text-forest outline-none focus:border-gold focus:ring-2 focus:ring-gold/20" />
            <button type="submit" aria-label="Send message" className="flex items-center justify-center rounded-xl bg-forest px-3 text-cream hover:bg-forest-soft"><Send className="h-4 w-4" /></button>
          </form>
        </section>
      )}
      <button
        type="button"
        onClick={() => setIsChatOpen(!isChatOpen)}
        aria-label={isChatOpen ? 'Close support chat' : 'Open support chat'}
        aria-expanded={isChatOpen}
        className={`${isChatOpen ? 'max-sm:hidden ' : ''}flex h-14 w-14 items-center justify-center rounded-full border-2 border-gold bg-forest text-gold shadow-lift transition hover:scale-105 active:scale-95`}
      >
        {isChatOpen ? <X className="h-6 w-6 text-cream" /> : <MessageCircle className="h-6 w-6" />}
      </button>
    </div>
  );
}
