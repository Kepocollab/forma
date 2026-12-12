import { useLayoutEffect, useRef, useState } from "react";

export interface SceneBox {
  w: number;
  h: number;
  ox: number;
  oy: number;
}

/** Scene width plus its fractional page offset, used to snap card edges onto device pixels. */
export function useSceneBox() {
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<SceneBox>({ w: 0, h: 0, ox: 0, oy: 0 });
  useLayoutEffect(() => {
    const el = sceneRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next = { w: el.clientWidth, h: el.clientHeight, ox: rect.x - Math.floor(rect.x), oy: rect.y - Math.floor(rect.y) };
      setBox((prev) => (prev.w === next.w && prev.h === next.h && prev.ox === next.ox && prev.oy === next.oy ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { sceneRef, box };
}
