import { cookies } from "next/headers";
import { signOutCoach } from "@/app/coach/settings/actions";
import { SignOutWithPushCleanup } from "@/components/notifications/sign-out-with-push-cleanup";
import { hasFullCoachAccess, requireCoach } from "@/lib/current-user";
import { query } from "@/lib/db";
import { CoachShellFrame } from "./coach-shell-frame";
import styles from "./coach-shell.module.css";

export async function CoachShell({ children, active }: { children: React.ReactNode; active: string }) {
  const { user } = await requireCoach();
  const blocked = await query<{ featureId: string }>(`SELECT "featureId" FROM "CoachFeatureAccess" WHERE "userId" = $1 AND enabled = FALSE`, [user.id]);
  const preference = (await cookies()).get("coach-sidebar")?.value;

  return (
    <CoachShellFrame
      preference={preference === "compact" || preference === "wide" ? preference : undefined}
      blocked={blocked.rows.map(row => row.featureId)}
      fullAccess={hasFullCoachAccess(user)}
      name={`${user.firstName} ${user.lastName}`.trim() || user.email}
      club={user.club?.name}
      logo={user.club?.logo?.trim()}
      signOut={
        <SignOutWithPushCleanup action={signOutCoach}>
          <button type="submit">Déconnexion</button>
        </SignOutWithPushCleanup>
      }
    >
      <main className={styles.content + (active === "Planification" ? " annual-page min-h-screen" : "")}>
        <div className="w-full px-3 py-4 sm:px-4 lg:px-5 xl:px-6">{children}</div>
      </main>
    </CoachShellFrame>
  );
}
