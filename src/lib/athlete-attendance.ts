import { parseMontrealSessionDate } from "./timezone";

export function profileAttendanceRules(date: string, firstName: string, lastName: string) {
  const [year, month] = date.split("-").map(Number);
  const seasonYear = month >= 9 ? year : year - 1;
  const normalizedName = `${firstName} ${lastName}`.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return {
    seasonStart: parseMontrealSessionDate(`${seasonYear}-09-14`, "00:00"),
    excludedTitles: normalizedName === "emile cote" ? [] : ["entrainement 2 octobre v2", "entrainement 14 sept"],
  };
}
