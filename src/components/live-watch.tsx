import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { beat, pageName, track } from "@/lib/live";

/** Reports the current page and taps so the control panel can show them live. */
export function LiveWatch() {
  const path = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    track("open", `Opened ${pageName(path)}`);
    beat(path);
  }, [path]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") beat(path);
    };
    const id = window.setInterval(tick, 30000);
    return () => window.clearInterval(id);
  }, [path]);

  useEffect(() => {
    const onHide = () => {
      track("action", document.visibilityState === "hidden" ? "Backgrounded the app" : "Returned to the app");
      if (document.visibilityState === "visible") beat(path);
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [path]);

  return null;
}
