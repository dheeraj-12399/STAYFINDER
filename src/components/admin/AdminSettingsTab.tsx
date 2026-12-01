import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Save, Shield, Trash2 } from 'lucide-react';
import {
  createAdminCategoryApi,
  createAdminNeighborhoodApi,
  deleteAdminCategoryApi,
  deleteAdminNeighborhoodApi,
  fetchAdminSettings,
  fetchAdminTeam,
  fetchCategoriesCatalog,
  fetchNeighborhoodsCatalog,
  grantAdminAccessApi,
  updateAdminMembershipApi,
  updateAdminSettingsApi,
} from '../../lib/adminApi';
import type { AdminTeamMember, PlatformSettingsMap } from '../../types/admin';
import type { NeighborhoodOption, PropertyCategoryOption } from '../../types/stayfinder';
import { isStepUpError } from './AdminMfaGateModal';

interface AdminSettingsTabProps {
  currentUserId: string;
  isSuperAdmin: boolean;
  onNotifyToast: (msg: string) => void;
  onRequestStepUp?: (retryAction: () => Promise<void>) => void;
  onDataChanged?: () => void;
}

export function AdminSettingsTab({
  currentUserId,
  isSuperAdmin,
  onNotifyToast,
  onRequestStepUp,
  onDataChanged,
}: AdminSettingsTabProps) {
  const [settings, setSettings] = useState<PlatformSettingsMap | null>(null);
  const [categories, setCategories] = useState<PropertyCategoryOption[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<NeighborhoodOption[]>([]);
  const [team, setTeam] = useState<AdminTeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryDesc, setNewCategoryDesc] = useState('');
  const [newHoodName, setNewHoodName] = useState('');

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminSuper, setNewAdminSuper] = useState(false);
  const [newAdminNotes, setNewAdminNotes] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, cats, hoods, admTeam] = await Promise.all([
        fetchAdminSettings(),
        fetchCategoriesCatalog(),
        fetchNeighborhoodsCatalog(),
        fetchAdminTeam(),
      ]);
      setSettings(s);
      setCategories(cats);
      setNeighborhoods(hoods);
      setTeam(admTeam);
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to load settings.');
    } finally {
      setLoading(false);
    }
  }, [onNotifyToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const executeSaveSettings = async (payload: PlatformSettingsMap) => {
    setSavingSettings(true);
    try {
      const updated = await updateAdminSettingsApi(payload);
      setSettings(updated);
      onNotifyToast('Platform settings saved and active immediately.');
      onDataChanged?.();
    } catch (err) {
      if (isStepUpError(err) && onRequestStepUp) {
        onRequestStepUp(() => executeSaveSettings(payload));
        return;
      }
      onNotifyToast(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    await executeSaveSettings(settings);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    try {
      await createAdminCategoryApi({
        name: newCategoryName.trim(),
        description: newCategoryDesc.trim() || undefined,
      });
      setNewCategoryName('');
      setNewCategoryDesc('');
      onNotifyToast('Category added.');
      await loadAll();
      onDataChanged?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to add category.');
    }
  };

  const handleDeleteCategory = async (cat: PropertyCategoryOption) => {
    try {
      await deleteAdminCategoryApi(cat.id);
      onNotifyToast(`Removed category ${cat.name}.`);
      await loadAll();
      onDataChanged?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to remove category.');
    }
  };

  const handleAddNeighborhood = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHoodName.trim()) return;
    try {
      await createAdminNeighborhoodApi({ name: newHoodName.trim() });
      setNewHoodName('');
      onNotifyToast('Neighborhood added.');
      await loadAll();
      onDataChanged?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to add neighborhood.');
    }
  };

  const handleDeleteNeighborhood = async (hood: NeighborhoodOption) => {
    try {
      await deleteAdminNeighborhoodApi(hood.id);
      onNotifyToast(`Removed neighborhood ${hood.name}.`);
      await loadAll();
      onDataChanged?.();
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to remove neighborhood.');
    }
  };

  const executeGrantAdmin = async (payload: {
    email: string;
    isSuperAdmin: boolean;
    notes?: string;
  }) => {
    try {
      await grantAdminAccessApi(payload);
      setNewAdminEmail('');
      setNewAdminNotes('');
      setNewAdminSuper(false);
      onNotifyToast('Admin access granted.');
      await loadAll();
    } catch (err) {
      if (isStepUpError(err) && onRequestStepUp) {
        onRequestStepUp(() => executeGrantAdmin(payload));
        return;
      }
      onNotifyToast(err instanceof Error ? err.message : 'Unable to grant admin access.');
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminEmail.trim()) return;
    await executeGrantAdmin({
      email: newAdminEmail.trim(),
      isSuperAdmin: newAdminSuper,
      notes: newAdminNotes.trim() || undefined,
    });
  };

  const executeToggleMembership = async (member: AdminTeamMember) => {
    try {
      await updateAdminMembershipApi(member.userId, { isActive: !member.isActive });
      onNotifyToast(
        member.isActive
          ? `Revoked admin access for ${member.email}.`
          : `Reactivated admin access for ${member.email}.`
      );
      await loadAll();
    } catch (err) {
      if (isStepUpError(err) && onRequestStepUp) {
        onRequestStepUp(() => executeToggleMembership(member));
        return;
      }
      onNotifyToast(err instanceof Error ? err.message : 'Unable to update admin membership.');
    }
  };

  if (loading && !settings) {
    return (
      <div className="sf-glass rounded-3xl p-10 text-center text-xs text-[#9BB5DB]">
        Loading platform settings &amp; catalogs...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Platform Settings Form */}
      {settings && (
        <form onSubmit={handleSaveSettings} className="sf-glass rounded-3xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Platform Rules, Fees &amp; Maintenance
              </h2>
              <p className="text-xs text-[#9BB5DB]">
                Changes apply immediately across booking quotes, hold timers, and public configuration.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="rounded-xl border border-white/15 bg-white/5 p-2 text-cyan-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] text-[#D5E6FF] mb-1">Service Fee (%)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={30}
                value={settings.service_fee_percent}
                onChange={(e) =>
                  setSettings({ ...settings, service_fee_percent: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#D5E6FF] mb-1">GST (%)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={30}
                value={settings.gst_percent}
                onChange={(e) => setSettings({ ...settings, gst_percent: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#D5E6FF] mb-1">Hold Window (min)</label>
              <input
                type="number"
                min={5}
                max={120}
                value={settings.hold_minutes}
                onChange={(e) => setSettings({ ...settings, hold_minutes: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#D5E6FF] mb-1">Min Nights</label>
              <input
                type="number"
                min={1}
                max={30}
                value={settings.min_nights}
                onChange={(e) => setSettings({ ...settings, min_nights: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#D5E6FF] mb-1">Max Nights</label>
              <input
                type="number"
                min={1}
                max={730}
                value={settings.max_nights}
                onChange={(e) => setSettings({ ...settings, max_nights: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-[#D5E6FF] mb-1">Support Email</label>
              <input
                type="email"
                value={settings.support_contact.email}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    support_contact: { ...settings.support_contact, email: e.target.value },
                  })
                }
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#D5E6FF] mb-1">Support Phone</label>
              <input
                type="text"
                value={settings.support_contact.phone}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    support_contact: { ...settings.support_contact, phone: e.target.value },
                  })
                }
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#D5E6FF] mb-1">Vizag Desk Address</label>
              <input
                type="text"
                value={settings.support_contact.office}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    support_contact: { ...settings.support_contact, office: e.target.value },
                  })
                }
                className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.maintenance_mode.enabled}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    maintenance_mode: {
                      ...settings.maintenance_mode,
                      enabled: e.target.checked,
                    },
                  })
                }
              />
              <span>Enable Platform Maintenance Banner</span>
            </label>
            <input
              type="text"
              value={settings.maintenance_mode.message}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  maintenance_mode: { ...settings.maintenance_mode, message: e.target.value },
                })
              }
              placeholder="Maintenance banner notice shown to marketplace visitors..."
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#D5E6FF] mb-1">
              Booking &amp; Cancellation Policy Summary
            </label>
            <textarea
              rows={2}
              value={settings.booking_policies.cancellationPolicy}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  booking_policies: {
                    ...settings.booking_policies,
                    cancellationPolicy: e.target.value,
                  },
                })
              }
              className="w-full rounded-xl border border-white/15 bg-[#03102B]/80 p-3 text-xs text-white"
            />
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="sf-cta-gradient inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingSettings ? 'Saving...' : 'Save Platform Settings'}</span>
          </button>
        </form>
      )}

      {/* Categories & Neighborhoods Managers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="sf-glass rounded-3xl p-5 space-y-4">
          <h3 className="font-display text-base font-bold text-white">
            Property Categories ({categories.length})
          </h3>
          <form onSubmit={handleAddCategory} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="Category name..."
              className="flex-1 rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              value={newCategoryDesc}
              onChange={(e) => setNewCategoryDesc(e.target.value)}
              placeholder="Short description (optional)"
              className="flex-1 rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="sf-cta-gradient inline-flex items-center justify-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </form>
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-white">{cat.name}</div>
                  {cat.description && (
                    <div className="text-[11px] text-[#9BB5DB]">{cat.description}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteCategory(cat)}
                  className="text-rose-300 hover:text-rose-200 p-1"
                  title="Delete category"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="sf-glass rounded-3xl p-5 space-y-4">
          <h3 className="font-display text-base font-bold text-white">
            Visakhapatnam Neighborhoods ({neighborhoods.length})
          </h3>
          <form onSubmit={handleAddNeighborhood} className="flex gap-2">
            <input
              type="text"
              value={newHoodName}
              onChange={(e) => setNewHoodName(e.target.value)}
              placeholder="Neighborhood name (e.g. Seethammadhara)..."
              className="flex-1 rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="sf-cta-gradient inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </form>
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {neighborhoods.map((hood) => (
              <div
                key={hood.id}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-[#03102B]/70 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-white">{hood.name}</span>{' '}
                  <span className="text-[11px] text-[#9BB5DB]">
                    · {hood.city}, {hood.state}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteNeighborhood(hood)}
                  className="text-rose-300 hover:text-rose-200 p-1"
                  title="Delete neighborhood"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Admin Team Access */}
      <div className="sf-glass rounded-3xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-cyan-300" />
          <h3 className="font-display text-base font-bold text-white">
            Administrator Allowlist ({team.length})
          </h3>
        </div>
        {isSuperAdmin && (
          <form onSubmit={handleGrantAdmin} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="email"
              required
              value={newAdminEmail}
              onChange={(e) => setNewAdminEmail(e.target.value)}
              placeholder="Existing verified user email..."
              className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              value={newAdminNotes}
              onChange={(e) => setNewAdminNotes(e.target.value)}
              placeholder="Role notes (optional)"
              className="rounded-xl border border-white/15 bg-[#03102B]/80 px-3 py-2 text-xs text-white"
            />
            <label className="flex items-center gap-2 text-xs text-[#D5E6FF] px-2">
              <input
                type="checkbox"
                checked={newAdminSuper}
                onChange={(e) => setNewAdminSuper(e.target.checked)}
              />
              <span>Super Admin</span>
            </label>
            <button
              type="submit"
              className="sf-cta-gradient rounded-xl px-4 py-2 text-xs font-semibold text-white"
            >
              Grant Admin Access
            </button>
          </form>
        )}

        <div className="space-y-2">
          {team.map((m) => (
            <div
              key={m.userId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#03102B]/70 px-4 py-3 text-xs"
            >
              <div>
                <div className="font-semibold text-white">
                  {m.fullName} ({m.email})
                </div>
                <div className="text-[11px] text-[#9BB5DB]">
                  {m.isSuperAdmin ? 'Super Admin' : 'Operations Admin'} ·{' '}
                  {m.isActive ? 'Active' : 'Revoked'}
                  {m.notes ? ` · ${m.notes}` : ''}
                </div>
              </div>
              {isSuperAdmin && m.userId !== currentUserId && (
                <button
                  type="button"
                  onClick={() => void executeToggleMembership(m)}
                  className={`rounded-xl px-3 py-1.5 text-[11px] font-semibold ${
                    m.isActive
                      ? 'border border-rose-400/40 bg-rose-500/15 text-rose-200'
                      : 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  }`}
                >
                  {m.isActive ? 'Revoke Access' : 'Restore Access'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
