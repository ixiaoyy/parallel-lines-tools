import { useEffect, useState } from 'react';
import { readSheetRecipe, type SheetRecipe } from './workflowRecipe';

const hash = '#desk-sheet-recipe-v1';
const deskOrigin = 'https://pingxingxian.space';
export type IncomingSheetRecipe = { name: string; recipe: SheetRecipe };

/** 规则只留在本页内存。放弃或刷新不会重读原工作台，不兼作普通工作台预填参数。 */
export function useSheetRecipe() {
  const [active, setActive] = useState(() => window.location.hash === hash);
  const [waiting, setWaiting] = useState(() => window.location.hash === hash);
  const [incoming, setIncoming] = useState<IncomingSheetRecipe>();
  useEffect(() => {
    if (!active) return;
    if (window.location.origin !== 'https://tools.pingxingxian.space' || window.top !== window || !window.opener) {
      setWaiting(false);
      return;
    }
    let open = true;
    const pair = new MessageChannel();
    function end() {
      if (!open) return;
      open = false;
      window.clearTimeout(timer);
      pair.port1.close();
      window.removeEventListener('pagehide', end);
    }
    const timer = window.setTimeout(() => { end(); setWaiting(false); }, 20000);
    pair.port1.onmessage = ({ data }) => {
      if (!open) return;
      const recipe = readSheetRecipe(data?.recipe);
      if (recipe && Object.keys(data).length === 2 && typeof data?.name === 'string' && data.name.length <= 60 && data.name.trim() &&
          !/[\x00-\x1f\x7f]/.test(data.name)) {
        setIncoming({ name: data.name.trim(), recipe });
        pair.port1.postMessage('received');
      }
      end();
      setWaiting(false);
    };
    window.addEventListener('pagehide', end);
    window.opener.postMessage('pingx-run-sheet-recipe-ready-v1', deskOrigin, [pair.port2]);
    window.opener = null;
    return end;
  }, [active]);
  return {
    active, waiting, incoming,
    abandon: () => {
      setIncoming(undefined);
      setWaiting(false);
      setActive(false);
      if (window.location.hash === hash) window.history.replaceState(null,'',window.location.pathname + window.location.search);
    }
  };
}
