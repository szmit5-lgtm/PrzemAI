// Only projects returned by the existing authorized, organization-scoped endpoint.
export function selectQuickProjects(organization, scopedId, projects) {
  if (typeof scopedId !== "string" || !scopedId.trim() || organization?.id !== scopedId ||
      organization?.slug?.toLowerCase() !== "dekonica" || !Array.isArray(projects)) return [];
  const labels = ["mielno", "barwice", "zgorzelec"];
  const eligible = projects.filter(p => p && p.organizationId === scopedId &&
    typeof p.id === "string" && p.id.trim() && typeof p.name === "string");
  const candidates = labels.flatMap(label => {
    const matches = eligible.filter(p => p.name.toLocaleLowerCase("pl-PL")
      .split(/[^\p{L}\p{N}]+/u).includes(label));
    return matches.length === 1 ? matches : [];
  });
  // A single project may mention multiple towns; only show each ID once.
  return candidates.filter((p, index) => candidates.findIndex(c => c.id === p.id) === index);
}
