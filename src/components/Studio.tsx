"use client";
import { CSSProperties, DragEvent, MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Menu, MenuItem, Segmented, Toggle } from "./ui";
import {
  CUT_PAD,
  Paper,
  Photo,
  SIZES,
  exportPdf,
  extractPdfImages,
  findDuplicates,
  layout,
  makePhoto,
  rotatePhoto,
} from "@/lib/sheet";

const SIZE_NAMES: Record<number, string> = { 50: "Small", 70: "Medium", 90: "Large" };
const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

export function Studio() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [paper, setPaper] = useState<Paper>("A4");
  const [h, setH] = useState(70);
  const [match, setMatch] = useState(true);
  const [guides, setGuides] = useState(true);
  const [view, setView] = useState<"photos" | "sheet">("photos");
  const [pending, setPending] = useState(0);
  const [exp, setExp] = useState<{ s: "idle" | "busy" | "done"; p: number; d: number; t: number }>({ s: "idle", p: 0, d: 0, t: 0 });
  const [menu, setMenu] = useState<{ rect: DOMRect; items: MenuItem[] } | null>(null);
  const [note, setNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  const dups = useMemo(() => findDuplicates(photos), [photos]);
  const on = useMemo(() => photos.filter((p) => !p.off), [photos]);
  const { pages, pw, ph } = useMemo(() => layout(on, paper, h, match), [on, paper, h, match]);
  const nearest = SIZES.reduce((a, b) => (Math.abs(b.value - h) < Math.abs(a.value - h) ? b : a)).value;

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 4200);
    return () => clearTimeout(t);
  }, [note]);

  const addFiles = useCallback(async (files: File[]) => {
    const list = files.filter((f) => f.type.startsWith("image/") || isPdf(f));
    if (!list.length) return setNote("Choose JPG or PNG photos, or a PDF.");
    const est = list.map((f) => (isPdf(f) ? 4 : 1));
    setPending((p) => p + est.reduce((a, b) => a + b, 0));
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      try {
        const blobs = isPdf(f) ? await extractPdfImages(f) : [f];
        const base = f.name.replace(/\.[^.]+$/, "");
        const made: Photo[] = [];
        for (let k = 0; k < blobs.length; k++) made.push(await makePhoto(blobs[k], isPdf(f) ? `${base} ${k + 1}` : f.name));
        setPhotos((prev) => {
          const all = [...prev, ...made];
          const d = findDuplicates(all);
          return all.map((p) => (made.includes(p) && d.has(p.id) ? { ...p, off: true } : p));
        });
      } catch {
        setNote(`Couldn't read ${f.name}. Use a JPG, PNG or PDF.`);
      } finally {
        setPending((p) => Math.max(0, p - est[i]));
      }
    }
  }, []);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) addFiles(files);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    addFiles(Array.from(e.dataTransfer.files));
  };

  const patch = (id: string, f: Partial<Photo>) => setPhotos((ps) => ps.map((p) => (p.id === id ? { ...p, ...f } : p)));
  const move = (i: number, d: number) =>
    setPhotos((ps) => {
      const n = [...ps];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  const remove = (p: Photo) => {
    URL.revokeObjectURL(p.src);
    setPhotos((ps) => ps.filter((x) => x.id !== p.id));
  };

  const openAdd = (e: MouseEvent<HTMLElement>) =>
    setMenu({
      rect: e.currentTarget.getBoundingClientRect(),
      items: [
        { label: "Take a photo", onSelect: () => camRef.current?.click() },
        { label: "Choose photos or PDF", onSelect: () => fileRef.current?.click() },
      ],
    });

  const openTile = (e: MouseEvent<HTMLElement>, p: Photo, i: number) =>
    setMenu({
      rect: e.currentTarget.getBoundingClientRect(),
      items: [
        { label: "Rotate", onSelect: async () => patch(p.id, await rotatePhoto(p)) },
        { label: p.off ? "Put on sheet" : "Leave off sheet", onSelect: () => patch(p.id, { off: !p.off }) },
        { label: "Move earlier", onSelect: () => move(i, -1), disabled: i === 0 },
        { label: "Move later", onSelect: () => move(i, 1), disabled: i === photos.length - 1 },
        { label: "Remove", onSelect: () => remove(p), danger: true },
      ],
    });

  const openMore = (e: MouseEvent<HTMLElement>) =>
    setMenu({
      rect: e.currentTarget.getBoundingClientRect(),
      items: [
        { label: "Print sheet", onSelect: () => window.print(), disabled: !pages.length },
        {
          label: "Clear all photos",
          danger: true,
          disabled: !photos.length,
          onSelect: () => {
            photos.forEach((p) => URL.revokeObjectURL(p.src));
            setPhotos([]);
          },
        },
      ],
    });

  const save = async () => {
    if (exp.s === "busy" || !pages.length) return;
    setExp({ s: "busy", p: 0, d: 0, t: on.length });
    try {
      const blob = await exportPdf(pages, pw, ph, guides, (d, t) => setExp({ s: "busy", p: d / t, d, t }));
      const file = new File([blob], "lab-sheet.pdf", { type: "application/pdf" });
      let shared = false;
      if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          shared = true;
        } catch (err) {
          shared = (err as Error).name === "AbortError";
        }
      }
      if (!shared) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
      setExp({ s: "done", p: 1, d: 0, t: 0 });
      setTimeout(() => setExp({ s: "idle", p: 0, d: 0, t: 0 }), 1800);
    } catch {
      setExp({ s: "idle", p: 0, d: 0, t: 0 });
      setNote("Couldn't make the PDF. Try again.");
    }
  };

  const goBtn = (cls: string) => (
    <button className={`go ${cls}`} data-s={exp.s} style={{ "--p": exp.p } as CSSProperties} disabled={!pages.length} onClick={save}>
      <span className="go-fill" aria-hidden />
      <span className="go-text" aria-live="polite">
        {exp.s === "busy" ? `Making PDF ${exp.d} of ${exp.t}` : exp.s === "done" ? "Saved" : "Save PDF"}
      </span>
    </button>
  );

  const dupCount = photos.filter((p) => dups.has(p.id) && p.off).length;
  const skeletons = Array.from({ length: pending });

  return (
    <div className="app" data-view={view} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <style>{`@page{size:${pw}mm ${ph}mm;margin:0}`}</style>
      <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={onPick} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={onPick} />

      <header className="bar no-print">
        <div className="brand">
          <svg viewBox="0 0 28 28" width="26" height="26" aria-hidden>
            <rect x="4" y="3" width="9" height="22" rx="4.5" fill="var(--lime)" />
            <rect x="15" y="3" width="9" height="22" rx="4.5" fill="var(--navy)" />
          </svg>
          Lab Sheet
        </div>
        <div className="bar-end">
          {goBtn("top-go")}
          <button className="icon-btn" aria-label="More" onClick={openMore}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </button>
        </div>
      </header>

      <main className="cols">
        <section className="pane photo-pane no-print">
          <div className="pane-head">
            <div>
              <h2>Photos</h2>
              <p>{photos.length ? `${on.length} of ${photos.length} on the sheet` : "Nothing added yet"}</p>
            </div>
            <button className="add" onClick={openAdd}>
              Add
            </button>
          </div>
          {dupCount > 0 && <p className="hint">{dupCount} near-identical {dupCount === 1 ? "shot was" : "shots were"} left off. Tap one to put it back.</p>}
          {!photos.length && !pending ? (
            <button className="empty" onClick={openAdd}>
              <strong>Add your lab photos</strong>
              <span>JPG, PNG, or a PDF with photos in it. They are sized for your record page automatically.</span>
            </button>
          ) : (
            <div className="grid">
              {photos.map((p, i) => (
                <button key={p.id} className="tile" data-off={p.off} onClick={(e) => openTile(e, p, i)} aria-label={`Options for ${p.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.src} alt={p.name} draggable={false} />
                  {p.off && <span className="chip">{dups.has(p.id) ? "Duplicate" : "Off"}</span>}
                </button>
              ))}
              {skeletons.map((_, i) => (
                <div key={`sk${i}`} className="tile sk" aria-hidden />
              ))}
            </div>
          )}
        </section>

        <section className="pane sheet-pane">
          <div className="controls no-print">
            <div className="ctl">
              <div className="ctl-head">
                <span>Photo size</span>
                <b>{(h / 10).toFixed(1)} cm {match ? "tall" : "longest side"}</b>
              </div>
              <Segmented
                label="Photo size"
                value={nearest}
                onChange={setH}
                options={SIZES.map((s) => ({ value: s.value, label: SIZE_NAMES[s.value] }))}
              />
              <input type="range" min={35} max={120} step={1} value={h} onChange={(e) => setH(+e.target.value)} aria-label="Fine tune photo size" />
            </div>
            <div className="ctl ctl-row">
              <span>Paper</span>
              <Segmented
                label="Paper"
                value={paper}
                onChange={setPaper}
                options={[
                  { value: "A4", label: "A4" },
                  { value: "LETTER", label: "Letter" },
                ]}
              />
            </div>
            <Toggle label="Same height" checked={match} onChange={setMatch} />
            <Toggle label="Cut guides" checked={guides} onChange={setGuides} />
          </div>

          {pages.length ? (
            <div className="pages" style={{ "--pw": `${pw}mm`, "--ph": `${ph}mm` } as CSSProperties}>
              {pages.map((items, i) => (
                <figure key={i}>
                  <div className="page" style={{ aspectRatio: `${pw} / ${ph}` }}>
                    {items.map((it) => (
                      <div
                        key={it.photo.id}
                        className="slot"
                        style={{ left: `${(it.x / pw) * 100}%`, top: `${(it.y / ph) * 100}%`, width: `${(it.w / pw) * 100}%`, height: `${(it.h / ph) * 100}%` }}
                      >
                        {guides && (
                          <i
                            className="cut"
                            style={{
                              left: `-${(CUT_PAD / it.w) * 100}%`,
                              right: `-${(CUT_PAD / it.w) * 100}%`,
                              top: `-${(CUT_PAD / it.h) * 100}%`,
                              bottom: `-${(CUT_PAD / it.h) * 100}%`,
                            }}
                          />
                        )}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={it.photo.src} alt="" draggable={false} />
                      </div>
                    ))}
                  </div>
                  <figcaption className="no-print">
                    Page {i + 1} of {pages.length}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <p className="blank no-print">Photos you add will be laid out here, ready to cut.</p>
          )}
        </section>
      </main>

      <nav className="dock no-print">
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: "photos", label: <>Photos{photos.length > 0 && <em>{photos.length}</em>}</> },
            { value: "sheet", label: <>Sheet{pages.length > 0 && <em>{pages.length}</em>}</> },
          ]}
        />
        {goBtn("dock-go")}
      </nav>

      {note && (
        <div className="toast no-print" role="status">
          {note}
        </div>
      )}
      {menu && <Menu anchor={menu.rect} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
