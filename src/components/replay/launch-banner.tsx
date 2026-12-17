import Image from "next/image";
import type { ComponentProps } from "react";
import { ReplayLaunchLink } from "./launch-link";
import styles from "./launch-banner.module.css";

type ReplayLaunchBannerProps = Pick<ComponentProps<typeof ReplayLaunchLink>, "href" | "className">;

export function ReplayLaunchBanner({ href, className }: ReplayLaunchBannerProps) {
  return (
    <ReplayLaunchLink href={href} className={`${styles.banner}${className ? ` ${className}` : ""}`}>
      <Image
        src="/replay-2026/launch-banner.png"
        alt="Replay 2026 — Découvrir mon Replay"
        width={783}
        height={212}
        sizes="(max-width: 831px) calc(100vw - 48px), 783px"
        className={styles.image}
      />
    </ReplayLaunchLink>
  );
}
