"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getProfile, getOrganizations } from "@/lib/api";
import {activeCompanyForId, companyIdFromPath, companyNavDestination, readSetupSelection, rememberCompanySelection} from "@/lib/companyNavigation.mjs";
import {
  LayoutDashboard, MessageSquare, FileText, Mic, History, CheckSquare,
  Brain, Settings, Bot, Wallet, Handshake, Building2, ShieldCheck,
  Menu, X
} from "lucide-react";

const links = [
  {href:"/",label:"Pulpit",icon:LayoutDashboard},
  {href:"/chat",label:"Asystent",icon:MessageSquare},
  {href:"/agents",label:"Agenci",icon:Bot},
  {href:"/projects",label:"Projekty",icon:FileText},
  {href:"/finance",label:"Finanse",icon:Wallet},
  {href:"/agents/sales",label:"Sprzedaż",icon:Handshake},
  {href:"/company/setup",label:"Spółki",icon:Building2},
  {href:"/company-panel",label:"Panel firmy i zespół",icon:Building2},
  {href:"/document",label:"Dokumenty",icon:FileText},
  {href:"/meeting",label:"Spotkania",icon:Mic},
  {href:"/tasks",label:"Zadania",icon:CheckSquare},
  {href:"/history",label:"Historia",icon:History},
  {href:"/memory",label:"Pamięć AI",icon:Brain},
  {href:"/settings",label:"Ustawienia",icon:Settings},
  {href:"/administracja",label:"Administracja",icon:ShieldCheck}
];
const mobilePrimary = ["/","/chat","/agents","/finance"];
const isActive = (pathname, href) => href === "/"
  ? pathname === "/"
  : href === "/agents"
    ? pathname === "/agents" || (pathname.startsWith("/agents/") && !pathname.startsWith("/agents/sales"))
    : pathname === href || pathname.startsWith(href + "/");

export default function Navbar({ vertical = false, organizationId = null }) {
  const pathname = usePathname() || "/";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showAdministration, setShowAdministration] = useState(false);
  const routeId = companyIdFromPath(pathname);
  const sharedSetup = pathname === "/company/setup";
  const [scope, setScope] = useState(null);
  const scopeKey = routeId || organizationId || (sharedSetup ? "setup" : "");
  useEffect(() => {
    if (!scopeKey) return;
    let active = true;
    const requested = routeId || organizationId || readSetupSelection(window.location.search,window.localStorage);
    getOrganizations().then(result => {
      if (!active) return;
      const verified=activeCompanyForId(result?.data,requested);
      if(verified)rememberCompanySelection(window.localStorage,verified.id);
      setScope({key: scopeKey, requested, company: verified});
    }).catch(() => { if (active) setScope({key: scopeKey, requested, company: null}); });
    return () => { active = false; };
  }, [scopeKey, routeId, organizationId]);
  useEffect(() => {
    let active = true;
    getProfile().then(result => {
      if (active) setShowAdministration(result?.user?.email?.trim().toLowerCase() === "p.szmitkowski@dekonica.com");
    }).catch(() => { if (active) setShowAdministration(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { setMobileOpen(false); }, [pathname]);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = event => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);
  const scoped = scope?.key === scopeKey ? scope.company : null;
  const pending = Boolean(scopeKey && scope?.key !== scopeKey);
  const blocked = Boolean(scopeKey && !pending && !scoped && (routeId || organizationId || scope?.requested));
  const visible = links
    .filter(link => link.href !== "/administracja" || showAdministration)
    .flatMap(link => {
      if (pending || blocked) return link.href === "/company/setup" ? [{...link, href: routeId||organizationId ? companyNavDestination(link.href,routeId||organizationId) : link.href, navigationKey: link.href}] : [];
      if(!scoped&&["/projects","/company-panel"].includes(link.href))return [];
      const href = companyNavDestination(link.href, scoped?.id, scoped?.role);
      if (!href) return [];
      let label = link.label;
      if (scoped) {
        if (link.href === "/agents") return []; // task link already covers this workspace
        if (link.href === "/document") label = "Dokumenty spółki";
        if (link.href === "/settings") label = "Ustawienia konta";
        if (link.href === "/administracja") label = "Administracja grupy";
      }
      return [{...link, href, label, navigationKey: link.href}];
    });
  const primary = scoped ? ["/", "/chat", "/finance", "/agents/sales"] : mobilePrimary;
  const dark = pathname === "/" || ["/finance","/agents","/tasks","/chat","/document","/meeting","/history","/memory","/settings","/company","/communication","/administracja"].some(prefix => pathname === prefix || pathname.startsWith(prefix + "/"));

  const navLink = ({ href, label, icon: Icon, navigationKey }, compact = false) => {
    const target = href.split(/[?#]/)[0];
    const active = navigationKey==="/company-panel" ? pathname===target : !href.includes("#") && isActive(pathname, target);
    return <Link key={navigationKey} href={href} prefetch={false} aria-current={active ? "page" : undefined}
      onClick={() => setMobileOpen(false)}
      className={compact
        ? `flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-semibold ${active ? "bg-violet-600/20 text-violet-200" : "text-slate-300 hover:bg-white/10"}`
        : `inline-flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${active
          ? "bg-violet-600 text-white shadow-sm shadow-violet-900/30"
          : dark ? "text-slate-200 hover:bg-white/10" : "text-slate-700 hover:bg-slate-100"}`}>
      <Icon size={compact ? 20 : 18} aria-hidden="true" className="shrink-0"/>
      <span>{label}</span>
    </Link>;
  };
  if (vertical) {
    return <nav aria-label="Nawigacja główna" className="flex flex-col gap-1">
      {visible.map(link => navLink(link))}
    </nav>;
  }
  return <>
    <nav aria-label="Nawigacja główna na dużym ekranie"
      className={`mt-4 mb-6 hidden flex-wrap gap-1 rounded-2xl p-2 lg:flex ${dark ? "border border-white/10 bg-[#111c35]" : "border border-slate-200 bg-white"}`}>
      {visible.map(link => navLink(link))}
    </nav>
    <nav aria-label="Nawigacja mobilna" className="fixed inset-x-0 bottom-0 z-50 border-t border-white/15 bg-[#0b1530]/95 px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 text-white shadow-[0_-12px_32px_rgba(0,0,0,.3)] backdrop-blur-xl lg:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
        {visible.filter(link => primary.includes(link.navigationKey)).map(link => navLink(link, true))}
        <button type="button" aria-expanded={mobileOpen} aria-controls="przemai-more-navigation"
          aria-label={mobileOpen ? "Zamknij więcej opcji" : "Więcej opcji"}
          onClick={() => setMobileOpen(value => !value)}
          className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-semibold ${mobileOpen || visible.some(link => !primary.includes(link.navigationKey) && isActive(pathname, link.href.split(/[?#]/)[0])) ? "bg-violet-600/20 text-violet-200" : "text-slate-300"}`}>
          {mobileOpen ? <X size={20}/> : <Menu size={20}/>}<span>Więcej</span>
        </button>
      </div>
    </nav>
    {mobileOpen && <button type="button" aria-label="Zamknij menu" className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden" onClick={() => setMobileOpen(false)} />}
    {mobileOpen && <div id="przemai-more-navigation" className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-50 max-h-[min(65vh,520px)] overflow-y-auto rounded-2xl border border-white/15 bg-[#111c35] p-3 text-white shadow-2xl lg:hidden">
      <div className="mb-2 flex items-center justify-between px-2">
        <strong className="text-sm">Pozostałe moduły</strong>
        <button type="button" onClick={() => setMobileOpen(false)} aria-label="Zamknij menu" className="rounded-lg p-2 hover:bg-white/10"><X size={18}/></button>
      </div>
      <nav aria-label="Pozostałe moduły" className="grid grid-cols-2 gap-1">
        {visible.filter(link => !primary.includes(link.navigationKey)).map(link => navLink(link))}
      </nav>
    </div>}
  </>;
}
