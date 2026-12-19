import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { useGetFieldValue, useSetFieldValue } from "@openuidev/react-lang";
import { chooseBoardField, type StatefulBoardType } from "../../boardFieldTypes";
import { useFormaHost } from "../../hostContext";

type Owner = {
  workspace: string;
  key: string;
  legacy?: string;
  read: ReturnType<typeof useGetFieldValue>;
  write: ReturnType<typeof useSetFieldValue>;
};

/** Publish to the owning Renderer in the gesture, before pagehide or workspace switch. */
export function useImmediateInstrumentField<T>(
  type: StatefulBoardType, historicalKey: string, source: string | undefined, parse: (raw: unknown) => T,
) {
  const host = useFormaHost();
  const workspace = host?.workspaceId ?? "", locate = host?.boardAddress;
  const readOnly = Boolean(host?.readOnly);
  const read = useGetFieldValue(), write = useSetFieldValue();
  const address = useMemo(() => locate ? locate(type, source) : { key: historicalKey, legacy: undefined },
    [locate, type, source, historicalKey]);
  const key = address?.key ?? "";
  const legacy = address?.legacy;
  const owner = useRef<Owner | null>(null);
  useLayoutEffect(() => {
    owner.current = readOnly || !key ? null : { workspace, key, legacy, read, write };
    return () => { owner.current = null; };
  }, [workspace, key, legacy, read, write, readOnly]);

  const canEdit = useCallback(() => {
    const active = owner.current;
    return Boolean(!readOnly && active?.workspace === workspace && active.key === key &&
      active.legacy === legacy && active.read === read && active.write === write);
  }, [workspace, key, legacy, read, write, readOnly]);
  const readCurrent = useCallback((): [string, unknown] =>
    address ? chooseBoardField(address, (name) => read(undefined, name)) : ["", undefined], [address, read]);
  const raw = readCurrent()[1];
  const value = useMemo(() => parse(raw), [parse, raw]);
  const edit = useCallback((change: (current: T) => T) => {
    if (!canEdit()) return false;
    // Read again at the gesture. A late hydration or a second gesture may already have advanced the store.
    const [field, raw] = readCurrent();
    const current = parse(raw);
    const next = change(current);
    if (next === current) return false;
    write(undefined, type, field, next, true);
    return true;
  }, [canEdit, parse, readCurrent, write, type]);
  return { value, edit, canEdit };
}

