"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

export function ReplayLaunchLink(props: Omit<ComponentProps<typeof Link>, "onClick">) {
  return <Link prefetch={false} {...props} onClick={event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.target === "_blank") return;
    // Request during the gesture, before navigation consumes user activation.
    if (!document.fullscreenElement && document.fullscreenEnabled) {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }}/>;
}
