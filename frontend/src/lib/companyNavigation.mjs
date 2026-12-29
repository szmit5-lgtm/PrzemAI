// Browser selection is a navigation preference only. Every company API must
// continue to authorize its own organization ID on the server.
export function companyIdFromPath(pathname) {
  const match = /^\/company\/([^/]+)(?:\/|$)/.exec(pathname || "");
  if (!match || ["setup", "bank"].includes(match[1])) return "";
  try {
    const id = decodeURIComponent(match[1]);
    return /^[a-zA-Z0-9_-]+$/.test(id) ? id : "";
  } catch { return ""; }
}

export function readCompanySelection(storage) {
  try {
    return storage.getItem("przemai-primary-organization") ||
      storage.getItem("przemai-active-organization") || "";
  } catch { return ""; }
}

export function readSetupSelection(search, storage) {
  const params = new URLSearchParams(search);
  return params.has("firma") ? params.get("firma") || "" : readCompanySelection(storage);
}

export function rememberCompanySelection(storage, id) {
  const previous = readCompanySelection(storage);
  try {
    for (const key of ["przemai-primary-organization", "przemai-active-organization"]) {
      if (id) storage.setItem(key, id);
      else storage.removeItem(key);
    }
  } catch { /* Navigation still works via explicit scoped URLs. */ }
  // Same-tab selection changes do not emit a native storage event.
  if(previous!==(id||"")&&typeof window!=="undefined"&&storage===window.localStorage){
    window.dispatchEvent(new Event("przemai-company-selection"));
  }
}

export function activeCompanyForId(companies, id) {
  return Array.isArray(companies) && id
    ? companies.find(company => company.id === id && company.status === "ACTIVE") || null
    : null;
}

// Do not send corporate navigation to legacy account-wide modules. Only
// existing organization-authorized destinations and shared setup are linked.
export function companyNavDestination(href, id, role) {
  if (!id) return href;
  const base = "/company/" + encodeURIComponent(id);
  switch (href) {
    case "/": return "/";
    case "/chat": return "/chat?firma=" + encodeURIComponent(id);
    case "/agents": return base + "#company-workspace-tabs";
    case "/projects": return base + "/investments";
    case "/company-panel": return base;
    case "/finance": return base + "/finance";
    case "/communication": return base + "/communication";
    case "/agents/sales": return base + "/sales";
    case "/company/setup": return href + "?firma=" + encodeURIComponent(id);
    case "/document": return ["OWNER", "ADMIN"].includes(role) ? base + "/documents" : null;
    case "/tasks": return base + "#company-workspace-tabs";
    case "/settings": return href; // account settings, explicitly labelled
    case "/administracja": return href; // cross-company administrator, explicitly labelled
    default: return null;
  }
}
