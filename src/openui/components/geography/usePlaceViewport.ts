import { useLayoutEffect, useRef, useState } from "react";
import { readTabView, writeTabView } from "@/engine/tabDraft";
import {
  cameraFromOffset,
  nextZoomStep,
  offsetFromCamera,
  snapPersistZoom,
  zoomAroundPoint,
  type CameraFrame,
  type Position,
  type Size,
} from "./mapCamera";

export type MapOwner = { space: string; symbol: string };
interface View { zoom: number; panXRatio: number; panYRatio: number; animate: boolean }
const fit: View = { zoom: 1, panXRatio: 0, panYRatio: 0, animate: false };
const fraction = (value: number, size: number) => (size > 0 ? Math.max(0, Math.min(1, value / size)) : 0);

/** Keep a viewport, not a location history. No label, geography, file or coordinate
 * enters the same-tab preference. A cancelled drag leaves the saved frame intact. */
export function usePlaceViewport(owner: MapOwner | undefined, size: Size, request: number, point?: Position) {
  const [frame, setFrame] = useState<View>(() => {
    const saved = owner ? readTabView(owner.space, "map-view", owner.symbol) : undefined;
    return saved ? { ...saved, animate: false } : fit;
  });
  // Hydrating the saved selection is not a user request to discard a pan.
  const focus = useRef(request);
  const { width, height } = size;
  const { zoom, panXRatio, panYRatio, animate } = frame;
  const offset: Position = zoom <= 1.001
    ? { x: 0, y: 0 }
    : { x: panXRatio * (zoom - 1) * width, y: panYRatio * (zoom - 1) * height };
  const camera: CameraFrame = cameraFromOffset(offset, zoom, size);

  const set = (next: View, save: boolean) => {
    setFrame(next);
    if (owner && save) {
      const persistedZoom = snapPersistZoom(next.zoom);
      writeTabView(
        owner.space,
        "map-view",
        owner.symbol,
        persistedZoom === 1 ? null : { zoom: persistedZoom, panXRatio: next.panXRatio, panYRatio: next.panYRatio },
      );
    }
  };

  function pan({ x, y }: Position, save = true) {
    set({
      zoom,
      panXRatio: fraction(x, width * (zoom - 1)),
      panYRatio: fraction(y, height * (zoom - 1)),
      animate: save,
    }, save);
  }

  function focusOn(nextZoom: number) {
    if (nextZoom <= 1.001) { set({ ...fit, animate: true }, true); return; }
    const x = point?.x ?? width / 2, y = point?.y ?? height / 2;
    set({
      zoom: nextZoom,
      panXRatio: fraction(nextZoom * x - width / 2, width * (nextZoom - 1)),
      panYRatio: fraction(nextZoom * y - height / 2, height * (nextZoom - 1)),
      animate: true,
    }, true);
  }

  function zoomAt(nextZoom: number, focal: Position) {
    const targetCam = zoomAroundPoint(camera, nextZoom, focal, size);
    if (targetCam.zoom <= 1.001) { set({ ...fit, animate: true }, true); return; }
    const nextOff = offsetFromCamera(targetCam, size);
    set({
      zoom: targetCam.zoom,
      panXRatio: fraction(nextOff.x, width * (targetCam.zoom - 1)),
      panYRatio: fraction(nextOff.y, height * (targetCam.zoom - 1)),
      animate: true,
    }, true);
  }

  useLayoutEffect(() => {
    if (focus.current === request) return;
    focus.current = request;
    if (point) focusOn(zoom > 1.001 ? zoom : 2);
  });

  return {
    zoom,
    offset,
    camera,
    animate,
    pan,
    zoomAt,
    fit: () => focusOn(1),
    closer: () => focusOn(nextZoomStep(zoom, 1)),
    farther: () => focusOn(nextZoomStep(zoom, -1)),
  };
}
