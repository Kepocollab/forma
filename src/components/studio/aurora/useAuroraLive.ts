import { useEffect, useState } from "react";
import { AURORA_SETTLE_EVENT, AURORA_START_EVENT } from "./auroraWave";

/**
 * True from the moment an Aurora switch commits until its curtain has covered
 * the screen. Layers that belong to the old theme (the light card wall) stay
 * rendered and animated meanwhile, so the switch never freezes them.
 */
export function useAuroraLive(): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const on = () => setLive(true);
    const off = () => setLive(false);
    window.addEventListener(AURORA_START_EVENT, on);
    window.addEventListener(AURORA_SETTLE_EVENT, off);
    return () => {
      window.removeEventListener(AURORA_START_EVENT, on);
      window.removeEventListener(AURORA_SETTLE_EVENT, off);
    };
  }, []);
  return live;
}
