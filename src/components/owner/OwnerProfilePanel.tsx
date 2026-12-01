import { useRef, useState } from 'react';
import { Camera, ShieldCheck, User } from 'lucide-react';
import {
  updateOwnerProfileApi,
  uploadOwnerAvatarFile,
  validateOwnerImageFile,
} from '../../lib/ownerApi';
import type { UserProfile } from '../../types/stayfinder';

interface OwnerProfilePanelProps {
  user: UserProfile;
  onUserUpdated: (updated: UserProfile) => void;
  onNotifyToast: (msg: string) => void;
}

export function OwnerProfilePanel({
  user,
  onUserUpdated,
  onNotifyToast,
}: OwnerProfilePanelProps) {
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone || '');
  const [saving, setSaving] = useState(false);
  const [avatarProgress, setAvatarProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      const res = await updateOwnerProfileApi({
        name: name.trim(),
        phone: phone.trim(),
      });
      onUserUpdated(res.user);
      onNotifyToast('Owner profile updated in Supabase.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update owner profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      validateOwnerImageFile(file);
      setAvatarProgress(15);
      const { avatarUrl } = await uploadOwnerAvatarFile(file, (pct) => setAvatarProgress(pct));
      const res = await updateOwnerProfileApi({ avatarUrl });
      onUserUpdated(res.user);
      onNotifyToast('Host profile photo uploaded to Supabase Storage.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload profile photo.';
      setError(msg);
      onNotifyToast(msg);
    } finally {
      setAvatarProgress(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="sf-glass rounded-3xl p-5 sm:p-7 max-w-2xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4 border-b border-white/10 pb-5">
        <div className="relative h-20 w-20 rounded-2xl overflow-hidden border border-cyan-400/40 bg-[#03102B] flex items-center justify-center shrink-0">
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="font-display text-2xl font-bold text-[#00D9FF]">
              {user.avatarInitials}
            </span>
          )}
        </div>

        <div className="space-y-1.5 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-bold text-white">{user.name}</h2>
            <span className="inline-flex items-center gap-1 rounded-md border border-cyan-400/50 bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold text-cyan-200">
              <ShieldCheck className="h-3 w-3" />
              Property Owner
            </span>
          </div>
          <div className="text-xs text-[#9BB5DB]">{user.email}</div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleAvatarSelected(e.target.files?.[0])}
              className="hidden"
            />
            <button
              type="button"
              disabled={avatarProgress !== null}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{avatarProgress !== null ? `Uploading ${avatarProgress}%` : 'Upload Host Photo'}</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-400/50 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSaveProfile} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Host / Business Display Name *</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-xs text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Contact Phone</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3.5 py-2.5 text-xs text-white"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl border border-white/10 bg-[#03102B]/60 p-3">
            <div className="text-[11px] text-[#9BB5DB]">Verified Account Email</div>
            <div className="font-semibold text-white mt-0.5 truncate">{user.email}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#03102B]/60 p-3">
            <div className="text-[11px] text-[#9BB5DB]">Account Role &amp; Auth</div>
            <div className="font-semibold text-white mt-0.5 flex items-center gap-1.5 capitalize">
              <User className="h-3.5 w-3.5 text-cyan-300" />
              {user.role} · {user.authProvider} Sign-In
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="sf-cta-gradient rounded-xl px-6 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
        >
          {saving ? 'Saving Profile...' : 'Save Host Profile'}
        </button>
      </form>
    </div>
  );
}
