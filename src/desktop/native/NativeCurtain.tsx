/** Launch curtain portal: the real app snapshot cover (or flat paper fallback) and Forma brand. */
import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { FormaMark } from "@/components/FormaMark";
import { desktopHost } from "../fx/burnDirector";
import type { CoverRect } from "../fx/coverShot";

export interface NativeCurtainProps {
  curtainRef: RefObject<HTMLDivElement | null>;
  cover: { dataUrl: string; rect: CoverRect } | null;
  coverMode: "prep" | "shot" | "paper" | "idle";
  revealing: boolean;
  returning: boolean;
  leaving: boolean;
}

export function NativeCurtain({
  curtainRef, cover, coverMode, revealing, returning, leaving,
}: NativeCurtainProps) {
  return createPortal(
    <div
      ref={curtainRef}
      className={returning ? "ns-curtain ns-return" : "ns-curtain"}
      data-testid="native-curtain"
      data-cover={coverMode}
      data-revealing={revealing ? "true" : undefined}
      data-returning={returning ? "true" : undefined}
      data-leaving={leaving ? "true" : undefined}
    >
      {cover && (
        <img
          className="ns-cover-shot"
          src={cover.dataUrl}
          alt=""
          draggable={false}
          decoding="sync"
          style={{
            left: `${cover.rect.x}px`,
            top: `${cover.rect.y}px`,
            width: `${cover.rect.w}px`,
            height: `${cover.rect.h}px`,
          }}
        />
      )}
      <div className="ns-curtain-brand" aria-hidden="true">
        <FormaMark size={36} />
        <span>Forma</span>
      </div>
    </div>,
    desktopHost(),
  );
}
