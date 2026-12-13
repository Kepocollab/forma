import { useLayoutEffect, useState } from "react";
import type { SourceReaderDrawerProps } from "./SourceReaderDrawer";

/** Closing releases focus and interaction immediately. A removed source,
 * route change or reduced motion never leaves a visible copy. */
export function useReaderPresence(props:SourceReaderDrawerProps) {
  const [exit,setExit]=useState<SourceReaderDrawerProps>();
  const closing=Boolean(!props.open && exit && exit.mode===props.mode &&
    exit.source?.id && props.excerpts.some(item=>item.sourceId===exit.source?.id));
  useLayoutEffect(()=>{
    if (!exit) return;
    if (!closing) { setExit(undefined); return; }
    const media=window.matchMedia("(prefers-reduced-motion: reduce)");
    const finish=()=>setExit(undefined);
    const timer=window.setTimeout(finish,150);
    media.addEventListener("change",finish);
    return ()=>{window.clearTimeout(timer);media.removeEventListener("change",finish);};
  },[closing,exit]);
  const onClose=()=>{
    if (props.draftReview && props.open && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setExit(props);
    props.onClose();
  };
  return {...(closing ? exit! : props), open:props.open, closing, onClose};
}
