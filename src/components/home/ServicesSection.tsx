"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { FiChevronLeft, FiChevronRight, FiEye, FiShoppingBag } from "react-icons/fi";
import { addCartEntry } from "@/lib/cart";
import { defaultCatalogueImage } from "@/lib/brand";

type CatalogueImage = { id: string; url: string; alt: string; isPrimary: boolean; displayOrder: number };
type CatalogueItem = { _id: string; name: string; description: string; fullDescription?: string; image: string; images?: CatalogueImage[]; category: string; price?: number; priceConfirmed: boolean; isPackage?: boolean; serviceIds?: string[]; components?: { name: string }[] };
const categories = ["Acrylic Nail Sets", "Gel Nail Sets", "Pedicures", "Nail Care", "Additional Services", "Combination Packages"];
const formatPrice = (item: CatalogueItem) => item.priceConfirmed && typeof item.price === "number" ? `R${item.price}` : "Price to be confirmed";

function ServiceImage({ item }: { item: CatalogueItem }) {
  const [src, setSrc] = useState(item.image || defaultCatalogueImage);
  const isFallback = src === defaultCatalogueImage;
  return <div className={`relative aspect-[4/3] overflow-hidden ${isFallback ? "bg-brand-white" : "bg-soft-pink"}`}>
    <Image src={src} alt={item.name} fill sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1280px) 33vw, 25vw" className={isFallback ? "object-contain p-8" : "object-cover transition-transform duration-500 group-hover:scale-[1.035]"} onError={() => setSrc(defaultCatalogueImage)} />
    {!isFallback && <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-charcoal/30 via-transparent to-soft-pink/10 opacity-70" />}
    <span className="absolute bottom-3 left-3 rounded-full border border-silver/70 bg-surface/90 px-3 py-1 text-[10px] font-semibold text-deep-berry shadow-sm">{item.isPackage ? "Studio package" : "Nail care"}</span>
  </div>;
}

function ItemCard({ item, onBook, onView, className = "" }: { item: CatalogueItem; onBook: (item: CatalogueItem) => void; onView: (item: CatalogueItem) => void; className?: string }) {
  return <article className={`group flex h-[300px] min-w-0 flex-col overflow-hidden rounded-[18px] border bg-surface p-0 shadow-[0_1px_2px_rgb(74_36_56/0.06)] transition-all duration-300 hover:-translate-y-1 hover:shadow-luxe sm:h-[410px] sm:rounded-[22px] ${item.isPackage ? "border-rose-gold/60 bg-pale-blush" : "border-soft-border hover:border-rose-gold"} ${className}`}>
    <ServiceImage item={item}/>
    <div className="flex flex-1 flex-col p-2 sm:p-4">
      <div className="flex min-h-[2.6rem] items-start justify-between gap-x-1 gap-y-1 sm:min-h-[3.1rem] sm:gap-x-2"><h3 className="line-clamp-2 min-w-0 flex-1 basis-20 font-display text-base font-semibold leading-[1.05] text-deep-berry sm:text-2xl">{item.name}</h3><span className="max-w-full shrink-0 text-right text-[10px] font-bold leading-4 text-deep-berry sm:text-xs">{formatPrice(item)}</span></div>
      <p className="mt-1 line-clamp-2 min-h-[2.4rem] text-[11px] leading-[1.1rem] text-dark-text/85 sm:mt-2 sm:min-h-[2.9rem] sm:text-[13px] sm:leading-[1.2rem]">{item.description || "A considered treatment from the studio."}</p>
      {item.components?.length ? <p className="mt-1 line-clamp-2 min-h-[2rem] border-l-2 border-soft-pink pl-1.5 text-[10px] leading-4 text-deep-berry sm:mt-3 sm:min-h-[2.5rem] sm:pl-3 sm:text-xs sm:leading-5">Includes {item.components.map((component) => component.name).join(" + ")}</p> : <div aria-hidden="true" className="min-h-[2rem] sm:min-h-[2.5rem]"/>}
      <div className="mt-auto grid grid-cols-2 gap-2 border-t border-pale-blush pt-3">
        <button type="button" onClick={() => onView(item)} aria-label={`View more details for ${item.name}`} title="View more" className="inline-flex min-h-9 min-w-0 items-center justify-center gap-1 rounded-lg border border-brand-pink/35 bg-surface px-1 text-[10px] font-semibold text-deep-berry transition-colors hover:border-brand-pink hover:bg-pale-blush focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep-berry sm:min-h-10 sm:gap-2 sm:rounded-xl sm:px-2 sm:text-xs">
          <FiEye aria-hidden="true" className="size-4 shrink-0" />
          <span>More</span>
        </button>
        <button type="button" onClick={() => onBook(item)} aria-label={`Book ${item.isPackage ? "package" : "service"}: ${item.name}`} className="inline-flex min-h-9 min-w-0 items-center justify-center gap-1 rounded-lg bg-strong-pink px-1 text-[10px] font-semibold text-charcoal transition-colors hover:bg-raised-surface hover:text-silver focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep-berry sm:min-h-10 sm:gap-2 sm:rounded-xl sm:px-2 sm:text-xs">
          <FiShoppingBag aria-hidden="true" className="size-4 shrink-0" />
          <span>Book</span>
        </button>
      </div>
    </div>
  </article>;
}

function CardRail({ title, items, onBook, onView }: { title: string; items: CatalogueItem[]; onBook: (item: CatalogueItem) => void; onView: (item: CatalogueItem) => void }) {
  const railRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState({ left: false, right: false, overflow: false });
  const updateScrollState = useCallback(() => {
    const rail = railRef.current;
    if (!rail) return;
    const maxScroll = rail.scrollWidth - rail.clientWidth;
    const nextState = { left: rail.scrollLeft > 1, right: maxScroll - rail.scrollLeft > 1, overflow: maxScroll > 1 };
    setScrollState((current) => current.left === nextState.left && current.right === nextState.right && current.overflow === nextState.overflow ? current : nextState);
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateScrollState);
    observer?.observe(rail);
    Array.from(rail.children).forEach((child) => observer?.observe(child));
    return () => {
      window.removeEventListener("resize", updateScrollState);
      observer?.disconnect();
    };
  }, [items.length, updateScrollState]);

  function scrollRail(direction: -1 | 1) {
    const rail = railRef.current;
    if (!rail) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    rail.scrollBy({ left: direction * Math.max(rail.clientWidth * 0.82, 240), behavior });
  }

  return <div className="relative -mx-5 min-w-0 sm:-mx-6 md:mx-0">
    <div ref={railRef} role="region" aria-label={`${title} cards. Use arrow keys, trackpad, Shift plus mouse wheel, or swipe to browse.`} tabIndex={0} onScroll={updateScrollState} className="scrollbar-hidden flex min-w-0 snap-x snap-mandatory gap-4 overflow-x-auto overflow-y-hidden overscroll-x-contain px-0 pb-7 pt-2 scroll-smooth [scroll-padding-inline:0] focus-visible:rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep-berry md:px-1 md:[scroll-padding-inline:0.25rem]">
      {items.map((item) => <ItemCard key={item._id} item={item} onBook={onBook} onView={onView} className="shrink-0 snap-start basis-[38%] min-w-[7rem] max-w-[12rem] sm:basis-[47%] sm:min-w-0 sm:max-w-none md:basis-[42%] lg:basis-[29%] xl:basis-[22%]"/>)}
    </div>
    {scrollState.overflow && <div className="pointer-events-none absolute inset-y-2 left-0 right-0 hidden items-center justify-between md:flex">
      <button type="button" onClick={() => scrollRail(-1)} disabled={!scrollState.left} aria-label={`Scroll ${title} cards left`} className="pointer-events-auto ml-[-0.35rem] grid size-11 place-items-center rounded-full border border-soft-border bg-surface/95 text-deep-berry shadow-[0_4px_18px_rgb(74_36_56/0.14)] transition-all hover:scale-105 hover:border-rose-gold hover:bg-pale-blush focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep-berry disabled:cursor-not-allowed disabled:opacity-35">
        <FiChevronLeft aria-hidden="true" size={18}/>
      </button>
      <button type="button" onClick={() => scrollRail(1)} disabled={!scrollState.right} aria-label={`Scroll ${title} cards right`} className="pointer-events-auto mr-[-0.35rem] grid size-11 place-items-center rounded-full border border-soft-border bg-surface/95 text-deep-berry shadow-[0_4px_18px_rgb(74_36_56/0.14)] transition-all hover:scale-105 hover:border-rose-gold hover:bg-pale-blush focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep-berry disabled:cursor-not-allowed disabled:opacity-35">
        <FiChevronRight aria-hidden="true" size={18}/>
      </button>
    </div>}
  </div>;
}

function ProductDetails({ item, onClose, onBook }: { item: CatalogueItem; onClose: () => void; onBook: (item: CatalogueItem) => void }) {
  const images = item.images?.length ? [...item.images].sort((left, right) => Number(right.isPrimary) - Number(left.isPrimary) || left.displayOrder - right.displayOrder || left.id.localeCompare(right.id)) : [{
    id: `${item._id}-primary`,
    url: item.image || defaultCatalogueImage,
    alt: item.name,
    isPrimary: true,
    displayOrder: 0,
  }];
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const selectedIndex = Math.max(0, images.findIndex((galleryImage) => galleryImage.id === selectedImageId));
  const focusedImage = images[selectedIndex];

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", closeOnEscape); };
  }, [onClose]);

  function keepFocusInside(event: React.KeyboardEvent<HTMLDivElement>) {
    if (images.length > 1 && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      const nextIndex = (selectedIndex + direction + images.length) % images.length;
      setSelectedImageId(images[nextIndex].id);
      return;
    }
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')];
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  return <div role="dialog" aria-modal="true" aria-label={`${item.name} details`} onKeyDown={keepFocusInside} className="fixed inset-0 z-[100] h-dvh overflow-y-auto bg-surface text-dark-text">
    <div className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-pale-blush bg-surface/95 px-4 backdrop-blur sm:px-7">
      <p className="truncate pr-4 text-xs font-semibold text-deep-berry">{item.isPackage ? "Studio package" : item.category}</p>
      <button type="button" autoFocus onClick={onClose} aria-label="Close product details" className="grid size-10 shrink-0 place-items-center rounded-full border border-pale-blush bg-surface text-2xl leading-none text-deep-berry transition-colors hover:bg-pale-blush">×</button>
    </div>
    <div className="grid min-h-[calc(100dvh-4rem)] lg:grid-cols-[1.1fr_0.9fr]">
      <div className="min-w-0 bg-pale-blush/55 p-3 sm:p-5 lg:min-h-full lg:p-7">
        <div className={`grid h-full min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_104px] ${focusedImage.url === defaultCatalogueImage ? "bg-brand-white" : ""}`}>
          <div className={`group relative aspect-[4/3] min-h-[32vh] overflow-hidden rounded-[22px] bg-soft-pink shadow-sm sm:min-h-[45vh] lg:aspect-auto lg:min-h-[62vh] ${focusedImage.url === defaultCatalogueImage ? "bg-brand-white" : ""}`}>
            <Image key={focusedImage.id} src={focusedImage.url || defaultCatalogueImage} alt={focusedImage.alt || item.name} fill priority={selectedIndex === 0} sizes="(max-width: 1024px) 100vw, 58vw" className={focusedImage.url === defaultCatalogueImage ? "object-contain p-12" : "object-cover transition-opacity duration-200"} />
            {images.length > 1 && <>
              <button type="button" onClick={() => setSelectedImageId(images[(selectedIndex - 1 + images.length) % images.length].id)} aria-label="Show previous service image" className="absolute left-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-white/60 bg-surface/90 text-deep-berry shadow-sm transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep-berry">
                <FiChevronLeft aria-hidden="true" size={22}/>
              </button>
              <button type="button" onClick={() => setSelectedImageId(images[(selectedIndex + 1) % images.length].id)} aria-label="Show next service image" className="absolute right-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-white/60 bg-surface/90 text-deep-berry shadow-sm transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep-berry">
                <FiChevronRight aria-hidden="true" size={22}/>
              </button>
            </>}
            {images.length > 1 && <span aria-live="polite" className="absolute bottom-3 right-3 rounded-full bg-charcoal/70 px-3 py-1 text-xs font-medium text-white">{selectedIndex + 1} / {images.length}</span>}
          </div>
          {images.length > 1 && <div role="group" aria-label={`${item.name} photos`} className="flex min-w-0 snap-x gap-2 overflow-x-auto pb-1 [scrollbar-width:thin] lg:max-h-[62vh] lg:snap-y lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0 lg:pr-1">
            {images.map((galleryImage, index) => <button key={galleryImage.id} type="button" onClick={() => setSelectedImageId(galleryImage.id)} aria-label={`Show image ${index + 1} of ${images.length}: ${galleryImage.alt || item.name}`} aria-pressed={galleryImage.id === focusedImage.id} className={`relative h-20 w-20 shrink-0 snap-start overflow-hidden rounded-xl border-2 bg-surface transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep-berry sm:h-24 sm:w-24 lg:h-24 lg:w-full ${galleryImage.id === focusedImage.id ? "border-deep-berry shadow-md" : "border-transparent opacity-80 hover:opacity-100"}`}>
              <Image src={galleryImage.url || defaultCatalogueImage} alt="" fill sizes="96px" className={galleryImage.url === defaultCatalogueImage ? "object-contain p-2" : "object-cover"}/>
            </button>)}
          </div>}
        </div>
      </div>
      <div className="flex flex-col px-5 py-7 sm:px-9 sm:py-10 lg:justify-center lg:px-12 xl:px-16">
        <p className="text-xs font-semibold text-deep-berry">{item.isPackage ? "A little something extra" : item.category || "Nail care"}</p>
        <h2 className="mt-3 font-display text-4xl font-semibold leading-tight text-deep-berry sm:text-5xl lg:text-6xl">{item.name}</h2>
        <p className="mt-4 text-xl font-bold text-deep-berry">{formatPrice(item)}</p>
        <p className="mt-5 max-w-2xl whitespace-pre-line text-sm leading-7 text-dark-text/90 sm:text-base">{item.fullDescription || item.description || "A considered treatment from the studio."}</p>
        {item.components?.length ? <div className="mt-7 rounded-2xl border border-pale-blush bg-soft-pink p-5"><h3 className="text-sm font-semibold text-deep-berry">Included in this package</h3><ul className="mt-3 space-y-2 text-sm text-dark-text/90">{item.components.map((component, index) => <li key={`${component.name}-${index}`} className="flex gap-2"><span aria-hidden="true" className="text-deep-berry">✦</span>{component.name}</li>)}</ul></div> : null}
        <p className="mt-7 text-xs leading-5 text-dark-text/75">Final prices and appointment times follow the studio’s current booking details.</p>
        <div className="mt-7 grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => { onClose(); onBook(item); }} className="min-h-12 rounded-xl bg-strong-pink px-5 text-sm font-semibold text-charcoal transition-colors hover:bg-raised-surface hover:text-silver">{item.isPackage ? "Book this package" : "Book this service"}</button>
          <button type="button" onClick={onClose} className="min-h-12 rounded-xl border border-brand-pink/35 bg-surface px-5 text-sm font-semibold text-deep-berry transition-colors hover:bg-pale-blush">Back to services</button>
        </div>
      </div>
    </div>
  </div>;
}

export default function ServicesSection() {
  const router = useRouter();
  const [services, setServices] = useState<CatalogueItem[]>([]);
  const [packages, setPackages] = useState<CatalogueItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [selectedItem, setSelectedItem] = useState<CatalogueItem | null>(null);
  const closeDetails = useCallback(() => setSelectedItem(null), []);
  useEffect(() => { fetch("/api/services").then(async (response) => { const result = await response.json(); if (!response.ok) throw new Error(result.error || "The service menu could not be loaded."); setServices(result.services ?? []); setPackages(result.packages ?? []); }).catch((reason: Error) => setError(reason.message)).finally(() => setLoaded(true)); }, []);
  useEffect(() => {
    if (!loaded || !window.location.hash) return;
    const targetId = decodeURIComponent(window.location.hash.slice(1));
    window.requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" }));
  }, [loaded]);
  const knownCategories = new Set(categories.filter((title) => title !== "Combination Packages"));
  const extraCategories = [...new Set(services.map((service) => service.category).filter((category) => category && !knownCategories.has(category)))].map((title) => ({ title, items: services.filter((service) => service.category === title) }));
  const sections: { title: string; items: CatalogueItem[] }[] = [
    ...categories.filter((title) => title !== "Combination Packages").map((title) => ({ title, items: services.filter((service) => service.category === title) })),
    ...extraCategories,
    { title: "Combination Packages", items: packages },
  ];

  function book(item: CatalogueItem) {
    const result = addCartEntry({ id: item._id, kind: item.isPackage ? "package" : "service" });
    if (result.added) toast.success(`${item.name} added to your booking.`);
    else toast.info(`${item.name} is already in your booking.`);
    router.push("/cart");
  }

  return <section id="services" className="scroll-mt-24 overflow-x-clip bg-pale-blush px-5 py-16 sm:px-6 md:px-12 md:py-24 xl:px-16">
    <div className="mx-auto max-w-7xl">
      <div className="mb-9 grid gap-5 md:grid-cols-[1fr_300px] md:items-end md:gap-10"><div><p className="mb-4 flex items-center gap-3 text-[11px] font-semibold text-deep-berry"><span className="h-px w-8 bg-soft-pink"/>Find your finish</p><h2 className="font-display text-5xl font-semibold leading-[0.95] tracking-tight text-deep-berry md:text-7xl">A little colour, <span className="italic text-deep-berry">a lot of you.</span></h2></div><p className="max-w-sm text-sm leading-6 text-dark-text/75">Explore the current services and pairings. Prices and availability come from the studio’s live catalogue.</p></div>
      {error ? <p role="alert" className="border-y border-error/50 py-6 text-sm">{error}</p> : !loaded ? <p aria-live="polite" className="border-y border-soft-border py-6 text-sm text-dark-text/70">Loading the service menu…</p> : <>
        {sections.map((section) => <section id={section.title.toLowerCase().replaceAll(" ", "-")} key={section.title} className={`scroll-mt-36 border-t py-8 md:py-10 ${section.title === "Combination Packages" ? "border-brand-pink/35" : "border-pale-blush"}`}>
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><h3 className="font-display text-4xl font-semibold text-deep-berry md:text-5xl">{section.title}</h3><span className="rounded-full bg-surface px-3 py-1 text-xs text-deep-berry/75">{section.items.length} {section.items.length === 1 ? "service" : "services"}</span></div>
          {section.items.length ? <CardRail title={section.title} items={section.items} onBook={book} onView={setSelectedItem}/> : <p className="rounded-xl border border-dashed border-brand-pink/35 bg-surface/70 px-4 py-3 text-sm text-dark-text/70">The studio is updating this part of the menu. Please check back soon.</p>}
        </section>)}
      </>}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 text-xs text-dark-text/70"><span>Need help choosing? Contact the studio before booking.</span><Link href="/cart" className="font-semibold text-deep-berry underline decoration-brand-pink/40 underline-offset-4">Start an appointment request</Link></div>
    </div>
    {selectedItem && <ProductDetails item={selectedItem} onClose={closeDetails} onBook={book}/>}
  </section>;
}
