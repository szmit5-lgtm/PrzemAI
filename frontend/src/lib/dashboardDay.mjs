const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" });
const monthLabel = new Intl.DateTimeFormat("pl-PL", { timeZone: "UTC", month: "long", year: "numeric" });
const fullLabel = new Intl.DateTimeFormat("pl-PL", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const weekNames = ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"];

// Calendar days are civil dates in Warsaw, not 24-hour intervals.
export function dashboardDay(now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  const parts = Object.fromEntries(dateParts.formatToParts(now).map(p => [p.type, p.value]));
  const civil = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day));
  const weekday = (civil.getUTCDay() + 6) % 7;
  const monday = new Date(civil);
  monday.setUTCDate(civil.getUTCDate() - weekday);
  return {
    today: civil.toISOString().slice(0, 10),
    label: fullLabel.format(civil),
    month: monthLabel.format(civil),
    week: weekNames.map((name, i) => {
      const d = new Date(monday);
      d.setUTCDate(monday.getUTCDate() + i);
      return { key: d.toISOString().slice(0, 10), name, number: d.getUTCDate(), today: i === weekday, label: fullLabel.format(d) };
    })
  };
}

const roles = new Set(["OWNER", "ADMIN", "MEMBER"]);
export function verifiedDashboardProjects(org, payload) {
  if (!org || org.status !== "ACTIVE" || !roles.has(org.role) || typeof org.id !== "string" ||
      !org.id.trim() || payload?.scope !== "ORGANIZATION_PROJECTS_ONLY" || !Array.isArray(payload.items)) return null;
  const counts = new Map();
  for (const p of payload.items) if (typeof p?.id==="string") counts.set(p.id,(counts.get(p.id)||0)+1);
  const items = [];
  let incomplete = payload.items.length >= 150;
  for (const p of payload.items) {
    if (!p || p.organizationId !== org.id || typeof p.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(p.id) ||
        typeof p.name !== "string" || !p.name.trim() || counts.get(p.id)!==1) { incomplete = true; continue; }
    items.push({ id: p.id, organizationId: org.id, name: p.name, company: org.displayName || org.name,
      progress: typeof p.progress === "number" && Number.isFinite(p.progress) ? p.progress : null });
  }
  return { items, incomplete };
}
function normalize(input) {
  return typeof input === "string" ? input.toLocaleLowerCase("pl-PL").normalize("NFD")
    .replace(/\p{M}/gu, "").replace(/ł/g, "l").trim().replace(/\s+/g," ") : "";
}
export function findDashboardProjects(org, scopedId, currentProjects, input) {
  if (org?.id !== scopedId || !org || org.status !== "ACTIVE" || !roles.has(org.role) ||
      !currentProjects || currentProjects.scope !== scopedId || currentProjects.role !== org.role || currentProjects.error || !Array.isArray(currentProjects.items)) return [];
  const query = normalize(input);
  if (!query || query.length > 120) return [];
  const terms = query.split(" ");
  return currentProjects.items.filter(p => p?.organizationId === scopedId && typeof p.id === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(p.id) && typeof p.name === "string" && terms.every(term => normalize(p.name).includes(term)))
    .slice(0,8).map(p => ({id:p.id,name:p.name,href:"/company/"+encodeURIComponent(scopedId)+"/investments/"+encodeURIComponent(p.id)}));
}
