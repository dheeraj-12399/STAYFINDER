import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteOwnerPropertyImageApi,
  deleteOwnerRoomImageApi,
  reorderOwnerPropertyImagesApi,
  reorderOwnerRoomImagesApi,
  updateOwnerPropertyImageApi,
  updateOwnerRoomImageApi,
  uploadOwnerPropertyImageFile,
  uploadOwnerRoomImageFile,
  validateOwnerImageFile,
} from '../../lib/ownerApi';
import type { OwnerImageRecord } from '../../types/stayfinder';
import { OwnerConfirmDialog } from './ownerStatusHelpers';

interface OwnerPhotoGalleryModalProps {
  targetType: 'property' | 'room';
  targetId: string;
  targetName: string;
  initialImages: OwnerImageRecord[];
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
  onNotifyToast: (msg: string) => void;
}

export function OwnerPhotoGalleryModal({
  targetType,
  targetId,
  targetName,
  initialImages,
  onClose,
  onUpdated,
  onNotifyToast,
}: OwnerPhotoGalleryModalProps) {
  const [images, setImages] = useState<OwnerImageRecord[]>(initialImages);
  const [captionInput, setCaptionInput] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingLabel, setUploadingLabel] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingCaptions, setEditingCaptions] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<OwnerImageRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const list = Array.from(files);

    for (let i = 0; i < list.length; i += 1) {
      const file = list[i];
      try {
        validateOwnerImageFile(file);
        setUploadingLabel(`Uploading ${file.name} (${i + 1}/${list.length})...`);
        setUploadProgress(10);
        const res =
          targetType === 'property'
            ? await uploadOwnerPropertyImageFile(targetId, file, {
                caption: captionInput.trim() || undefined,
                isCover: images.length === 0 && i === 0,
                onProgress: (pct) => setUploadProgress(pct),
              })
            : await uploadOwnerRoomImageFile(targetId, file, {
                caption: captionInput.trim() || undefined,
                isCover: images.length === 0 && i === 0,
                onProgress: (pct) => setUploadProgress(pct),
              });

        setImages((prev) => [...prev, res.image]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to upload ${file.name}.`;
        setError(msg);
        onNotifyToast(msg);
        break;
      }
    }

    setUploadProgress(null);
    setUploadingLabel(null);
    setCaptionInput('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    await onUpdated();
    onNotifyToast('Photo uploaded to Supabase Storage.');
  };

  const handleSetCover = async (img: OwnerImageRecord) => {
    setBusyId(img.id);
    setError(null);
    try {
      const res =
        targetType === 'property'
          ? await updateOwnerPropertyImageApi(targetId, img.id, { isCover: true })
          : await updateOwnerRoomImageApi(targetId, img.id, { isCover: true });
      setImages(res.images);
      await onUpdated();
      onNotifyToast('Cover photo updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update cover image.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCaption = async (img: OwnerImageRecord) => {
    const nextCap = editingCaptions[img.id] ?? img.caption ?? '';
    setBusyId(img.id);
    setError(null);
    try {
      const res =
        targetType === 'property'
          ? await updateOwnerPropertyImageApi(targetId, img.id, { caption: nextCap })
          : await updateOwnerRoomImageApi(targetId, img.id, { caption: nextCap });
      setImages(res.images);
      await onUpdated();
      onNotifyToast('Photo caption saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save caption.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= images.length) return;
    const reordered = images.slice();
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setImages(reordered);

    try {
      const ids = reordered.map((i) => i.id);
      const res =
        targetType === 'property'
          ? await reorderOwnerPropertyImagesApi(targetId, ids)
          : await reorderOwnerRoomImagesApi(targetId, ids);
      setImages(res.images);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save photo order.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setError(null);
    try {
      const res =
        targetType === 'property'
          ? await deleteOwnerPropertyImageApi(targetId, deleteTarget.id)
          : await deleteOwnerRoomImageApi(targetId, deleteTarget.id);
      setImages(res.images);
      setDeleteTarget(null);
      await onUpdated();
      onNotifyToast('Photo deleted from gallery and Supabase Storage.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete photo.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl sf-glass-glow p-5 sm:p-6 my-auto max-h-[92vh] overflow-y-auto space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-3.5">
          <div>
            <div className="text-[11px] font-semibold text-cyan-300 uppercase tracking-wider">
              Supabase Storage Gallery · stayfinder-images
            </div>
            <h2 className="font-display text-xl font-bold text-white mt-0.5">
              {targetType === 'property' ? 'Property Photos' : 'Room Photos'} · {targetName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-400/50 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Upload Bar */}
        <div className="rounded-2xl border border-dashed border-cyan-400/45 bg-[#03102B]/75 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <input
              type="text"
              value={captionInput}
              onChange={(e) => setCaptionInput(e.target.value)}
              placeholder="Optional caption for uploaded photo(s)..."
              className="flex-1 rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => void handleFilesSelected(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadProgress !== null}
              onClick={() => fileInputRef.current?.click()}
              className="sf-cta-gradient inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shrink-0 disabled:opacity-60"
            >
              <Upload className="h-4 w-4" />
              <span>Upload JPEG / PNG / WebP</span>
            </button>
          </div>
          <div className="text-[11px] text-[#9BB5DB]">
            Allowed formats: JPEG, PNG, WebP · Maximum file size: 10 MB per photo.
          </div>

          {uploadProgress !== null && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-cyan-200">
                <span>{uploadingLabel || 'Uploading...'}</span>
                <span className="tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#087BFF] to-[#00D9FF] transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Image Grid */}
        {images.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#03102B]/60 p-10 text-center space-y-2">
            <ImagePlus className="h-8 w-8 text-cyan-300 mx-auto" />
            <div className="text-sm font-semibold text-white">No photos uploaded yet</div>
            <p className="text-xs text-[#9BB5DB]">
              Upload high-resolution photos to showcase this {targetType} to Visakhapatnam guests.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {images.map((img, idx) => {
              const draftCaption = editingCaptions[img.id] ?? img.caption ?? '';
              const isBusy = busyId === img.id;
              return (
                <div
                  key={img.id}
                  className="rounded-2xl border border-white/15 bg-[#03102B]/85 overflow-hidden flex flex-col"
                >
                  <div className="relative h-44 bg-black/40">
                    <img
                      src={img.imageUrl}
                      alt={img.caption || targetName}
                      className="h-full w-full object-cover"
                    />
                    {img.isCover && (
                      <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-md border border-emerald-400/60 bg-emerald-950/85 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                        <Star className="h-3 w-3 fill-emerald-300 text-emerald-300" />
                        Cover Photo
                      </span>
                    )}
                    <span className="absolute top-2.5 right-2.5 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-mono text-slate-200">
                      #{idx + 1}
                    </span>
                  </div>

                  <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={draftCaption}
                        onChange={(e) =>
                          setEditingCaptions((prev) => ({ ...prev, [img.id]: e.target.value }))
                        }
                        placeholder="Add caption..."
                        className="flex-1 rounded-lg border border-white/15 bg-[#04132F] px-2.5 py-1.5 text-[11px] text-white"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveCaption(img)}
                        className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
                      >
                        Save
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pt-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0 || isBusy}
                          onClick={() => void handleMove(idx, -1)}
                          title="Move earlier"
                          className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-200 hover:bg-white/15 disabled:opacity-35"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === images.length - 1 || isBusy}
                          onClick={() => void handleMove(idx, 1)}
                          title="Move later"
                          className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-200 hover:bg-white/15 disabled:opacity-35"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!img.isCover && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetCover(img)}
                            className="rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20"
                          >
                            Set Cover
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDeleteTarget(img)}
                          title="Delete photo"
                          className="rounded-lg border border-rose-400/40 bg-rose-500/15 p-1.5 text-rose-200 hover:bg-rose-500/25"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <OwnerConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Photo Permanently?"
        description="This will remove the photo from the gallery and delete the file from Supabase Storage (stayfinder-images)."
        confirmLabel="Delete Photo"
        destructive
        loading={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
