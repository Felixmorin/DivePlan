"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function RefreshAtReplayRelease({ remainingMs }: { remainingMs: number }) {
  const router = useRouter();

  useEffect(() => {
    const releaseAt = Date.now() + remainingMs;
    let timer: ReturnType<typeof setTimeout>;

    function scheduleRefresh() {
      const delay = releaseAt - Date.now();
      if (delay > 0) {
        // Browser timers accept delays up to a signed 32-bit integer.
        timer = setTimeout(scheduleRefresh, Math.min(delay, 2_147_483_647));
      } else {
        router.refresh();
      }
    }

    scheduleRefresh();
    return () => clearTimeout(timer);
  }, [remainingMs, router]);

  return null;
}
