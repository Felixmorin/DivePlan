import { formatMontrealDate, formatMontrealTime } from "@/lib/timezone";
import { RefreshAtReplayRelease } from "./refresh-at-release";
import styles from "./surprise-banner.module.css";

export function ReplaySurpriseBanner({ availableAt, checkedAt }: { availableAt: Date; checkedAt: Date }) {
  const date = formatMontrealDate(availableAt, { day: "numeric", month: "long" });
  const time = formatMontrealTime(availableAt);

  return (
    <div className={`${styles.banner} mb-5`}>
      <p className={styles.copy}>
        <strong>Une surprise t’attend</strong>
        <span>le <time dateTime={availableAt.toISOString()}>{date} à {time}</time></span>
      </p>
      <RefreshAtReplayRelease remainingMs={availableAt.getTime() - checkedAt.getTime()} />
    </div>
  );
}
