import { useEffect, useState } from "react";
import { localToday } from "./clock";

/** Recompute relative labels on the next local midnight, including after device sleep. */
export function useLocalDate() {
  const [day, setDay] = useState(() => localToday());
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const now = new Date();
      setDay(localToday(now));
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(refresh, next.getTime() - now.getTime() + 100);
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return day;
}
