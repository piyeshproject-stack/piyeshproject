import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Pencil, Play, Plus, RotateCcw, Save, Trash2, Video } from "lucide-react";
import { useStore } from "../store";
import { Badge, Button, Card, ConfirmButton, Empty, Field, HelpBox, Input, PageHeader, Toggle } from "../components/ui";
import type { CustomerVideo } from "../types";

/** Extract YouTube video ID from watch, youtu.be, shorts, or embed URLs for live admin preview. */
function extractYouTubeId(url: string): string | null {
  const s = (url || "").trim();
  if (!s) return null;
  const m = s.match(/(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
  return m ? m[1] : null;
}

function getPreviewThumb(url: string): string | null {
  const ytId = extractYouTubeId(url);
  return ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null;
}

function detectPlatform(url: string): string {
  const s = (url || "").toLowerCase();
  if (s.includes("youtube.com/shorts/")) return "YouTube Shorts";
  if (s.includes("youtube.com") || s.includes("youtu.be")) return "YouTube";
  if (s.includes("vimeo.com")) return "Vimeo";
  if (s.includes("facebook.com") || s.includes("fb.watch")) return "Facebook";
  if (/\.(mp4|webm|mov)(\?|$)/i.test(s)) return "Direct Video";
  return "Video Link";
}

function isValidVideoUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export function VideoReviews() {
  const { customerVideos, reorderCustomerVideos, t, toast, log, hasPerm } = useStore();
  const canCreate = hasPerm("reviews", "create");
  const canEdit = hasPerm("reviews", "edit");
  const canDelete = hasPerm("reviews", "delete");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [active, setActive] = useState(true);

  const sorted = useMemo(
    () =>
      [...customerVideos.items].sort((a, b) => {
        if ((a.sort || 0) !== (b.sort || 0)) return (a.sort || 0) - (b.sort || 0);
        return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      }),
    [customerVideos.items]
  );

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setVideoUrl("");
    setActive(true);
  };

  const startEdit = (v: CustomerVideo) => {
    setEditingId(v.id);
    setTitle(v.title);
    setVideoUrl(v.videoUrl);
    setActive(v.active);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSave = () => {
    const cleanTitle = title.trim();
    const cleanUrl = videoUrl.trim();
    if (!cleanTitle) return toast(t("Enter a video title", "ভিডিওর টাইটেল লিখুন"), "err");
    if (!isValidVideoUrl(cleanUrl)) return toast(t("Enter a valid http(s) video URL", "সঠিক ভিডিও URL দিন (https://...)"), "err");

    if (editingId) {
      if (!canEdit) return toast("Missing edit permission", "err");
      customerVideos.update(editingId, { title: cleanTitle, videoUrl: cleanUrl, active });
      log("Video review updated", cleanTitle);
      toast(t("Video review updated ✔", "ভিডিও রিভিউ আপডেট হয়েছে ✔"));
    } else {
      if (!canCreate) return toast("Missing create permission", "err");
      const maxSort = sorted.reduce((m, x) => Math.max(m, Number(x.sort || 0)), 0);
      customerVideos.add({
        id: "vid_" + Date.now(),
        title: cleanTitle,
        videoUrl: cleanUrl,
        sort: maxSort + 1,
        active,
        createdAt: new Date().toISOString(),
      });
      log("Video review added", cleanTitle);
      toast(t("Video review published ✔", "ভিডিও রিভিউ যোগ হয়েছে ✔"));
    }
    resetForm();
  };

  const move = (idx: number, dir: -1 | 1) => {
    if (!canEdit) return;
    const j = idx + dir;
    if (j < 0 || j >= sorted.length) return;
    const ids = sorted.map((v) => v.id);
    const tmp = ids[idx];
    ids[idx] = ids[j];
    ids[j] = tmp;
    reorderCustomerVideos(ids);
  };

  const resetOrder = () => {
    if (!canEdit || sorted.length === 0) return;
    // Reset to sequential order based on newest created first so storefront matches fresh publish order.
    const byNewest = [...customerVideos.items].sort((a, b) =>
      String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
    );
    reorderCustomerVideos(byNewest.map((v) => v.id));
    toast(t("Order reset to newest first", "ক্রমানুসার রিসেট হয়েছে (নতুন আগে)"));
  };

  const previewThumb = getPreviewThumb(videoUrl);
  const activeCount = sorted.filter((v) => v.active).length;

  return (
    <div>
      <PageHeader
        icon={<Video size={22} />}
        title={t("Video Reviews", "ভিডিও রিভিউ")}
        desc={t(
          "Post customer video reviews (YouTube, Shorts, Vimeo, Facebook, or MP4) with automatic Google VideoObject SEO.",
          "কাস্টমার ভিডিও রিভিউ পোস্ট করুন (YouTube, Shorts, Vimeo, Facebook বা MP4) — স্বয়ংক্রিয় Google VideoObject SEO সহ।"
        )}
        actions={
          canEdit && sorted.length > 1 ? (
            <Button variant="ghost" icon={<RotateCcw size={15} />} onClick={resetOrder}>
              {t("Reset Order", "অর্ডার রিসেট")}
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 grid gap-5 lg:grid-cols-[1.25fr_0.9fr]">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {editingId ? t("Edit Video Review", "ভিডিও রিভিউ এডিট করুন") : t("Add New Video Review", "নতুন ভিডিও রিভিউ যোগ করুন")}
              </h2>
              <p className="text-xs text-slate-500">
                {t("Only Title and Video URL are needed — fast, clean post-style publishing.", "শুধু টাইটেল আর ভিডিও URL দিন — একেবারে ক্লিন পোস্ট সিস্টেম।")}
              </p>
            </div>
            <Badge tone="emerald">{activeCount} {t("Live", "লাইভ")}</Badge>
          </div>

          <div className="space-y-4">
            <Field label={t("Video Title (SEO headline)", "ভিডিও টাইটেল (SEO হেডলাইন)")}>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("e.g., Customer Review — Premium Pakistani Panjabi", "যেমন: কাস্টমার রিভিউ — প্রিমিয়াম পাঞ্জাবি")}
              />
            </Field>

            <Field label={t("Video URL", "ভিডিও URL")}>
              <Input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div>
                <div className="text-sm font-medium text-slate-800">{t("Published (visible on homepage)", "পাবলিশড (হোমপেজে দেখাবে)")}</div>
                <div className="text-xs text-slate-500">{t("Delivered via edge-cached ?chunk=videos (1 hr cache)", "এজ-ক্যাশড ?chunk=videos দিয়ে লোড হয় (১ ঘণ্টা ক্যাশ)")}</div>
              </div>
              <Toggle checked={active} onChange={setActive} />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(canCreate || (editingId && canEdit)) && (
                <Button variant="primary" icon={editingId ? <Save size={15} /> : <Plus size={15} />} onClick={handleSave}>
                  {editingId ? t("Save Changes", "আপডেট করুন") : t("Publish Video", "ভিডিও পাবলিশ করুন")}
                </Button>
              )}
              {editingId && (
                <Button variant="ghost" onClick={resetForm}>
                  {t("Cancel", "বাতিল")}
                </Button>
              )}
            </div>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-5">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Live Card Preview", "লাইভ কার্ড প্রিভিউ")}</span>
              {videoUrl.trim() && <Badge tone="indigo">{detectPlatform(videoUrl)}</Badge>}
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="relative flex aspect-video w-full items-center justify-center bg-slate-900">
                {previewThumb ? (
                  <img src={previewThumb} alt={title || "Video preview"} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-slate-400">
                    <Video size={32} />
                    <span className="text-xs">{t("Paste a YouTube link for auto thumbnail", "অটো থাম্বনেইলের জন্য YouTube লিংক দিন")}</span>
                  </div>
                )}
                <span className="grid h-12 w-12 place-items-center rounded-full bg-red-600/95 text-white shadow-lg">
                  <Play size={20} fill="currentColor" className="ml-0.5" />
                </span>
              </div>
              <div className="p-3">
                <div className="line-clamp-2 text-sm font-semibold text-slate-900">
                  {title.trim() || t("Your video title will appear here", "আপনার ভিডিওর টাইটেল এখানে দেখাবে")}
                </div>
              </div>
            </div>
          </div>

          <HelpBox className="mt-4">
            {t(
              "Videos load in a separate edge-cached chunk after the homepage finishes painting, and automatically output Google VideoObject JSON-LD structured data.",
              "হোমপেজ লোড হওয়ার পর ভিডিওগুলো আলাদা এজ-ক্যাশড চাঙ্কে আসে, আর গুগলের জন্য স্বয়ংক্রিয় VideoObject JSON-LD তৈরি হয়।"
            )}
          </HelpBox>
        </Card>
      </div>

      {sorted.length === 0 ? (
        <Card>
          <Empty
            title={t("No video reviews yet", "এখনো কোনো ভিডিও রিভিউ নেই")}
            sub={t("Add your first YouTube, Shorts, Vimeo, Facebook, or MP4 review video above.", "উপরের ফর্ম থেকে প্রথম কাস্টমার ভিডিও রিভিউ যোগ করুন।")}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {sorted.map((v, idx) => {
            const thumb = getPreviewThumb(v.videoUrl);
            return (
              <Card key={v.id} className="p-3.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-3">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">
                      {idx + 1}
                    </span>
                    <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
                      {thumb ? (
                        <img src={thumb} alt={v.title} className="h-full w-full object-cover" />
                      ) : (
                        <div className="grid h-full w-full place-items-center text-slate-400"><Video size={20} /></div>
                      )}
                      <span className="absolute inset-0 grid place-items-center bg-black/20 text-white">
                        <Play size={16} fill="currentColor" />
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900">{v.title}</span>
                      <Badge tone={v.active ? "emerald" : "slate"}>{v.active ? t("Active", "চালু") : t("Hidden", "লুকানো")}</Badge>
                      <Badge tone="indigo">{detectPlatform(v.videoUrl)}</Badge>
                    </div>
                    <a
                      href={v.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-xs text-indigo-600 hover:underline"
                    >
                      <span className="truncate">{v.videoUrl}</span>
                      <ExternalLink size={11} className="shrink-0" />
                    </a>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {canEdit && (
                      <>
                        <Button size="sm" variant="ghost" disabled={idx === 0} onClick={() => move(idx, -1)} aria-label="Move up">
                          <ArrowUp size={14} />
                        </Button>
                        <Button size="sm" variant="ghost" disabled={idx === sorted.length - 1} onClick={() => move(idx, 1)} aria-label="Move down">
                          <ArrowDown size={14} />
                        </Button>
                        <Toggle checked={v.active} onChange={(val) => customerVideos.update(v.id, { active: val })} />
                        <Button size="sm" icon={<Pencil size={13} />} onClick={() => startEdit(v)}>
                          {t("Edit", "এডিট")}
                        </Button>
                      </>
                    )}
                    {canDelete && (
                      <ConfirmButton onConfirm={() => { customerVideos.remove(v.id); toast(t("Video deleted", "ভিডিও ডিলিট হয়েছে")); }}>
                        <Trash2 size={14} />
                      </ConfirmButton>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
