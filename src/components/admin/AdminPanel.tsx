"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "react-toastify";
import { FaWhatsapp } from "react-icons/fa";
import { FiBell, FiCalendar, FiChevronLeft, FiChevronRight, FiClock, FiExternalLink, FiGrid, FiImage, FiInbox, FiList, FiLogOut, FiMenu, FiPackage, FiPlusCircle, FiSettings, FiTrash2, FiUpload, FiX } from "react-icons/fi";
import type { IconType } from "react-icons";
import { businessProfile, defaultCatalogueImage } from "@/lib/brand";
import { calculateBookingStats } from "@/lib/admin-stats";
import AdminModal from "@/components/admin/AdminModal";
import { isDefaultServiceImage, type ServiceImage } from "@/lib/service-images";
import { isLocalCatalogueImagePath } from "@/lib/catalogue-image-paths";

type Booking = {
  _id: string; reference: string; customer: { name: string; phone?: string; email?: string };
  service: { name: string; description?: string; fullDescription?: string; image?: string; price?: number; priceConfirmed?: boolean; priceLabel?: string; minimumPrice?: number; maximumPrice?: number; isPackage?: boolean; components?: { name: string; price?: number }[]; category?: string };
  items?: { name: string; kind: string; price?: number; priceConfirmed?: boolean }[];
  extras?: { name: string; unitPrice: number; quantity: number; subtotal: number; method: string; componentName?: string }[]; totalPrice?: number; priceNeedsConfirmation?: boolean;
  description: string; preferredDate: string; preferredTime: string; confirmedDate?: string; confirmedStart?: string; confirmedEnd?: string;
  status: string; rejectionReason?: string; createdAt: string; history: { status: string; at: string; by: string; note?: string }[];
  notifications?: { _id: string; type: string; recipient: string; subject: string; status: string; attemptCount: number; attemptedAt?: string; sentAt?: string; lastFailure?: string }[];
};
type Period = { open: string; close: string };
type Day = { weekday: number; enabled: boolean; periods: Period[] };
type TimeBlock = { start: string; end: string };
type BlockedPeriod = TimeBlock & { date: string };
type AdminExtraImage = { _id?: string; id?: string; url: string; publicId?: string; alt: string; isPrimary: boolean; displayOrder: number };
type AdminExtra = { _id: string; key: string; name: string; description: string; fullDescription: string; image: string; images: AdminExtraImage[]; unitPrice?: number; method: "PER_NAIL" | "PER_DESIGN"; displayOrder: number; active: boolean };
const normalizeAdminExtra = (extra: AdminExtra): AdminExtra => ({ ...extra, fullDescription: extra.fullDescription ?? "", image: extra.image ?? defaultCatalogueImage, images: extra.images ?? [] });
type AdminService = { _id: string; name: string; description: string; fullDescription: string; image: string; imagePublicId: string; images: ServiceImage[]; priceLabel: string; price?: number; priceConfirmed: boolean; minimumPrice?: number; maximumPrice?: number; classification: "LASHES" | "NAILS" | "TOES" | "GENERAL"; category: string; displayOrder: number; active: boolean };
type AdminPackage = { _id: string; name: string; description: string; serviceIds: string[]; displayOrder: number; active: boolean };

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const input = "min-h-11 w-full rounded-xl border border-pale-blush bg-surface px-3 text-sm text-dark-text focus:border-brand-pink focus:outline-none focus:ring-2 focus:ring-brand-pink/15 disabled:opacity-50";
type Section = "overview" | "bookings" | "calendar" | "services-list" | "services-add" | "packages" | "extras" | "availability" | "gallery" | "site-settings";
const card = "rounded-3xl border border-soft-border bg-surface p-5 shadow-sm md:p-7";
const sidebarStorageKey = "sbosh-admin-sidebar-expanded";
const primaryBtn = "min-h-11 rounded-xl bg-strong-pink px-5 text-sm font-semibold text-charcoal transition-colors hover:bg-deep-berry disabled:opacity-50";
const secondaryBtn = "min-h-11 rounded-xl border border-soft-border bg-surface px-4 text-sm font-medium text-deep-berry transition-colors hover:bg-pale-blush";
const blankPeriod = (): Period => ({ open: "09:00", close: "17:30" });
const blankWeekly = (): Day[] => dayNames.map((_, weekday) => ({ weekday, enabled: true, periods: [blankPeriod()] }));
const blankService = (): Omit<AdminService, "_id"> => ({ name: "", description: "", fullDescription: "", image: defaultCatalogueImage, imagePublicId: "", images: [], priceLabel: "", category: "Acrylic Nail Sets", classification: "NAILS", priceConfirmed: false, displayOrder: 0, active: true });
const blankExtra = (): Omit<AdminExtra, "_id"> => ({ key: "", name: "", description: "", fullDescription: "", image: defaultCatalogueImage, images: [], unitPrice: undefined, method: "PER_NAIL", displayOrder: 0, active: true });
const sidebarChangeEvent = "sbosh-admin-sidebar-change";

function subscribeSidebar(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(sidebarChangeEvent, listener);
  return () => { window.removeEventListener("storage", listener); window.removeEventListener(sidebarChangeEvent, listener); };
}

function getSidebarExpanded() { return window.localStorage.getItem(sidebarStorageKey) !== "false"; }
function getSidebarExpandedServerSnapshot() { return true; }

async function responseData(response: Response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && window.location.pathname === "/admin") {
      window.location.replace("/admin/login");
    }
    throw new Error(body.error || "The request could not be completed.");
  }
  return body;
}

export default function AdminPanel({ adminName }: { adminName: string }) {
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [bookings, setBookings] = useState<Booking[]>([]); const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState("ALL"); const [query, setQuery] = useState(""); const [dateFilter, setDateFilter] = useState(""); const [serviceFilter, setServiceFilter] = useState("ALL");
  const [page, setPage] = useState(1); const [pages, setPages] = useState(1); const [total, setTotal] = useState(0); const [serviceNames, setServiceNames] = useState<string[]>([]); const [refreshVersion, setRefreshVersion] = useState(0);
  const [section, setSection] = useState<Section>("overview"); const [calendarDate, setCalendarDate] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutLock = useRef(false);
  const sidebarExpanded = useSyncExternalStore(subscribeSidebar, getSidebarExpanded, getSidebarExpandedServerSnapshot);
  const [greeting, setGreeting] = useState("Welcome back"); const [today, setToday] = useState("");
  const notifySuccess = useCallback((message: string) => { setError(""); setNotice(message); if (message) toast.success(message); }, []);
  const notifyError = useCallback((message: string) => { setNotice(""); setError(message); if (message) toast.error(message); }, []);

  useEffect(() => {
    const updateDateAndGreeting = () => {
      const now = new Date();
      const hour = Number(new Intl.DateTimeFormat("en-ZA", { hour: "numeric", hour12: false, timeZone: businessProfile.timezone }).format(now)) % 24;
      setGreeting(hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
      setToday(now.toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", timeZone: businessProfile.timezone }));
    };
    updateDateAndGreeting();
    const interval = window.setInterval(updateDateAndGreeting, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page) });
    if (status !== "ALL") params.set("status", status);
    if (query.trim()) params.set("customer", query.trim());
    if (dateFilter) params.set("date", dateFilter);
    if (serviceFilter !== "ALL") params.set("service", serviceFilter);
    void fetch(`/api/admin/bookings?${params}`).then(responseData).then((data) => { setBookings(data.bookings ?? []); setCounts(data.counts ?? {}); setPages(data.pages ?? 1); setTotal(data.total ?? 0); setServiceNames(data.services ?? []); }).catch((reason: Error) => notifyError(reason.message));
  }, [dateFilter, notifyError, page, query, refreshVersion, serviceFilter, status]);

  async function updateBooking(id: string, payload: Record<string, unknown>) {
    setError(""); setNotice("");
    try {
      const result = await responseData(await fetch(`/api/admin/bookings/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }));
      setRefreshVersion((version) => version + 1); notifySuccess(result.warning || "Booking updated.");
    } catch (reason) { notifyError(reason instanceof Error ? reason.message : "Booking could not be updated."); }
  }

  async function logout() {
    if (logoutLock.current) return;
    logoutLock.current = true;
    setLoggingOut(true);
    let signedOut = false;
    try {
      await responseData(await fetch("/api/admin/logout", { method: "POST" }));
      signedOut = true;
      window.location.replace("/admin/login");
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : "Sign out failed.");
    } finally {
      if (!signedOut) {
        logoutLock.current = false;
        setLoggingOut(false);
      }
    }
  }
  const filtered = bookings;

  const stats = calculateBookingStats(counts);
  const go = (id: Section) => { setSection(id); setError(""); setNotice(""); setMenuOpen(false); };
  const goBookings = (nextStatus: string) => { setStatus(nextStatus); setPage(1); go("bookings"); };
  const toggleSidebar = () => { window.localStorage.setItem(sidebarStorageKey, String(!sidebarExpanded)); window.dispatchEvent(new Event(sidebarChangeEvent)); };
  const statusLabel = (value: string) => (value === "ALL" ? "All" : value.charAt(0) + value.slice(1).toLowerCase());
  const navGroups: { label?: string; items: { id: Section; label: string; Icon: IconType; badge?: number }[] }[] = [
    { items: [{ id: "overview", label: "Overview", Icon: FiGrid }] },
    { label: "Bookings", items: [{ id: "bookings", label: "Booking requests", Icon: FiInbox, badge: stats.pending }, { id: "calendar", label: "Calendar", Icon: FiCalendar }] },
    { label: "Services", items: [{ id: "services-list", label: "All services", Icon: FiList }, { id: "services-add", label: "Add service", Icon: FiPlusCircle }, { id: "packages", label: "Packages", Icon: FiPackage }, { id: "extras", label: "Extras", Icon: FiPlusCircle }] },
    { label: "Studio", items: [{ id: "availability", label: "Opening hours", Icon: FiClock }, { id: "gallery", label: "Gallery photos", Icon: FiImage }, { id: "site-settings", label: "Site settings", Icon: FiSettings }] },
  ];
  const titles: Record<Section, string> = { overview: "Overview", bookings: "Booking requests", calendar: "Calendar", "services-list": "All services", "services-add": "Add a service", packages: "Packages", extras: "Optional extras", availability: "Opening hours", gallery: "Gallery photos", "site-settings": "Site settings" };
  const blurbs: Record<Section, string> = { overview: "Here is how the studio is doing today.", bookings: "Approve, reschedule or reject requests.", calendar: "See appointments day by day.", "services-list": "Everything customers can book. Click Edit to change a service.", "services-add": "Create a new service for customers.", packages: "Bundle services into one booking.", extras: "Manage independently priced booking extras.", availability: "Set opening hours, closed days and breaks.", gallery: "Manage photos shown to customers.", "site-settings": "Keep your studio contact details up to date." };
  const quick: { title: string; text: string; Icon: IconType; onClick: () => void }[] = [
    { title: "Review requests", text: stats.pending ? `${stats.pending} waiting for your answer` : "Nothing waiting right now", Icon: FiInbox, onClick: () => goBookings("PENDING") },
    { title: "Add a service", text: "Create a new service customers can book", Icon: FiPlusCircle, onClick: () => go("services-add") },
    { title: "Today’s calendar", text: "See who is coming in", Icon: FiCalendar, onClick: () => go("calendar") },
  ];

  const pill = "inline-flex min-h-10 items-center gap-2 rounded-full border border-soft-border bg-surface px-3 text-xs font-semibold text-deep-berry transition-colors hover:bg-pale-blush md:px-4";
  const firstName = adminName.trim().split(/\s+/)[0];

  return <div className="min-h-screen bg-pale-blush">
    {menuOpen && <button type="button" aria-label="Close admin menu" onClick={() => setMenuOpen(false)} className="fixed inset-0 z-40 bg-deep-berry/50 backdrop-blur-sm lg:hidden"/>}
    <aside className={`fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col overflow-y-auto bg-gradient-to-b from-deep-berry to-[#35192a] px-4 pb-4 pt-7 text-charcoal shadow-2xl transition-[transform,width] duration-300 ${sidebarExpanded ? "lg:w-[272px]" : "lg:w-[84px]"} ${menuOpen ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0`}>
      <div className={`flex items-start px-2 ${sidebarExpanded ? "justify-between" : "justify-center"}`}>
        <div className={sidebarExpanded ? "" : "lg:hidden"}><p className="font-display text-4xl font-semibold leading-none tracking-[0.14em]">{businessProfile.logo}</p><p className="mt-2 text-[9px] font-medium tracking-[0.4em] text-rose-gold">BEAUTY STUDIO</p></div>
        {!sidebarExpanded && <span className="hidden font-display text-3xl font-semibold text-rose-gold lg:block">SB</span>}
        <button type="button" aria-label={sidebarExpanded ? "Collapse sidebar" : "Expand sidebar"} aria-expanded={sidebarExpanded} onClick={toggleSidebar} className="hidden size-9 shrink-0 place-items-center rounded-full text-charcoal/80 transition-colors hover:bg-white/10 lg:grid">{sidebarExpanded ? <FiChevronLeft aria-hidden="true" size={18}/> : <FiChevronRight aria-hidden="true" size={18}/>}</button>
        <button type="button" aria-label="Close admin menu" onClick={() => setMenuOpen(false)} className="grid size-10 place-items-center rounded-full text-charcoal/80 hover:bg-white/10 lg:hidden"><FiX aria-hidden="true" size={20}/></button>
      </div>
      <div aria-hidden="true" className="gold-rule my-6 opacity-60"/>
      <nav aria-label="Admin sections" className="space-y-1">{navGroups.map((group, index) => <div key={index} className="space-y-1">{group.label && <p className={`px-3 pb-1 pt-5 text-[10px] font-semibold uppercase tracking-[0.22em] text-rose-gold/80 ${sidebarExpanded ? "" : "lg:hidden"}`}>{group.label}</p>}{group.items.map(({ id, label, Icon, badge }) => <button key={id} type="button" onClick={() => go(id)} aria-label={label} title={!sidebarExpanded ? label : undefined} aria-current={section === id ? "page" : undefined} className={`relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm transition-colors ${sidebarExpanded ? "" : "lg:justify-center lg:px-0"} ${section === id ? "bg-white/10 font-semibold text-white" : "text-charcoal/75 hover:bg-white/5 hover:text-white"}`}>{section === id && <span aria-hidden="true" className="absolute -left-4 h-6 w-1 rounded-r-full bg-rose-gold"/>}<Icon aria-hidden="true" size={17}/><span className={`flex-1 text-left ${sidebarExpanded ? "" : "lg:hidden"}`}>{label}</span>{badge ? <span className={`rounded-full bg-rose-gold px-2 py-0.5 text-[10px] font-bold text-deep-berry ${sidebarExpanded ? "" : "lg:hidden"}`}>{badge}</span> : null}</button>)}</div>)}</nav>
      <div className="mt-auto pt-8"><div className={`rounded-2xl border border-white/10 bg-white/5 p-4 ${sidebarExpanded ? "" : "lg:border-transparent lg:bg-transparent lg:px-0"}`}>
        <p className={`text-xs text-charcoal/70 ${sidebarExpanded ? "" : "lg:hidden"}`}>Signed in as</p><p className={`mb-3 text-sm font-semibold ${sidebarExpanded ? "" : "lg:hidden"}`}>{adminName}</p>
        <button type="button" onClick={() => void logout()} disabled={loggingOut} aria-label="Sign out" title={!sidebarExpanded ? "Sign out" : undefined} className={`flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-white/10 text-xs font-semibold transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-50 ${sidebarExpanded ? "" : "lg:px-0"}`}><FiLogOut aria-hidden="true" size={15}/><span className={sidebarExpanded ? "" : "lg:hidden"}>{loggingOut ? "Signing out…" : "Sign out"}</span></button>
      </div></div>
    </aside>

    <div className={sidebarExpanded ? "lg:pl-[272px]" : "lg:pl-[84px]"}>
      <header className="sticky top-0 z-30 flex min-h-[72px] items-center gap-2 border-b border-soft-border/70 bg-brand-white/85 px-3 shadow-sm backdrop-blur-xl sm:gap-3 sm:px-5 md:min-h-[76px] md:px-10">
        <button type="button" aria-label="Open admin menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className="grid size-10 shrink-0 place-items-center rounded-full border border-soft-border bg-surface text-deep-berry lg:hidden"><FiMenu aria-hidden="true" size={19}/></button>
        <div className="min-w-0 flex-1"><p className="truncate font-display text-xl font-semibold leading-tight text-deep-berry sm:text-2xl md:text-3xl">{greeting}, {firstName}</p><p className="truncate text-[11px] text-dark-text/70 sm:text-xs">{today || businessProfile.timezone}</p></div>
        <nav aria-label="Quick links" className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link href="/" target="_blank" rel="noreferrer" aria-label="View website" className={pill}><FiExternalLink aria-hidden="true" size={15}/><span className="hidden md:inline">View website</span></Link>
          <button type="button" aria-label="Open calendar" onClick={() => go("calendar")} className={`${pill} hidden sm:inline-flex`}><FiCalendar aria-hidden="true" size={15}/><span className="hidden md:inline">Calendar</span></button>
          <button type="button" aria-label="Add a service" onClick={() => go("services-add")} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-strong-pink px-3 text-xs font-semibold text-charcoal transition-colors hover:bg-deep-berry sm:gap-2 md:px-4"><FiPlusCircle aria-hidden="true" size={15}/><span className="hidden md:inline">New service</span></button>
          <button type="button" aria-label={`${stats.pending} pending requests`} onClick={() => goBookings("PENDING")} className="relative grid size-10 place-items-center rounded-full border border-soft-border bg-surface text-deep-berry transition-colors hover:bg-pale-blush"><FiBell aria-hidden="true" size={17}/>{stats.pending > 0 && <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-brand-pink px-1 text-[10px] font-bold text-charcoal">{stats.pending}</span>}</button>
          <span aria-hidden="true" className="hidden size-10 place-items-center rounded-full bg-gradient-to-br from-rose-gold to-brand-pink font-display text-xl font-semibold text-deep-berry sm:grid">{businessProfile.logo.charAt(0)}</span>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-5 sm:py-8 md:px-10 md:py-10">
      <div className="mb-6 sm:mb-8"><p className="eyebrow text-brand-pink">Studio admin</p><h1 className="mt-2 font-display text-4xl font-semibold text-deep-berry sm:mt-3 sm:text-5xl">{titles[section]}</h1><p className="mt-2 text-sm text-dark-text/70">{blurbs[section]}</p></div>
      {error && <p role="alert" className="mb-4 rounded-xl border border-error/30 bg-surface p-3 text-sm">{error}</p>}{notice && <p role="status" className="mb-4 rounded-xl border border-brand-pink/25 bg-soft-pink p-3 text-sm text-deep-berry">{notice}</p>}

      {section === "overview" && <div className="space-y-8">
        <section className="relative overflow-hidden rounded-3xl bg-deep-berry p-6 text-charcoal shadow-luxe sm:p-8 md:p-10">
          <div aria-hidden="true" className="absolute -right-16 -top-24 size-80 rounded-full bg-rose-gold/20 blur-3xl"/>
          <p className="eyebrow relative text-rose-gold">Today at the studio</p>
          <h2 className="relative mt-4 max-w-xl font-display text-4xl font-semibold leading-tight sm:text-5xl">{stats.pending ? `${stats.pending} ${stats.pending === 1 ? "request is" : "requests are"} waiting for you` : "You’re all caught up"}</h2>
          <div className="relative mt-7 flex flex-wrap gap-3"><button type="button" onClick={() => goBookings("PENDING")} className="min-h-12 rounded-full bg-brand-white px-6 text-xs font-semibold uppercase tracking-[0.12em] text-deep-berry transition-colors hover:bg-rose-gold sm:px-7">Review requests</button><button type="button" onClick={() => go("calendar")} className="min-h-12 rounded-full border border-charcoal/40 px-6 text-xs font-semibold uppercase tracking-[0.12em] transition-colors hover:border-rose-gold hover:text-rose-gold sm:px-7">Open calendar</button></div>
        </section>
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {([["Pending", stats.pending, "PENDING"], ["Approved", stats.approved, "APPROVED"], ["Completed", stats.completed, "COMPLETED"], ["Upcoming", stats.upcoming, "ALL"]] as const).map(([label, value, filter]) => <button key={label} type="button" onClick={() => goBookings(filter)} className="rounded-2xl border border-soft-border bg-surface p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-luxe"><p className="text-xs font-medium text-dark-text/70">{label}</p><p className="mt-2 font-display text-5xl font-semibold text-deep-berry">{value}</p></button>)}
        </div>
        <div><h2 className="mb-4 font-display text-3xl font-semibold text-deep-berry">What would you like to do?</h2>
          <div className="grid gap-4 md:grid-cols-3">{quick.map(({ title, text, Icon, onClick }) => <button key={title} type="button" onClick={onClick} className="flex items-start gap-4 rounded-2xl border border-soft-border bg-surface p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-rose-gold hover:shadow-luxe"><span className="grid size-11 shrink-0 place-items-center rounded-full bg-pale-blush text-deep-berry"><Icon aria-hidden="true" size={19}/></span><span><b className="block text-deep-berry">{title}</b><span className="mt-1 block text-sm text-dark-text/70">{text}</span></span></button>)}</div>
        </div>
      </div>}

      {section === "bookings" && <>
        <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
          {["ALL", "PENDING", "APPROVED", "REJECTED", "COMPLETED", "CANCELLED"].map((value) => <button key={value} type="button" aria-pressed={status === value} onClick={() => { setStatus(value); setPage(1); }} className={`min-h-10 rounded-full border px-4 text-xs font-semibold transition-colors ${status === value ? "border-strong-pink bg-strong-pink text-charcoal" : "border-soft-border bg-surface text-deep-berry hover:bg-pale-blush"}`}>{statusLabel(value)} · {value === "ALL" ? stats.requests : counts[value] ?? 0}</button>)}
        </div>
        <div className="mb-5 grid gap-3 sm:grid-cols-3"><input placeholder="Search customer, email or reference" aria-label="Search bookings" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} className={input}/><input type="date" aria-label="Filter by requested or confirmed date" value={dateFilter} onChange={(event) => { setDateFilter(event.target.value); setPage(1); }} className={input}/><select aria-label="Filter by service" value={serviceFilter} onChange={(event) => { setServiceFilter(event.target.value); setPage(1); }} className={input}><option value="ALL">All services</option>{serviceNames.map((service) => <option key={service}>{service}</option>)}</select></div>
        <div className="space-y-3">{filtered.map((booking) => <BookingRow key={booking._id} booking={booking} onAction={(payload) => void updateBooking(booking._id, payload)}/>)}</div>
        {!filtered.length && <p className="rounded-2xl border border-dashed border-soft-border bg-surface p-10 text-center text-sm text-dark-text/70">No booking requests match these filters.</p>}
        {total > 0 && <div className="mt-5 flex items-center justify-between text-sm"><span>{total} requests · page {page} of {pages}</span><div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage(page - 1)} className={secondaryBtn}>Previous</button><button disabled={page >= pages} onClick={() => setPage(page + 1)} className={secondaryBtn}>Next</button></div></div>}
      </>}

      {section === "calendar" && <BookingCalendar date={calendarDate} onDate={setCalendarDate}/>}
      {section === "gallery" && <GalleryManager onMessage={notifySuccess} onError={notifyError}/>}
      {section === "site-settings" && <SiteSettingsEditor onMessage={notifySuccess} onError={notifyError}/>}
      {(section === "availability" || section === "services-list" || section === "services-add" || section === "packages" || section === "extras") && <AvailabilityAndServices view={section} onNavigate={go} onMessage={notifySuccess} onError={notifyError}/>}
      </main>
    </div>
  </div>;
}

type ManagedGalleryImage = { _id: string; name: string; image: string };

function GalleryManager({ onMessage, onError }: { onMessage: (message: string) => void; onError: (message: string) => void }) {
  const [images, setImages] = useState<ManagedGalleryImage[]>([]);
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    fetch("/api/admin/gallery").then(responseData).then((data) => setImages(data.images ?? []))
      .catch((reason: Error) => onError(reason.message)).finally(() => setLoading(false));
  }, [onError]);

  async function addPhoto(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!file) { onError("Choose a photo to add to the gallery."); return; }
    setUploading(true);
    const form = new FormData();
    form.set("file", file);
    form.set("name", name);
    try {
      const data = await responseData(await fetch("/api/admin/gallery", { method: "POST", body: form }));
      setImages((current) => [data.image, ...current]);
      setName(""); setFile(null);
      formElement.reset();
      onMessage("Photo added to the gallery.");
    } catch (reason) { onError(reason instanceof Error ? reason.message : "Photo could not be uploaded."); }
    finally { setUploading(false); }
  }

  async function removePhoto(photo: ManagedGalleryImage) {
    if (!window.confirm(`Remove “${photo.name}” from the gallery?`)) return;
    try {
      const data = await responseData(await fetch(`/api/admin/gallery/${photo._id}`, { method: "DELETE" }));
      setImages((current) => current.filter((item) => item._id !== photo._id));
      onMessage(data.storageWarning ? "Photo removed from the gallery. Its stored copy may need cleanup in Cloudinary." : "Photo removed from the gallery.");
    } catch (reason) { onError(reason instanceof Error ? reason.message : "Photo could not be removed."); }
  }

  return <div className="space-y-6">
    <section className={`${card} grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-center`}>
      <div><p className="eyebrow text-brand-pink">Studio moments</p><h2 className="mt-3 font-display text-4xl font-semibold text-deep-berry">Add photos to your gallery</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-dark-text/70">Upload finished nail sets or studio photos. They’ll appear in the public gallery and on the homepage. JPG, PNG, or WebP up to 5 MB.</p></div>
      <form onSubmit={addPhoto} className="space-y-3 rounded-2xl border border-soft-border bg-brand-white p-4">
        <label className="block text-xs font-medium">Photo caption <span className="font-normal text-dark-text/60">(optional)</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="e.g. Soft pink gel set" className={`${input} mt-1`}/></label>
        <label className={`${secondaryBtn} flex cursor-pointer items-center justify-center gap-2`}><FiImage aria-hidden="true"/>{file?.name ?? "Choose a photo"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="sr-only"/></label>
        <button type="submit" disabled={uploading || !file} className={`${primaryBtn} inline-flex w-full items-center justify-center gap-2`}><FiUpload aria-hidden="true"/>{uploading ? "Uploading…" : "Add to gallery"}</button>
      </form>
    </section>
    <section aria-label="Gallery photos" className="space-y-3">
      {loading ? <p aria-live="polite" className={`${card} text-sm text-dark-text/70`}>Loading gallery photos…</p>
        : !images.length ? <div className={`${card} py-12 text-center`}><FiImage aria-hidden="true" className="mx-auto size-9 text-brand-pink"/><p className="mt-3 font-display text-2xl font-semibold text-deep-berry">Your gallery is ready for its first photo</p><p className="mt-1 text-sm text-dark-text/70">Choose a photo above to add it to the customer gallery.</p></div>
          : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{images.map((photo) => <article key={photo._id} className="overflow-hidden rounded-2xl border border-soft-border bg-surface shadow-sm"><div className="relative aspect-square bg-pale-blush"><Image src={photo.image} alt={photo.name} fill sizes="(max-width: 640px) 50vw, (max-width: 1280px) 33vw, 25vw" className="object-cover"/></div><div className="flex items-center justify-between gap-2 p-3"><p className="min-w-0 truncate text-xs font-semibold text-deep-berry">{photo.name}</p><button type="button" onClick={() => void removePhoto(photo)} aria-label={`Remove ${photo.name}`} className="grid size-9 shrink-0 place-items-center rounded-full border border-soft-border text-error transition-colors hover:bg-pale-blush"><FiTrash2 aria-hidden="true" size={15}/></button></div></article>)}</div>}
    </section>
  </div>;
}

type EditableSiteSettings = { phoneNumber: string; whatsappNumber: string; email: string; address: string; mapHref: string };

function SiteSettingsEditor({ onMessage, onError }: { onMessage: (message: string) => void; onError: (message: string) => void }) {
  const [settings, setSettings] = useState<EditableSiteSettings>({ phoneNumber: "27813179144", whatsappNumber: "27813179144", email: "info@sboshsbeautystudio.co.za", address: "12252 Snake Cl, Braamfischerville, Roodepoort, 1725", mapHref: "https://maps.app.goo.gl/JsFF89dMMBNm2P766" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/admin/site-settings").then(responseData).then((data) => setSettings(data.settings))
      .catch((reason: Error) => onError(reason.message)).finally(() => setLoading(false));
  }, [onError]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true);
    try {
      const data = await responseData(await fetch("/api/admin/site-settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(settings) }));
      setSettings(data.settings); onMessage("Site settings saved.");
    } catch (reason) { onError(reason instanceof Error ? reason.message : "Site settings could not be saved."); }
    finally { setSaving(false); }
  }

  return <form onSubmit={save} className={`${card} max-w-3xl`}>
    <p className="eyebrow text-brand-pink">Contact details</p>
    <h2 className="mt-3 font-display text-4xl font-semibold text-deep-berry">Site settings</h2>
    <p className="mb-6 mt-2 text-sm leading-6 text-dark-text/70">These details appear on the website and in customer booking emails. Use international digits for phone numbers, for example 27813179144.</p>
    {loading ? <p aria-live="polite" className="text-sm text-dark-text/70">Loading site settings…</p> : <>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">Phone number<input type="tel" inputMode="tel" required maxLength={24} value={settings.phoneNumber} onChange={(event) => setSettings({ ...settings, phoneNumber: event.target.value })} className={`${input} mt-1`}/></label>
        <label className="text-sm">WhatsApp number<input type="tel" inputMode="tel" required maxLength={24} value={settings.whatsappNumber} onChange={(event) => setSettings({ ...settings, whatsappNumber: event.target.value })} className={`${input} mt-1`}/></label>
        <label className="text-sm sm:col-span-2">Contact email<input type="email" required maxLength={254} value={settings.email} onChange={(event) => setSettings({ ...settings, email: event.target.value })} className={`${input} mt-1`}/></label>
        <label className="text-sm sm:col-span-2">Working address<input type="text" required maxLength={240} value={settings.address} onChange={(event) => setSettings({ ...settings, address: event.target.value })} className={`${input} mt-1`}/></label>
        <label className="text-sm sm:col-span-2">Google Maps link<input type="url" required maxLength={2048} value={settings.mapHref} onChange={(event) => setSettings({ ...settings, mapHref: event.target.value })} className={`${input} mt-1`}/></label>
      </div>
      <button type="submit" disabled={saving} className={`${primaryBtn} mt-6`}>{saving ? "Saving…" : "Save site settings"}</button>
    </>}
  </form>;
}

function BookingRow({ booking, onAction }: { booking: Booking; onAction: (payload: Record<string, unknown>) => void }) {
  const [reason, setReason] = useState("");
  const [confirmedPrice, setConfirmedPrice] = useState("");
  const [priceConfirmedWithCustomer, setPriceConfirmedWithCustomer] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState(booking.confirmedDate || "");
  const [rescheduleTime, setRescheduleTime] = useState(booking.confirmedStart || "");
  const [confirmedDate, setConfirmedDate] = useState(booking.confirmedDate || booking.preferredDate);
  const [confirmedTime, setConfirmedTime] = useState(booking.confirmedStart || booking.preferredTime);
  const dateTime = (date: string, time: string) => date + " at " + time;
  const phoneDigits = (booking.customer.phone || "").replace(/\D/g, "");
  const whatsappNumber = phoneDigits.startsWith("0") ? `27${phoneDigits.slice(1)}` : phoneDigits;
  const whatsappUrl = whatsappNumber.length >= 9 ? `https://wa.me/${whatsappNumber}` : null;
  const statusColor = booking.status === "APPROVED" || booking.status === "COMPLETED"
    ? "border-success/25 bg-success/10 text-success"
    : booking.status === "PENDING"
      ? "border-warning/25 bg-warning/10 text-warning"
      : booking.status === "REJECTED" || booking.status === "CANCELLED"
        ? "border-error/25 bg-error/10 text-error"
        : "border-deep-berry/20 bg-pale-blush text-deep-berry";
  return <details className="overflow-hidden rounded-2xl border border-pale-blush bg-surface shadow-sm">
    <summary className="grid cursor-pointer gap-2 bg-surface p-4 text-sm transition-colors hover:bg-soft-pink md:grid-cols-[1fr_1fr_1fr_1fr_auto] md:items-center"><b className="text-deep-berry">{booking.reference}</b><span>{booking.customer.name}</span><span>{booking.service.name}</span><span>{booking.confirmedDate ? dateTime(booking.confirmedDate, booking.confirmedStart || "") : dateTime(booking.preferredDate, booking.preferredTime)}</span><span className={`w-fit rounded-full border px-2.5 py-1 text-[10px] font-semibold ${statusColor}`}>{booking.status}</span></summary>
    <div className="border-t border-soft-border p-5 text-sm"><div className="grid gap-6 md:grid-cols-2">
      <section><h2 className="mb-2 font-semibold">Customer</h2><p>{booking.customer.name}</p>{booking.customer.email && <p><a className="underline" href={"mailto:" + booking.customer.email}>{booking.customer.email}</a></p>}{booking.customer.phone && <p><a className="underline" href={"tel:" + booking.customer.phone}>{booking.customer.phone}</a></p>}{whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 bg-[#246b46] px-4 py-2.5 text-sm font-semibold text-silver transition-colors hover:bg-[#1b5537] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success"><FaWhatsapp aria-hidden="true" size={18}/>Text them on WhatsApp</a>}<h3 className="mb-2 mt-5 font-semibold">Additional notes</h3><p className="whitespace-pre-wrap leading-6">{booking.description || "No additional notes."}</p></section>
      <section><h2 className="mb-2 font-semibold">Service details at request time</h2><p>{booking.service.category || "Nail care"}</p>{(booking.items?.length ? booking.items : [{ name: booking.service.name, kind: "service", price: booking.service.price, priceConfirmed: booking.service.priceConfirmed }]).map((item, index) => <p key={item.name + index} className="mt-1 text-xs text-dark-text/85">{item.name}{item.priceConfirmed && typeof item.price === "number" ? ` · R${item.price}` : " · price to confirm"}</p>)}{booking.service.components?.map((component, index) => <p key={component.name + index} className="mt-1 text-xs text-dark-text/70">Includes {component.name}{typeof component.price === "number" ? ` · R${component.price}` : " · price to confirm"}</p>)}<p className="mt-2 font-medium">{booking.priceNeedsConfirmation ? "Price needs confirmation with customer" : typeof booking.totalPrice === "number" ? `Total · R${booking.totalPrice}` : booking.service.priceLabel || (booking.service.priceConfirmed && typeof booking.service.price === "number" ? `R${booking.service.price}` : "Price not set")}</p>{booking.extras?.map((extra, index) => <p key={extra.name + index} className="mt-1 text-xs text-dark-text/70">{extra.name}{extra.componentName ? ` · ${extra.componentName}` : ""} · {extra.quantity} {extra.method === "PER_NAIL" ? "nails" : "designs"} × R{extra.unitPrice} = R{extra.subtotal}</p>)}{booking.service.description && <p className="mt-2">{booking.service.description}</p>}{booking.service.fullDescription && <p className="mt-2 whitespace-pre-wrap">{booking.service.fullDescription}</p>}<h3 className="mb-2 mt-5 font-semibold">Appointment and history</h3><p>Requested: {dateTime(booking.preferredDate, booking.preferredTime)}</p>{booking.confirmedDate && <p>Approved: {dateTime(booking.confirmedDate, booking.confirmedStart || "")}–{booking.confirmedEnd}</p>}{booking.rejectionReason && <p className="mt-2">Reason: {booking.rejectionReason}</p>}<ul className="mt-3 space-y-1 text-xs text-dark-text/70">{booking.history?.map((item, index) => <li key={item.status + "-" + index}>{item.status} · {new Date(item.at).toLocaleString("en-ZA", { timeZone: businessProfile.timezone })} · {item.by}{item.note ? " · " + item.note : ""}</li>)}</ul></section>
    </div>
    {booking.notifications?.length ? <section className="mt-5 border-t border-soft-border pt-4"><h3 className="font-semibold">Email history</h3><ul className="mt-2 space-y-2 text-xs">{booking.notifications.map((notice) => <li key={notice._id} className="flex flex-wrap items-center gap-x-3 gap-y-1"><span>{notice.type.replaceAll("_", " ")} · {notice.status} · {notice.recipient || "No recipient"} · {notice.attemptCount} attempt(s)</span>{notice.lastFailure && <span className="text-error">{notice.lastFailure}</span>}{notice.status === "FAILED" && <button onClick={() => onAction({ action: "retry-email", notificationId: notice._id })} className="underline">Retry email</button>}</li>)}</ul></section> : null}
    {booking.status === "PENDING" && <div className="mt-5 flex flex-col gap-3 border-t border-soft-border pt-4"><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs">Approved date<input type="date" value={confirmedDate} onChange={(event) => setConfirmedDate(event.target.value)} className={input + " mt-1"}/></label><label className="text-xs">Approved start time<input type="time" value={confirmedTime} onChange={(event) => setConfirmedTime(event.target.value)} className={input + " mt-1"}/></label></div>{booking.priceNeedsConfirmation && <div className="grid gap-3 border-l-2 border-error bg-soft-pink/50 p-4 sm:grid-cols-[1fr_auto] sm:items-end"><label className="text-xs">Agreed total price (R)<input type="number" min={1} step={1} value={confirmedPrice} onChange={(event) => setConfirmedPrice(event.target.value)} className={input + " mt-1"}/></label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={priceConfirmedWithCustomer} onChange={(event) => setPriceConfirmedWithCustomer(event.target.checked)}/> I confirmed this price with the customer</label></div>}<div className="flex flex-wrap gap-2"><button onClick={() => onAction({ action: "approve", date: confirmedDate, time: confirmedTime, ...(booking.priceNeedsConfirmation ? { confirmedPrice, priceConfirmedWithCustomer } : {}) })} className="bg-strong-pink px-4 py-2 text-charcoal">Approve at selected time</button><input aria-label="Optional rejection reason" placeholder="Optional rejection reason" value={reason} onChange={(event) => setReason(event.target.value)} className={input + " max-w-xs"}/><button onClick={() => onAction({ action: "reject", reason })} className="border border-soft-border px-4 py-2">Reject request</button><button onClick={() => onAction({ action: "cancel" })} className="border border-soft-border px-4 py-2">Cancel request</button></div></div>}
    {booking.status === "APPROVED" && <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-soft-border pt-4"><label className="text-xs">New date<input type="date" value={rescheduleDate} onChange={(event) => setRescheduleDate(event.target.value)} className={input}/></label><label className="text-xs">New time<input type="time" value={rescheduleTime} onChange={(event) => setRescheduleTime(event.target.value)} className={input}/></label><button onClick={() => onAction({ action: "reschedule", date: rescheduleDate, time: rescheduleTime })} className="border border-soft-border px-4 py-2">Reschedule</button><button onClick={() => onAction({ action: "complete" })} className="border border-soft-border px-4 py-2">Mark completed</button><button onClick={() => onAction({ action: "cancel" })} className="border border-soft-border px-4 py-2">Cancel appointment</button></div>}
    </div>
  </details>;
}
function BookingCalendar({ date, onDate }: { date: string; onDate: (date: string) => void }) {
  const chosen = date || new Date().toLocaleDateString("en-CA", { timeZone: businessProfile.timezone });
  const [bookings, setBookings] = useState<Booking[]>([]); const [loadedDate, setLoadedDate] = useState("");
  useEffect(() => { void fetch(`/api/admin/bookings?date=${chosen}&page=1`).then(responseData).then((data) => { setBookings(data.bookings ?? []); setLoadedDate(chosen); }).catch(() => { setBookings([]); setLoadedDate(chosen); }); }, [chosen]);
  const confirmed = bookings.filter((booking) => booking.status === "APPROVED" && booking.confirmedDate === chosen).sort((a, b) => (a.confirmedStart || "").localeCompare(b.confirmedStart || ""));
  const pending = bookings.filter((booking) => booking.status === "PENDING" && booking.preferredDate === chosen);
  return <section className="rounded-3xl border border-soft-border bg-surface p-5 shadow-sm md:p-7"><label className="mb-6 block max-w-xs text-sm font-medium">Appointments on<input type="date" value={chosen} onChange={(event) => onDate(event.target.value)} className={`${input} mt-2`}/></label>{loadedDate !== chosen ? <p className="text-sm text-dark-text/70">Loading appointments…</p> : <div className="grid gap-8 md:grid-cols-2"><div><h2 className="font-display text-3xl">Confirmed appointments</h2>{confirmed.length ? <ul className="mt-4 divide-y divide-soft-border">{confirmed.map((booking) => <li key={booking._id} className="py-3 text-sm"><b>{booking.confirmedStart}–{booking.confirmedEnd}</b> · {booking.customer.name} · {booking.service.name}<span className="block text-xs text-dark-text/70">{booking.reference}</span></li>)}</ul> : <p className="mt-4 text-sm text-dark-text/70">No confirmed appointments for this date.</p>}</div><div><h2 className="font-display text-3xl">Pending requests</h2>{pending.length ? <ul className="mt-4 divide-y divide-soft-border">{pending.map((booking) => <li key={booking._id} className="py-3 text-sm"><b>{booking.preferredTime}</b> · {booking.customer.name} · {booking.service.name}<span className="block text-xs text-dark-text/70">{booking.reference} · request pending, time held for review</span></li>)}</ul> : <p className="mt-4 text-sm text-dark-text/70">No pending requests for this date.</p>}</div></div>}</section>;
}

function AvailabilityAndServices({ view, onNavigate, onMessage, onError }: { view: Section; onNavigate: (section: Section) => void; onMessage: (message: string) => void; onError: (message: string) => void }) {
  const [weekly, setWeekly] = useState(blankWeekly());
  const [schedulePersisted, setSchedulePersisted] = useState(false);
  const [closedDates, setClosedDates] = useState<string[]>([]);
  const [legacyOpeningRules, setLegacyOpeningRules] = useState<{ date: string; periods: Period[] }[]>([]);
  const [blockedPeriods, setBlockedPeriods] = useState<BlockedPeriod[]>([]);
  const [breaks, setBreaks] = useState<TimeBlock[]>([]);
  const [slotMinutes, setSlotMinutes] = useState(30); const [bufferMinutes, setBufferMinutes] = useState(0);
  const [referenceDate, setReferenceDate] = useState(""); const [openTime, setOpenTime] = useState("09:00"); const [closeTime, setCloseTime] = useState("17:30"); const [closedDate, setClosedDate] = useState("");
  const [blockDate, setBlockDate] = useState(""); const [blockStart, setBlockStart] = useState(""); const [blockEnd, setBlockEnd] = useState("");
  const [services, setServices] = useState<AdminService[]>([]); const [servicesLoaded, setServicesLoaded] = useState(false);
  const weekday = referenceDate ? new Date(referenceDate + "T12:00:00Z").getUTCDay() : -1;

  useEffect(() => {
    void fetch("/api/admin/availability").then(responseData).then(({ settings, legacyOpeningRules: legacy = [] }) => {
      if (settings) {
        setSchedulePersisted(true);
        setWeekly((settings.weekly || blankWeekly()).map((day: Record<string, unknown>) => ({ weekday: Number(day.weekday), enabled: Boolean(day.enabled), periods: Array.isArray(day.periods) && day.periods.length ? day.periods : day.open && day.close ? [{ open: String(day.open), close: String(day.close) }] : [blankPeriod()] })));
        const legacyClosed = (settings.exceptions || []).filter((item: Record<string, unknown>) => !item.enabled).map((item: Record<string, unknown>) => String(item.date));
        setClosedDates([...new Set([...(settings.blockedDates || []), ...legacyClosed])]);
        setBlockedPeriods(settings.blockedPeriods || []);
        setBreaks(settings.breaks || (settings.breakStart && settings.breakEnd ? [{ start: settings.breakStart, end: settings.breakEnd }] : []));
        setSlotMinutes(settings.slotMinutes || 30); setBufferMinutes(settings.bufferMinutes || 0);
      } else setSchedulePersisted(false);
      setLegacyOpeningRules(legacy);
    }).catch((reason: Error) => onError(reason.message));
    void fetch("/api/admin/services").then(responseData).then(({ services: rows }) => setServices(rows)).catch((reason: Error) => onError(reason.message)).finally(() => setServicesLoaded(true));
  }, [onError]);

  async function saveAvailability(nextWeekly = weekly, nextClosed = closedDates) {
    onError("");
    try {
      await responseData(await fetch("/api/admin/availability", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ weekly: nextWeekly, blockedDates: nextClosed, blockedPeriods, breaks, slotMinutes, bufferMinutes }) }));
      setWeekly(nextWeekly); setClosedDates(nextClosed); setSchedulePersisted(true); onMessage("Availability saved.");
    } catch (reason) { onError(reason instanceof Error ? reason.message : "Availability could not be saved."); }
  }
  function dateForWeekday(target: number) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: businessProfile.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const current = new Date(today + "T12:00:00Z"); current.setUTCDate(current.getUTCDate() + ((target - current.getUTCDay() + 7) % 7));
    return current.toISOString().slice(0, 10);
  }
  async function saveRecurringDay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (weekday < 0 || !openTime || !closeTime || closeTime <= openTime) { onError("Choose a date and a valid opening and closing time."); return; }
    const next = weekly.map((item) => item.weekday === weekday ? { weekday, enabled: true, periods: [{ open: openTime, close: closeTime }] } : item);
    await saveAvailability(next);
  }
  function editDay(day: Day) {
    setReferenceDate(dateForWeekday(day.weekday));
    const existing = day.periods || [];
    setOpenTime(existing[0]?.open || "09:00");
    setCloseTime(existing[existing.length - 1]?.close || "17:30");
  }
  async function removeDay(day: Day) {
    const next = weekly.map((item) => item.weekday === day.weekday ? { ...item, enabled: false, periods: [blankPeriod()] } : item);
    await saveAvailability(next);
  }
  async function toggleClosedDate(date: string, remove = false) {
    const next = remove ? closedDates.filter((item) => item !== date) : [...new Set([...closedDates, date])];
    await saveAvailability(weekly, next);
  }

  return <div className="grid items-start gap-8">
    {view === "availability" && <div className="space-y-6">
      <section className="rounded-3xl border border-soft-border bg-surface p-5 shadow-sm md:p-7">
        <h2 className="font-display text-4xl">Regular weekly availability</h2>
        <p className="mb-5 mt-2 text-sm text-dark-text/70">Select a reference date to set the hours that repeat every week for that weekday. All times use {businessProfile.timezone}.</p>
        {!schedulePersisted && <p className="mb-4 border-l-2 border-brand-pink bg-soft-pink/60 p-3 text-sm">Default hours are shown. Save the schedule to store them in the database.</p>}
        <div className="space-y-2">{weekly.filter((day) => day.enabled).sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7)).map((day) => {
          const periods = day.periods || [];
          const label = periods.map((period) => period.open + "–" + period.close).join(", ");
          return <div key={day.weekday} className="flex flex-wrap items-center justify-between gap-3 border-b border-soft-border py-3 text-sm"><span><b>{dayNames[day.weekday]}</b><span className="ml-3 text-dark-text/70">{label}</span>{periods.length > 1 && <span className="ml-2 text-xs text-error">Multiple periods · review this schedule</span>}</span><span className="flex gap-3"><button type="button" onClick={() => editDay(day)} className="underline">Edit</button><button type="button" onClick={() => void removeDay(day)} className="underline">Remove</button></span></div>;
        })}{!weekly.some((day) => day.enabled) && <p className="py-3 text-sm text-dark-text/70">No weekly hours saved yet.</p>}</div>
        <form onSubmit={saveRecurringDay} className="mt-6 border-t border-soft-border pt-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs">Reference date<input type="date" required value={referenceDate} onChange={(event) => setReferenceDate(event.target.value)} className={input + " mt-1"}/></label>
            <label className="text-xs">Opens<input type="time" required value={openTime} onChange={(event) => setOpenTime(event.target.value)} className={input + " mt-1"}/></label>
            <label className="text-xs">Closes<input type="time" required value={closeTime} onChange={(event) => setCloseTime(event.target.value)} className={input + " mt-1"}/></label>
          </div>
          {weekday >= 0 && <p className="mt-3 text-sm text-deep-berry">This schedule will repeat every {dayNames[weekday]}.</p>}
          <button type="submit" className="mt-4 bg-strong-pink px-4 py-2.5 text-sm text-charcoal">Save weekly schedule</button>
        </form>
      </section>

      <section className="rounded-3xl border border-soft-border bg-surface p-5 shadow-sm md:p-7">
        <h2 className="font-display text-4xl">Closed dates</h2><p className="mt-2 text-sm text-dark-text/70">Choose specific dates when the studio will not operate. The normal weekly hours return the following week.</p>
        <div className="mt-4 flex gap-2"><input aria-label="Date the studio is closed" type="date" value={closedDate} onChange={(event) => setClosedDate(event.target.value)} className={input}/><button type="button" onClick={() => { if (closedDate) void toggleClosedDate(closedDate).then(() => setClosedDate("")); }} className="shrink-0 border border-soft-border px-3 text-sm">Add closed date</button></div>
        <ul className="mt-3 space-y-2 text-sm">{closedDates.sort().map((date) => <li key={date} className="flex items-center justify-between border-b border-soft-border py-2">{date}<button type="button" onClick={() => void toggleClosedDate(date, true)} className="underline">Remove</button></li>)}</ul>
        {!closedDates.length && <p className="mt-3 text-xs text-dark-text/70">No closed dates added.</p>}
      </section>

      {legacyOpeningRules.length > 0 && <aside className="border-l-4 border-error bg-surface p-4 text-sm"><b>Review older opening schedules</b><p className="mt-1">These one-time opening rules are saved for review and do not create bookable hours. Recreate the relevant weekday as a recurring schedule if it should continue.</p><ul className="mt-2 list-inside list-disc">{legacyOpeningRules.map((rule) => <li key={rule.date}>{rule.date}: {rule.periods.map((period) => period.open + "–" + period.close).join(", ") || "hours not recorded"}</li>)}</ul></aside>}

      <section className="rounded-3xl border border-soft-border bg-surface p-5 shadow-sm md:p-7">
        <h2 className="font-display text-3xl">Scheduling restrictions</h2><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Time between offered appointments (minutes)<input type="number" min={5} max={480} step={5} value={slotMinutes} onChange={(event) => setSlotMinutes(Number(event.target.value))} className={input + " mt-2"}/></label><label className="text-sm">Buffer between visits (minutes)<input type="number" min={0} max={240} step={5} value={bufferMinutes} onChange={(event) => setBufferMinutes(Number(event.target.value))} className={input + " mt-2"}/></label></div>
        <PeriodEditor heading="Break periods" periods={breaks} onChange={setBreaks}/>
        <div className="mt-5 border-t border-soft-border pt-4"><h3 className="font-semibold">Blocked appointment periods</h3><div className="mt-3 grid gap-2 sm:grid-cols-3"><input aria-label="Blocked period date" type="date" value={blockDate} onChange={(event) => setBlockDate(event.target.value)} className={input}/><input aria-label="Blocked period starts" type="time" value={blockStart} onChange={(event) => setBlockStart(event.target.value)} className={input}/><input aria-label="Blocked period ends" type="time" value={blockEnd} onChange={(event) => setBlockEnd(event.target.value)} className={input}/></div><button type="button" onClick={() => { if (blockDate && blockStart && blockEnd) { setBlockedPeriods([...blockedPeriods, { date: blockDate, start: blockStart, end: blockEnd }]); setBlockStart(""); setBlockEnd(""); } }} className="mt-2 border border-soft-border px-3 py-2 text-xs">Add blocked period</button><ul className="mt-2 space-y-1 text-xs">{blockedPeriods.map((item, index) => <li key={item.date + item.start + index} className="flex gap-2">{item.date} · {item.start}–{item.end}<button type="button" onClick={() => setBlockedPeriods(blockedPeriods.filter((_, i) => i !== index))} className="underline">Remove</button></li>)}</ul></div>
        <button type="button" onClick={() => void saveAvailability()} className="mt-6 bg-strong-pink px-5 py-3 text-sm text-charcoal">Save scheduling settings</button>
      </section>
    </div>}
    {view !== "availability" && <ServiceEditor view={view} services={services} loaded={servicesLoaded} setServices={setServices} onNavigate={onNavigate} onMessage={onMessage} onError={onError}/>}
  </div>;
}
function PeriodEditor({ heading, periods, onChange }: { heading: string; periods: TimeBlock[]; onChange: (periods: TimeBlock[]) => void }) {
  return <div className="mt-5 border-t border-soft-border pt-5"><h3 className="font-semibold">{heading}</h3><div className="mt-3 space-y-2">{periods.map((period, index) => <div key={index} className="grid grid-cols-[1fr_1fr_auto] gap-2"><label className="text-xs">Starts<input type="time" value={period.start} onChange={(event) => onChange(periods.map((item, i) => i === index ? { ...item, start: event.target.value } : item))} className={`${input} mt-1`}/></label><label className="text-xs">Ends<input type="time" value={period.end} onChange={(event) => onChange(periods.map((item, i) => i === index ? { ...item, end: event.target.value } : item))} className={`${input} mt-1`}/></label><button type="button" onClick={() => onChange(periods.filter((_, i) => i !== index))} className="mt-5 px-2 text-xs underline">Remove</button></div>)}</div><button type="button" onClick={() => onChange([...periods, { start: "13:00", end: "14:00" }])} className="mt-2 text-xs font-semibold text-deep-berry underline">Add {heading.toLowerCase()}</button></div>;
}

function ServiceEditor({ view, services, loaded, setServices, onNavigate, onMessage, onError }: { view: Section; services: AdminService[]; loaded: boolean; setServices: React.Dispatch<React.SetStateAction<AdminService[]>>; onNavigate: (section: Section) => void; onMessage: (message: string) => void; onError: (message: string) => void }) {
  const [draft, setDraft] = useState(blankService());
  const [createImage, setCreateImage] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [editingService, setEditingService] = useState<AdminService | null>(null);
  const [serviceDraft, setServiceDraft] = useState<AdminService | null>(null);
  const [galleryOrderDraft, setGalleryOrderDraft] = useState<Array<{ id: string; displayOrder: number }>>([]);
  const [saving, setSaving] = useState(false);
  const [galleryOperation, setGalleryOperation] = useState<"upload" | "order" | "promote" | "remove" | null>(null);
  const [deletingService, setDeletingService] = useState<AdminService | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");
  const createLock = useRef(false);
  const serviceLock = useRef(false);
  const imageLock = useRef(false);

  async function uploadImage(serviceId: string, file: File) {
    const form = new FormData();
    form.set("file", file);
    return responseData(await fetch(`/api/admin/services/${serviceId}/image`, { method: "POST", body: form }));
  }

  async function createService(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createLock.current) return;
    createLock.current = true;
    setCreating(true);
    onError("");
    let created: AdminService | null = null;
    try {
      const data = await responseData(await fetch("/api/admin/services", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) }));
      created = data.service as AdminService;
      setServices((current) => [...current.filter((item) => item._id !== created?._id), created!].sort((a, b) => a.displayOrder - b.displayOrder));
      if (createImage) {
        try {
          const imageData = await uploadImage(created._id, createImage);
          created = { ...created, ...imageData.service };
          setServices((current) => current.map((item) => item._id === created?._id ? created! : item));
        } catch (reason) {
          setDraft(blankService());
          setCreateImage(null);
          onNavigate("services-list");
          onError(`Service was created, but its image could not be uploaded: ${reason instanceof Error ? reason.message : "Image upload failed."}`);
          return;
        }
      }
      setDraft(blankService());
      setCreateImage(null);
      onMessage(createImage ? "Service and image created." : "Service created.");
      onNavigate("services-list");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Service could not be created.");
    } finally {
      createLock.current = false;
      setCreating(false);
    }
  }

  function openService(item: AdminService) {
    setEditingService(item);
    setServiceDraft({ ...item });
    setGalleryOrderDraft((item.images ?? []).filter((image) => !image.isPrimary).map(({ id, displayOrder }) => ({ id, displayOrder })));
  }

  function applyImageService(updated: Pick<AdminService, "_id" | "image" | "imagePublicId" | "images">) {
    setEditingService((current) => current ? { ...current, ...updated } : current);
    setServiceDraft((current) => current ? { ...current, ...updated } : current);
    setServices((current) => current.map((item) => item._id === updated._id ? { ...item, ...updated } : item));
    setGalleryOrderDraft(updated.images.filter((image) => !image.isPrimary).map(({ id, displayOrder }) => ({ id, displayOrder })));
  }

  async function saveService(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!serviceDraft || serviceLock.current || imageLock.current) return;
    serviceLock.current = true;
    setSaving(true);
    onError("");
    try {
      const { _id, ...fields } = serviceDraft;
      const data = await responseData(await fetch("/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fields, id: _id }) }));
      const updated = data.service as AdminService;
      setServices((current) => current.map((item) => item._id === _id ? updated : item));
      setEditingService(null);
      setServiceDraft(null);
      setGalleryOrderDraft([]);
      onMessage("Service saved.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Service could not be saved.");
    } finally {
      serviceLock.current = false;
      setSaving(false);
    }
  }

  async function uploadGalleryImages(files: File[]) {
    if (!editingService || !files.length || imageLock.current || serviceLock.current) return;
    const remainingSlots = Math.max(0, 3 - (serviceDraft?.images.length ?? 0));
    if (files.length > remainingSlots) {
      onError(`A service can have one primary image and up to two gallery images. Select no more than ${remainingSlots} additional photo${remainingSlots === 1 ? "" : "s"}.`);
      return;
    }
    imageLock.current = true;
    setGalleryOperation("upload");
    onError("");
    let uploadedCount = 0;
    let failure: unknown;
    try {
      for (const file of files) {
        const form = new FormData();
        form.set("file", file);
        try {
          const data = await responseData(await fetch(`/api/admin/services/${editingService._id}/images`, { method: "POST", body: form }));
          applyImageService(data.service as Pick<AdminService, "_id" | "image" | "imagePublicId" | "images">);
          uploadedCount += 1;
        } catch (reason) {
          failure = reason;
          break;
        }
      }
      if (failure) {
        const message = failure instanceof Error ? failure.message : "Image upload failed.";
        onError(uploadedCount ? `${uploadedCount} image${uploadedCount === 1 ? "" : "s"} added, but another image could not be uploaded: ${message}` : message);
      } else {
        onMessage(`${uploadedCount} gallery image${uploadedCount === 1 ? "" : "s"} added.`);
      }
    } finally {
      imageLock.current = false;
      setGalleryOperation(null);
    }
  }

  async function promoteImage(imageId: string) {
    if (!editingService || imageLock.current || serviceLock.current) return;
    imageLock.current = true;
    setGalleryOperation("promote");
    onError("");
    try {
      const data = await responseData(await fetch(`/api/admin/services/${editingService._id}/images`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "promote", imageId }),
      }));
      applyImageService(data.service as Pick<AdminService, "_id" | "image" | "imagePublicId" | "images">);
      onMessage("Primary image updated.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Primary image could not be changed.");
    } finally {
      imageLock.current = false;
      setGalleryOperation(null);
    }
  }

  async function saveGalleryOrder() {
    if (!editingService || imageLock.current || serviceLock.current) return;
    imageLock.current = true;
    setGalleryOperation("order");
    onError("");
    try {
      const data = await responseData(await fetch(`/api/admin/services/${editingService._id}/images`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "order", images: galleryOrderDraft }),
      }));
      applyImageService(data.service as Pick<AdminService, "_id" | "image" | "imagePublicId" | "images">);
      onMessage("Gallery order saved.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Gallery order could not be saved.");
    } finally {
      imageLock.current = false;
      setGalleryOperation(null);
    }
  }

  async function removeServiceImage(imageId: string) {
    if (!editingService || imageLock.current || serviceLock.current) return;
    imageLock.current = true;
    setGalleryOperation("remove");
    onError("");
    try {
      const data = await responseData(await fetch(`/api/admin/services/${editingService._id}/images?imageId=${encodeURIComponent(imageId)}`, { method: "DELETE" }));
      applyImageService(data.service as Pick<AdminService, "_id" | "image" | "imagePublicId" | "images">);
      onMessage(data.warning ? `Image removed. ${data.warning}` : "Image removed.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Service image could not be removed.");
    } finally {
      imageLock.current = false;
      setGalleryOperation(null);
    }
  }

  async function confirmDeleteService() {
    if (!deletingService || deleting) return;
    setDeleting(true);
    onError("");
    try {
      const data = await responseData(await fetch(`/api/admin/services?id=${deletingService._id}`, { method: "DELETE" }));
      setServices((current) => data.deleted ? current.filter((item) => item._id !== deletingService._id) : current.map((item) => item._id === deletingService._id ? data.service : item));
      onMessage(data.archived ? "Service archived to preserve booking history." : data.warning ? `Service deleted. ${data.warning}` : "Service deleted.");
      setDeletingService(null);
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Service could not be removed.");
    } finally {
      setDeleting(false);
    }
  }

  async function toggleActive(service: AdminService) {
    const { _id, ...fields } = service;
    try {
      const data = await responseData(await fetch("/api/admin/services", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fields, id: _id, active: !service.active }) }));
      setServices((current) => current.map((item) => item._id === _id ? data.service : item));
      onMessage(service.active ? "Service deactivated." : "Service reactivated.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Service status could not be changed.");
    }
  }

  if (view === "extras") return <ExtraEditor onMessage={onMessage} onError={onError}/>;
  if (view === "packages") return <PackageEditor services={services} onMessage={onMessage} onError={onError}/>;
  if (view === "services-add") return <form onSubmit={createService} className={card}>
    <h2 className="font-display text-4xl font-semibold text-deep-berry">New service</h2>
    <p className="mb-6 mt-2 text-sm text-dark-text/70">Fill in what customers should see before they book. Add a photo now or after saving.</p>
    <fieldset disabled={creating} className="min-w-0 space-y-5 border-0 p-0">
      <ServiceFields value={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}/>
      <label className="block text-xs">Service image <span className="text-dark-text/60">(JPG, PNG or WebP up to 5 MB)</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setCreateImage(event.target.files?.[0] ?? null)} className="mt-2 block w-full text-sm"/></label>
    </fieldset>
    <div className="mt-6 flex flex-wrap gap-3"><button disabled={creating} className={primaryBtn}>{creating ? createImage ? "Creating service and uploading image…" : "Creating…" : "Create service"}</button><button type="button" disabled={creating} onClick={() => onNavigate("services-list")} className={secondaryBtn}>Cancel</button></div>
  </form>;

  const imageList = serviceDraft?.images ?? [];
  const galleryImages = imageList.filter((image) => !image.isPrimary);
  const galleryOrderChanged = galleryImages.some((image) => galleryOrderDraft.find((entry) => entry.id === image.id)?.displayOrder !== image.displayOrder);
  const shown = services.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()));
  const categories = [...new Set(shown.map((item) => item.category || "Other"))];
  return <section className="space-y-6">
    <div className="flex flex-wrap items-center gap-3"><input type="search" aria-label="Search services" placeholder="Search services" value={search} onChange={(event) => setSearch(event.target.value)} className={`${input} max-w-sm`}/><span className="text-sm text-dark-text/70">{shown.length} {shown.length === 1 ? "service" : "services"}</span><button type="button" onClick={() => onNavigate("services-add")} className={`${primaryBtn} ml-auto inline-flex items-center gap-2`}><FiPlusCircle aria-hidden="true"/>Add service</button></div>
    {loaded && !shown.length && <p className="rounded-2xl border border-dashed border-soft-border bg-surface p-10 text-center text-sm text-dark-text/70">{services.length ? "No services match your search." : "No services yet. Add your first one."}</p>}
    {categories.map((category) => <div key={category}>
      <h2 className="eyebrow mb-3 text-brand-pink">{category}</h2>
      <div className="space-y-3">{shown.filter((item) => (item.category || "Other") === category).map((service) => <article key={service._id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-soft-border bg-surface p-3 shadow-sm">
        <div className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-brand-white"><Image src={service.image || defaultCatalogueImage} alt="" fill sizes="64px" unoptimized className="object-contain p-1.5"/></div>
        <div className="min-w-0 flex-1"><p className="truncate font-semibold text-deep-berry">{service.name}</p><p className="text-xs text-dark-text/70">{service.priceConfirmed && service.price != null ? `R${service.price}` : "Price to confirm"}</p></div>
        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${service.active ? "border-success/25 bg-success/10 text-success" : "border-soft-border bg-pale-blush text-dark-text/70"}`}>{service.active ? "Active" : "Inactive"}</span>
        <button type="button" onClick={() => openService(service)} className={secondaryBtn}>Edit</button>
        <button type="button" onClick={() => void toggleActive(service)} className={secondaryBtn}>{service.active ? "Deactivate" : "Reactivate"}</button>
        <button type="button" onClick={() => setDeletingService(service)} className={secondaryBtn}>Delete or archive</button>
      </article>)}</div>
    </div>)}
    <AdminModal open={Boolean(editingService && serviceDraft)} title="Edit service" description="Update the service catalogue details and image gallery." dirty={Boolean(serviceDraft && editingService && (JSON.stringify(serviceDraft) !== JSON.stringify(editingService) || galleryOrderChanged))} busy={saving || galleryOperation !== null} onClose={() => { setEditingService(null); setServiceDraft(null); setGalleryOrderDraft([]); }}>
      {serviceDraft && <form onSubmit={saveService}>
        <ServiceFields value={serviceDraft} onChange={(patch) => setServiceDraft((current) => current ? { ...current, ...patch } : current)}/>
        <section aria-label="Service image gallery" className="mt-5 rounded-2xl border border-soft-border bg-pale-blush/60 p-4 sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><p className="text-sm font-semibold text-deep-berry">Service image gallery</p><p className="mt-1 text-xs leading-5 text-dark-text/70">The primary image appears first. Add up to two supporting photos, choose a primary, or set gallery order.</p></div>
            <label className={`${secondaryBtn} inline-flex cursor-pointer items-center gap-2 ${galleryOperation || imageList.length >= 3 ? "pointer-events-none opacity-50" : ""}`}><FiUpload aria-hidden="true"/>{galleryOperation === "upload" ? "Uploading…" : "Add photos"}<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={Boolean(galleryOperation) || saving || imageList.length >= 3} onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void uploadGalleryImages(files); }} className="sr-only"/></label>
          </div>
          {imageList.length ? <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {imageList.map((image) => {
              const isPrimary = image.isPrimary;
              const order = galleryOrderDraft.find((entry) => entry.id === image.id)?.displayOrder ?? image.displayOrder;
              return <article key={image.id} className={`overflow-hidden rounded-xl border bg-surface shadow-sm ${isPrimary ? "border-brand-pink ring-1 ring-brand-pink/30" : "border-soft-border"}`}>
                <div className="relative aspect-[4/3] bg-pale-blush">
                  <Image src={image.url || defaultCatalogueImage} alt={image.alt || `${serviceDraft.name} image`} fill sizes="(max-width: 640px) 50vw, (max-width: 1280px) 33vw, 25vw" className={image.url === defaultCatalogueImage ? "object-contain p-4" : "object-cover"}/>
                  <span className={`absolute left-2 top-2 rounded-full px-2.5 py-1 text-[10px] font-semibold shadow-sm ${isPrimary ? "bg-deep-berry text-white" : "bg-surface/95 text-deep-berry"}`}>{isPrimary ? "Primary" : `Gallery · ${order}`}</span>
                </div>
                <div className="space-y-2 p-2.5">
                  {!isPrimary && <label className="flex items-center justify-between gap-2 text-[11px] text-dark-text/75">Display order<input type="number" min={1} max={10000} step={1} value={Number.isFinite(order) ? order : ""} disabled={Boolean(galleryOperation) || saving} onChange={(event) => setGalleryOrderDraft((current) => current.map((entry) => entry.id === image.id ? { ...entry, displayOrder: event.target.value === "" ? Number.NaN : Number(event.target.value) } : entry))} aria-label={`Display order for ${image.alt || serviceDraft.name}`} className={`${input} min-h-9 w-20 px-2 text-center`}/></label>}
                  {!isPrimary && <button type="button" disabled={Boolean(galleryOperation) || saving} onClick={() => void promoteImage(image.id)} className="min-h-9 w-full rounded-lg border border-brand-pink/35 px-2 text-xs font-semibold text-deep-berry transition-colors hover:bg-pale-blush disabled:opacity-50">{galleryOperation === "promote" ? "Updating…" : "Make primary"}</button>}
                  {(!isPrimary || !isDefaultServiceImage(image)) && <button type="button" disabled={Boolean(galleryOperation) || saving} onClick={() => void removeServiceImage(image.id)} aria-label={`Remove ${isPrimary ? "primary" : "gallery"} image ${image.alt || serviceDraft.name}`} className="min-h-9 w-full rounded-lg px-2 text-xs font-medium text-error transition-colors hover:bg-error/5 disabled:opacity-50">{galleryOperation === "remove" ? "Removing…" : "Remove image"}</button>}
                </div>
              </article>;
            })}
          </div> : <p className="mt-4 rounded-xl border border-dashed border-soft-border bg-surface px-4 py-6 text-center text-sm text-dark-text/70">No service images yet. Add a photo to make it the primary image.</p>}
          {galleryImages.length > 0 && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-soft-border pt-4">
            <p className="text-xs text-dark-text/70">Gallery numbers must be unique positive whole numbers.</p>
            <button type="button" disabled={!galleryOrderChanged || Boolean(galleryOperation) || saving} onClick={() => void saveGalleryOrder()} className={`${primaryBtn} min-h-10 px-4 text-xs`}>{galleryOperation === "order" ? "Saving order…" : "Save gallery order"}</button>
          </div>}
        </section>
        <div className="mt-6"><button type="submit" disabled={saving || Boolean(galleryOperation)} className={primaryBtn}>{saving ? "Saving…" : "Save Changes"}</button></div>
      </form>}
    </AdminModal>
    <AdminModal open={Boolean(deletingService)} title="Remove service?" description={deletingService ? `Remove ${deletingService.name}? Services with booking or package references will be archived.` : undefined} busy={deleting} showCancel={false} onClose={() => setDeletingService(null)}>
      <div className="flex justify-end gap-2"><button type="button" disabled={deleting} onClick={() => setDeletingService(null)} className={secondaryBtn}>Cancel</button><button type="button" disabled={deleting} onClick={() => void confirmDeleteService()} className="min-h-11 rounded-xl bg-deep-berry px-5 text-sm font-semibold text-white disabled:opacity-50">{deleting ? "Removing…" : "Confirm removal"}</button></div>
    </AdminModal>
  </section>;
}

function ServiceFields({ value, onChange }: { value: Partial<AdminService>; onChange: (patch: Partial<AdminService>) => void }) {
  return <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-xs">Service name<input required minLength={2} maxLength={100} value={value.name || ""} onChange={(event) => onChange({ name: event.target.value })} className={input + " mt-1"}/></label>
    <label className="text-xs">Category<input required minLength={2} maxLength={80} value={value.category || ""} onChange={(event) => onChange({ category: event.target.value })} className={input + " mt-1"}/></label>
    <label className="text-xs">Display order<input type="number" min={0} max={10000} value={value.displayOrder ?? 0} onChange={(event) => onChange({ displayOrder: Number(event.target.value) })} className={input + " mt-1"}/></label>
    <label className="text-xs">Price (R)<input type="number" min={1} step={1} value={value.price ?? ""} onChange={(event) => onChange({ price: event.target.value === "" ? undefined : Number(event.target.value) })} className={input + " mt-1"}/></label>
    <label className="text-xs sm:col-span-2">Short description<textarea maxLength={500} rows={2} value={value.description || ""} onChange={(event) => onChange({ description: event.target.value })} className="mt-1 w-full rounded-lg border border-soft-border bg-surface p-3 text-sm"/></label>
    <label className="text-xs sm:col-span-2">Full description<textarea maxLength={3000} rows={4} value={value.fullDescription || ""} onChange={(event) => onChange({ fullDescription: event.target.value })} className="mt-1 w-full rounded-lg border border-soft-border bg-surface p-3 text-sm"/></label>
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={value.priceConfirmed === true} disabled={value.price == null} onChange={(event) => onChange({ priceConfirmed: event.target.checked })}/> Price confirmed for customers</label>
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={value.active !== false} onChange={(event) => onChange({ active: event.target.checked })}/> Service is active</label>
    <p className="text-[11px] text-dark-text/70 sm:col-span-2">Leave the price unconfirmed until the business approves it. Customers will see that the final price needs studio confirmation.</p>
  </div>;
}

function ExtraEditor({ onMessage, onError }: { onMessage: (message: string) => void; onError: (message: string) => void }) {
  const [extras, setExtras] = useState<AdminExtra[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [selected, setSelected] = useState<AdminExtra | null>(null);
  const [draft, setDraft] = useState(blankExtra());
  const [newImagePath, setNewImagePath] = useState("");
  const [newImageFile, setNewImageFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingExtra, setDeletingExtra] = useState<AdminExtra | null>(null);
  const [deleting, setDeleting] = useState(false);
  const saveLock = useRef(false);
  function updateExtraImages(images: AdminExtraImage[]) {
    const primary = images.find((image) => image.isPrimary);
    setDraft((current) => ({ ...current, images, image: primary?.url ?? defaultCatalogueImage }));
  }
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/admin/extras", { signal: controller.signal }).then(responseData).then((data) => setExtras((data.extras ?? []).map(normalizeAdminExtra))).catch((reason: Error) => { if (!controller.signal.aborted) onError(reason.message); }).finally(() => { if (!controller.signal.aborted) setLoaded(true); });
    return () => controller.abort();
  }, [onError]);

  function openCreate() {
    setSelected(null);
    setDraft({ ...blankExtra(), displayOrder: extras.length * 10 });
    setNewImagePath("");
    setNewImageFile(null);
    setModalOpen(true);
  }
  function openEdit(extra: AdminExtra) {
    const normalized = normalizeAdminExtra(extra);
    setSelected(normalized);
    setDraft({ ...normalized });
    setNewImagePath("");
    setNewImageFile(null);
    setModalOpen(true);
  }
  function closeEditor() {
    setModalOpen(false);
    setSelected(null);
    setNewImagePath("");
    setNewImageFile(null);
  }
  function addExtraImage() {
    const url = newImagePath.trim();
    if (!isLocalCatalogueImagePath(url)) {
      onError("Use a local image path such as /data/services_images/filename.jpg.");
      return;
    }
    if (draft.images.some((image) => image.url === url)) {
      onError("That image is already in this extra's gallery.");
      return;
    }
    if (draft.images.length >= 3) {
      onError("An extra can have one primary image and up to two supporting images.");
      return;
    }
    const first = draft.images.length === 0;
    updateExtraImages([...draft.images, {
      url,
      alt: draft.name,
      isPrimary: first,
      displayOrder: first ? 0 : draft.images.filter((image) => !image.isPrimary).length + 1,
    }]);
    setNewImagePath("");
    onError("");
  }
  async function uploadExtraImage() {
    if (!selected || !newImageFile) { onError("Choose an image file first. Save a new extra before uploading its gallery images."); return; }
    if (draft.images.length >= 3) { onError("An extra can have one primary image and up to two supporting images."); return; }
    setSaving(true); onError("");
    try {
      const form = new FormData(); form.set("file", newImageFile);
      const data = await responseData(await fetch(`/api/admin/extras/${selected._id}/images`, { method: "POST", body: form }));
      const saved = normalizeAdminExtra(data.extra);
      setDraft(saved); setExtras((current) => current.map((item) => item._id === saved._id ? saved : item)); setNewImageFile(null);
      onMessage("Extra image uploaded.");
    } catch (reason) { onError(reason instanceof Error ? reason.message : "Extra image could not be uploaded."); }
    finally { setSaving(false); }
  }
  function promoteExtraImage(url: string) {
    const selectedImage = draft.images.find((image) => image.url === url);
    if (!selectedImage || selectedImage.isPrimary) return;
    const previousPrimary = draft.images.find((image) => image.isPrimary);
    const gallery = draft.images.filter((image) => !image.isPrimary && image.url !== url);
    if (previousPrimary) gallery.push(previousPrimary);
    updateExtraImages([
      { ...selectedImage, isPrimary: true, displayOrder: 0 },
      ...gallery.map((image, index) => ({ ...image, isPrimary: false, displayOrder: index + 1 })),
    ]);
  }
  function removeExtraImage(url: string) {
    const remaining = draft.images.filter((image) => image.url !== url);
    if (!remaining.length) {
      updateExtraImages([]);
      return;
    }
    const primary = remaining.find((image) => image.isPrimary) ?? remaining[0];
    updateExtraImages([
      { ...primary, isPrimary: true, displayOrder: 0 },
      ...remaining.filter((image) => image.url !== primary.url).map((image, index) => ({ ...image, isPrimary: false, displayOrder: index + 1 })),
    ]);
  }
  async function saveExtra(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    onError("");
    try {
      const response = await fetch("/api/admin/extras", {
        method: selected ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...draft, ...(selected ? { id: selected._id } : {}) }),
      });
      const data = await responseData(response);
      const savedExtra = normalizeAdminExtra(data.extra);
      setExtras((current) => selected ? current.map((item) => item._id === selected._id ? savedExtra : item) : [...current, savedExtra].sort((a, b) => a.displayOrder - b.displayOrder));
      closeEditor();
      onMessage(selected ? "Extra saved." : "Extra created.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Extra could not be saved.");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }
  async function toggleExtra(extra: AdminExtra) {
    if (!extra.active && extra.unitPrice === undefined) {
      onError("Set a unit price before activating this extra.");
      return;
    }
    const { _id, ...fields } = extra;
    try {
      const data = await responseData(await fetch("/api/admin/extras", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fields, id: _id, active: !extra.active }) }));
      setExtras((current) => current.map((item) => item._id === _id ? normalizeAdminExtra(data.extra) : item));
      onMessage(extra.active ? "Extra deactivated." : "Extra activated.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Extra status could not be changed.");
    }
  }
  async function confirmDelete() {
    if (!deletingExtra || deleting) return;
    setDeleting(true);
    try {
      const data = await responseData(await fetch(`/api/admin/extras?id=${deletingExtra._id}`, { method: "DELETE" }));
      setExtras((current) => data.deleted ? current.filter((item) => item._id !== deletingExtra._id) : current.map((item) => item._id === deletingExtra._id ? data.extra : item));
      onMessage(data.archived ? "Extra archived to preserve booking history." : "Extra deleted.");
      setDeletingExtra(null);
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Extra could not be removed.");
    } finally {
      setDeleting(false);
    }
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(selected ?? { ...draft, _id: undefined });
  return <section className={`${card} space-y-5`}>
    <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="font-display text-4xl font-semibold text-deep-berry">Optional extras</h2><p className="mt-2 text-sm text-dark-text/70">Extras are independent of services and packages. Active extras appear in booking checkout.</p></div><button type="button" onClick={openCreate} className={`${primaryBtn} inline-flex items-center gap-2`}><FiPlusCircle aria-hidden="true"/>Add extra</button></div>
    {!loaded ? <p aria-live="polite" className="rounded-xl bg-pale-blush p-5 text-sm text-dark-text/70">Loading extras…</p>
      : !extras.length ? <p className="rounded-2xl border border-dashed border-soft-border p-10 text-center text-sm text-dark-text/70">No extras yet. Add the first extra to offer it at checkout.</p>
        : <div className="space-y-3">{extras.map((extra) => <article key={extra._id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-soft-border bg-surface p-4">
          {extra.images.find((image) => image.isPrimary) && <div className="relative size-16 shrink-0 overflow-hidden rounded-xl border border-soft-border bg-pale-blush"><Image src={extra.image} alt={extra.images.find((image) => image.isPrimary)?.alt || extra.name} fill sizes="64px" className="object-cover"/></div>}
          <div className="min-w-0 flex-1"><h3 className="font-semibold text-deep-berry">{extra.name}</h3><p className="text-xs text-dark-text/70">{extra.method === "PER_NAIL" ? "Per nail" : "Per design"} · {extra.key}</p>{extra.description && <p className="mt-1 text-xs text-dark-text/70">{extra.description}</p>}</div>
          <p className="font-semibold text-deep-berry">{typeof extra.unitPrice === "number" ? <>R{extra.unitPrice} <span className="text-xs font-normal text-dark-text/70">/ {extra.method === "PER_NAIL" ? "nail" : "design"}</span></> : <span className="text-sm font-medium text-dark-text/70">Price not set</span>}</p>
          <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${extra.active ? "border-success/25 bg-success/10 text-success" : "border-soft-border bg-pale-blush text-dark-text/70"}`}>{extra.active ? "Active" : "Inactive"}</span>
          <button type="button" onClick={() => openEdit(extra)} className={secondaryBtn}>Edit</button>
          <button type="button" disabled={!extra.active && extra.unitPrice === undefined} onClick={() => void toggleExtra(extra)} className={secondaryBtn}>{extra.active ? "Deactivate" : "Activate"}</button>
          <button type="button" onClick={() => setDeletingExtra(extra)} className={secondaryBtn}>Delete</button>
        </article>)}</div>}
    <AdminModal open={modalOpen} title={selected ? "Edit extra" : "Add extra"} description="Manage pricing, descriptions and up to three hosted gallery images." dirty={dirty} busy={saving} onClose={closeEditor}>
      <form onSubmit={saveExtra} className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">Extra name<input required minLength={2} maxLength={100} value={draft.name} onChange={(event) => { const name = event.target.value; setDraft((current) => ({ ...current, name, ...(selected ? {} : { key: name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) }) })); }} className={`${input} mt-1`}/></label>
        <label className="text-sm">Unique key<input required pattern="[a-z0-9][a-z0-9_-]{1,79}" maxLength={80} value={draft.key} onChange={(event) => setDraft((current) => ({ ...current, key: event.target.value.toLowerCase() }))} className={`${input} mt-1`}/></label>
        <label className="text-sm">Unit price (R)<input type="number" required={draft.active} min={1} step={1} value={draft.unitPrice ?? ""} onChange={(event) => setDraft((current) => ({ ...current, unitPrice: event.target.value === "" ? undefined : Number(event.target.value) }))} className={`${input} mt-1`}/><span className="mt-1 block text-xs text-dark-text/70">An active extra must have a configured price.</span></label>
        <label className="text-sm">Charging method<select value={draft.method} onChange={(event) => setDraft((current) => ({ ...current, method: event.target.value as AdminExtra["method"] }))} className={`${input} mt-1`}><option value="PER_NAIL">Per nail</option><option value="PER_DESIGN">Per design</option></select></label>
        <label className="text-sm sm:col-span-2">Description <span className="text-dark-text/60">(optional)</span><textarea maxLength={500} rows={3} value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} className="mt-1 w-full rounded-xl border border-pale-blush bg-surface p-3 text-sm"/></label>
        <label className="text-sm sm:col-span-2">Full description <span className="text-dark-text/60">(optional)</span><textarea maxLength={3000} rows={4} value={draft.fullDescription} onChange={(event) => setDraft((current) => ({ ...current, fullDescription: event.target.value }))} className="mt-1 w-full rounded-xl border border-pale-blush bg-surface p-3 text-sm"/></label>
        <section aria-label="Extra image gallery" className="space-y-3 rounded-xl border border-soft-border bg-pale-blush/60 p-4 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-deep-berry">Image gallery</h3><p className="mt-1 text-xs text-dark-text/70">The first image is primary. Upload hosted images when editing an existing extra.</p></div><span className="text-xs text-dark-text/70">{draft.images.length}/3 images</span></div>
          {selected && <div className="flex flex-col gap-2 sm:flex-row"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setNewImageFile(event.target.files?.[0] ?? null)} className={`${input} file:mr-3 file:border-0 file:bg-transparent file:text-xs`}/><button type="button" onClick={() => void uploadExtraImage()} disabled={!newImageFile || draft.images.length >= 3 || saving} className={secondaryBtn}>Upload image</button></div>}
          <div className="flex flex-col gap-2 sm:flex-row"><label className="sr-only" htmlFor="extra-image-path">Local image path</label><input id="extra-image-path" type="text" value={newImagePath} onChange={(event) => setNewImagePath(event.target.value)} placeholder="/data/services_images/filename.jpg" className={input}/><button type="button" onClick={addExtraImage} disabled={draft.images.length >= 3 || saving} className={secondaryBtn}>Add image</button></div>
          {!!draft.images.length && <div className="grid gap-3 sm:grid-cols-3">{draft.images.slice().sort((left, right) => left.isPrimary ? -1 : right.isPrimary ? 1 : left.displayOrder - right.displayOrder).map((image) => <article key={image.url} className={`overflow-hidden rounded-xl border bg-surface ${image.isPrimary ? "border-brand-pink ring-1 ring-brand-pink/30" : "border-soft-border"}`}>
            <div className="relative aspect-[4/3] bg-pale-blush"><Image src={image.url} alt={image.alt || draft.name || "Extra image"} fill sizes="(max-width: 640px) 100vw, 33vw" className="object-cover"/><span className="absolute left-2 top-2 rounded-full bg-surface/95 px-2.5 py-1 text-[10px] font-semibold text-deep-berry">{image.isPrimary ? "Primary" : `Gallery · ${image.displayOrder}`}</span></div>
            <div className="space-y-2 p-2.5">{!image.isPrimary && <><label className="flex items-center justify-between gap-2 text-[11px] text-dark-text/75">Display order<input type="number" min={1} max={2} step={1} value={image.displayOrder} onChange={(event) => updateExtraImages(draft.images.map((current) => current.url === image.url ? { ...current, displayOrder: Number(event.target.value) } : current))} aria-label={`Display order for ${image.alt || draft.name}`} className={`${input} min-h-9 w-20 px-2 text-center`}/></label><button type="button" onClick={() => promoteExtraImage(image.url)} className="min-h-9 w-full rounded-lg border border-brand-pink/35 px-2 text-xs font-semibold text-deep-berry">Make primary</button></>}{<button type="button" onClick={() => removeExtraImage(image.url)} className="min-h-9 w-full rounded-lg px-2 text-xs font-medium text-error hover:bg-error/5">Remove image</button>}</div>
          </article>)}</div>}
        </section>
        <label className="text-sm">Display order<input type="number" min={0} max={10000} value={draft.displayOrder} onChange={(event) => setDraft((current) => ({ ...current, displayOrder: Number(event.target.value) }))} className={`${input} mt-1`}/></label>
        <label className="flex items-center gap-2 self-center text-sm"><input type="checkbox" checked={draft.active} onChange={(event) => setDraft((current) => ({ ...current, active: event.target.checked }))}/> Available at checkout</label>
        <div className="sm:col-span-2"><button type="submit" disabled={saving} className={primaryBtn}>{saving ? "Saving…" : selected ? "Save Changes" : "Create Extra"}</button></div>
      </form>
    </AdminModal>
    <AdminModal open={Boolean(deletingExtra)} title="Delete extra?" description={deletingExtra ? `Delete ${deletingExtra.name}? Extras on historical bookings will be archived instead.` : undefined} busy={deleting} showCancel={false} onClose={() => setDeletingExtra(null)}>
      <div className="flex justify-end gap-2"><button type="button" disabled={deleting} onClick={() => setDeletingExtra(null)} className={secondaryBtn}>Cancel</button><button type="button" disabled={deleting} onClick={() => void confirmDelete()} className="min-h-11 rounded-xl bg-deep-berry px-5 text-sm font-semibold text-white disabled:opacity-50">{deleting ? "Removing…" : "Confirm deletion"}</button></div>
    </AdminModal>
  </section>;
}

type PackageDraft = Omit<AdminPackage, "_id">;
function PackageEditor({ services, onMessage, onError }: { services: AdminService[]; onMessage: (message: string) => void; onError: (message: string) => void }) {
  const [packages, setPackages] = useState<AdminPackage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<PackageDraft>({ name: "", description: "", serviceIds: [], displayOrder: 0, active: true });
  const [editing, setEditing] = useState<AdminPackage | null>(null);
  const [packageDraft, setPackageDraft] = useState<AdminPackage | null>(null);
  const [deletingPackage, setDeletingPackage] = useState<AdminPackage | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const saveLock = useRef(false);
  useEffect(() => { const controller = new AbortController(); void fetch("/api/admin/packages", { signal: controller.signal }).then(responseData).then((data) => setPackages(data.packages ?? [])).catch((reason: Error) => { if (!controller.signal.aborted) onError(reason.message); }).finally(() => { if (!controller.signal.aborted) setLoaded(true); }); return () => controller.abort(); }, [onError]);

  async function createPackage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.serviceIds.length < 2 || saveLock.current) { if (draft.serviceIds.length < 2) onError("Select at least two services for the package."); return; }
    saveLock.current = true;
    setSaving(true);
    onError("");
    try {
      const data = await responseData(await fetch("/api/admin/packages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) }));
      setPackages((current) => [...current, data.package]);
      setDraft({ name: "", description: "", serviceIds: [], displayOrder: packages.length * 10, active: true });
      onMessage("Package created. Its price is calculated from current component prices.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Package could not be created.");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }
  function openEdit(item: AdminPackage) {
    setEditing(item);
    setPackageDraft({ ...item });
  }
  function closeEdit() {
    setEditing(null);
    setPackageDraft(null);
  }
  async function updatePackage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !packageDraft || saveLock.current) return;
    if (packageDraft.serviceIds.length < 2) { onError("Select at least two services for the package."); return; }
    saveLock.current = true;
    setSaving(true);
    try {
      const { _id, ...fields } = packageDraft;
      const data = await responseData(await fetch("/api/admin/packages", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fields, id: _id }) }));
      setPackages((current) => current.map((item) => item._id === _id ? data.package : item));
      closeEdit();
      onMessage("Package saved.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Package could not be saved.");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }
  async function togglePackage(item: AdminPackage) {
    const { _id, ...fields } = item;
    try {
      const data = await responseData(await fetch("/api/admin/packages", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fields, id: _id, active: !item.active }) }));
      setPackages((current) => current.map((existing) => existing._id === _id ? data.package : existing));
      onMessage(item.active ? "Package deactivated." : "Package activated.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Package status could not be changed.");
    }
  }
  async function confirmDeletePackage() {
    if (!deletingPackage || deleting) return;
    setDeleting(true);
    try {
      const data = await responseData(await fetch(`/api/admin/packages?id=${deletingPackage._id}`, { method: "DELETE" }));
      setPackages((current) => data.deleted ? current.filter((item) => item._id !== deletingPackage._id) : current.map((item) => item._id === deletingPackage._id ? data.package : item));
      setDeletingPackage(null);
      onMessage(data.archived ? "Package archived to preserve booking history." : "Package removed.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Package could not be removed.");
    } finally {
      setDeleting(false);
    }
  }
  function serviceChecks(ids: string[], setIds: (ids: string[]) => void) {
    return <div className="grid gap-2 sm:grid-cols-2">{services.map((service) => <label key={service._id} className={`flex items-start gap-2 text-xs ${!service.active && !ids.includes(service._id) ? "opacity-50" : ""}`}><input type="checkbox" checked={ids.includes(service._id)} disabled={!service.active && !ids.includes(service._id)} onChange={(event) => setIds(event.target.checked ? [...ids, service._id] : ids.filter((id) => id !== service._id))}/><span>{service.name} · {service.priceConfirmed && service.price != null ? `R${service.price}` : "price to be confirmed"}{!service.active ? " · inactive" : ""}</span></label>)}</div>;
  }
  function packageFields(value: PackageDraft, change: (patch: Partial<PackageDraft>) => void) {
    return <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs">Package name<input required minLength={3} maxLength={120} value={value.name} onChange={(event) => change({ name: event.target.value })} className={input + " mt-1"}/></label>
      <label className="text-xs">Display order<input type="number" min={0} max={10000} value={value.displayOrder} onChange={(event) => change({ displayOrder: Number(event.target.value) })} className={input + " mt-1"}/></label>
      <label className="text-xs sm:col-span-2">Description<textarea maxLength={1000} value={value.description} onChange={(event) => change({ description: event.target.value })} className="mt-1 w-full rounded-lg border border-soft-border bg-surface p-3 text-sm"/></label>
      <div className="text-xs sm:col-span-2"><p className="mb-2 font-medium">Included services</p>{serviceChecks(value.serviceIds, (serviceIds) => change({ serviceIds }))}</div>
      <p className="text-[11px] text-dark-text/70 sm:col-span-2">Package price is always the sum of its included services. No discount is applied.</p>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={value.active} onChange={(event) => change({ active: event.target.checked })}/> Package is active</label>
    </div>;
  }
  const packageDirty = Boolean(editing && packageDraft && JSON.stringify(editing) !== JSON.stringify(packageDraft));
  return <section className={`${card} space-y-5`}>
    <div><h2 className="font-display text-4xl">Combination packages</h2><p className="mt-2 text-sm text-dark-text/70">Package prices are calculated from current prices of included services. Extras are selected independently at checkout.</p></div>
    <form onSubmit={createPackage} aria-busy={saving} className="border-b border-soft-border pb-6"><fieldset disabled={saving} className="min-w-0 border-0 p-0">{packageFields(draft, (patch) => setDraft((current) => ({ ...current, ...patch })))}</fieldset><button disabled={saving} className={`${primaryBtn} mt-4`}>{saving ? "Saving…" : "Add package"}</button></form>
    {loaded && !packages.length && <p className="rounded-2xl border border-dashed border-soft-border p-8 text-center text-sm text-dark-text/70">No packages have been configured.</p>}
    <div className="space-y-3">{packages.map((item) => <article key={item._id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-soft-border bg-surface p-4"><div className="min-w-0 flex-1"><p className="font-semibold text-deep-berry">{item.name}</p><p className="text-xs text-dark-text/70">{item.serviceIds.length} included services</p></div><span className={`rounded-full border px-2.5 py-1 text-[10px] ${item.active ? "border-success/25 bg-success/10 text-success" : "border-soft-border bg-pale-blush text-dark-text/70"}`}>{item.active ? "Active" : "Inactive"}</span><button type="button" onClick={() => openEdit(item)} className={secondaryBtn}>Edit</button><button type="button" onClick={() => void togglePackage(item)} className={secondaryBtn}>{item.active ? "Deactivate" : "Activate"}</button><button type="button" onClick={() => setDeletingPackage(item)} className={secondaryBtn}>Delete or archive</button></article>)}</div>
    <AdminModal open={Boolean(editing && packageDraft)} title="Edit package" description="Update its name, description, included services and active status." dirty={packageDirty} busy={saving} onClose={closeEdit}>
      {packageDraft && <form onSubmit={updatePackage}>{packageFields(packageDraft, (patch) => setPackageDraft((current) => current ? { ...current, ...patch } : current))}<button type="submit" disabled={saving} className={`${primaryBtn} mt-6`}>{saving ? "Saving…" : "Save Changes"}</button></form>}
    </AdminModal>
    <AdminModal open={Boolean(deletingPackage)} title="Remove package?" description={deletingPackage ? `Remove ${deletingPackage.name}? Packages with booking history will be archived.` : undefined} busy={deleting} showCancel={false} onClose={() => setDeletingPackage(null)}>
      <div className="flex justify-end gap-2"><button type="button" disabled={deleting} onClick={() => setDeletingPackage(null)} className={secondaryBtn}>Cancel</button><button type="button" disabled={deleting} onClick={() => void confirmDeletePackage()} className="min-h-11 rounded-xl bg-deep-berry px-5 text-sm font-semibold text-white disabled:opacity-50">{deleting ? "Removing…" : "Confirm removal"}</button></div>
    </AdminModal>
  </section>;
}
