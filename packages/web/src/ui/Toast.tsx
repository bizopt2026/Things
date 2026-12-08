import { AnimatePresence, motion } from 'motion/react';
import { useStoreInstance } from '../store/useStore';
import { useUi } from './uiState';

export function Toast() {
  const ui = useUi();
  const store = useStoreInstance();
  return (
    // The live region is always mounted, so screen readers hear each new message (a region created with its text is often skipped).
    <div role="status" aria-live="polite" className="toast-region">
    <AnimatePresence>
      {ui.toast && (
        <motion.div key="toast" className="toast" initial={{ opacity: 0, y: 12, x: '-50%' }} animate={{ opacity: 1, y: 0, x: '-50%' }}
          exit={{ opacity: 0, y: 8, x: '-50%' }} transition={{ duration: 0.18 }}>
          <span>{ui.toast.text}</span>
          {ui.toast.link && <a className="toast-link" href={ui.toast.link.href} target="_blank" rel="noopener noreferrer" onClick={() => ui.hideToast()}>{ui.toast.link.label}</a>}
          {ui.toast.undo && ui.toast.undo === store.undoTop && <button onClick={() => { const l = store.undo(); ui.showToast(l ? `되돌렸습니다: ${l}` : '되돌릴 것이 없습니다'); }}>실행 취소</button>}
        </motion.div>
      )}
    </AnimatePresence>
    </div>
  );
}
