import { useEffect, useState } from "react";
import type { ContextLang, LocalSource, PdfPageContent, SourceExcerpt } from "@/context/types";
import { previewLocalPage } from "@/context/sources/pdfReader";

export function includedPageNumbers(source: LocalSource, excerpts: readonly SourceExcerpt[]) {
  const pages = new Set<number>();
  for (const ex of excerpts) {
    if (ex.sourceId === source.id && ex.selected && ex.anchor.kind === "pdf") pages.add(ex.anchor.page);
  }
  return pages;
}

export function selectedPreview(source: LocalSource, excerpt?: SourceExcerpt) {
  if (source.kind === "image") return source.previewDataUrl;
  if (source.kind !== "pdf" || !excerpt?.selected || excerpt.anchor.kind !== "pdf") return;
  const page = excerpt.anchor.page;
  return source.pdfPages?.find(p => p.page === page)?.previewDataUrl ?? (page === 1 ? source.previewDataUrl : undefined);
}

/** Page and source are both identity, never use a different page as a placeholder. */
export function PdfPageView({ pages, current, lang }: {
  pages: PdfPageContent[]; current: PdfPageContent; lang: ContextLang;
}) {
  const [loaded, setLoaded] = useState<{ owner: PdfPageContent; url?: string }>();
  const url = current.previewDataUrl ?? (loaded?.owner === current ? loaded.url : undefined);
  const waiting = !url && loaded?.owner !== current;
  useEffect(() => {
    if (current.previewDataUrl) return;
    const controller = new AbortController();
    const done = (url?: string) => {
      if (!controller.signal.aborted) setLoaded({ owner:current, url });
    };
    const timer = window.setTimeout(() => {
      previewLocalPage(pages,current.page,controller.signal).then(done,() => done());
    }, 55);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [current,pages]);

  // Do not suggest the original is still available after a text-only restoration.
  if (!waiting && !url) return <p className="fc-page-missing">
    {lang === "fr" ? "Page " + current.page + " · texte seul" : "Page " + current.page + " · text only"}
  </p>;
  const ratio = current.width > 0 && current.height > 0 ? current.width / current.height : .75;
  return <div className={waiting ? "fc-page-view forma-shimmer" : "fc-page-view"} style={{ aspectRatio: Math.min(6,Math.max(.25,ratio)) }} aria-busy={waiting}>
    {url ? <img key={url} src={url} alt={"Page " + current.page} className="forma-img-reveal" /> :
      <span className="sr-only">{lang === "fr" ? "Lecture de la page " + current.page + "…" : "Reading page " + current.page + "…"}</span>}
  </div>;
}
