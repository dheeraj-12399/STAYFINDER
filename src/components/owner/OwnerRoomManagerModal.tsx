import { useState } from 'react';
import { BedDouble, Camera, Edit3, Plus, Trash2, Users, X } from 'lucide-react';
import { formatINR } from '../../lib/api';
import {
  createOwnerRoomApi,
  deleteOwnerRoomApi,
  updateOwnerRoomApi,
} from '../../lib/ownerApi';
import type {
  OwnerBillingUnit,
  OwnerPropertyRecord,
  OwnerRoomRecord,
} from '../../types/stayfinder';
import { COMMON_ROOM_AMENITIES, OwnerConfirmDialog } from './ownerStatusHelpers';
import { OwnerPhotoGalleryModal } from './OwnerPhotoGalleryModal';

interface OwnerRoomManagerModalProps {
  property: OwnerPropertyRecord;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
  onNotifyToast: (msg: string) => void;
}

interface RoomFormState {
  roomName: string;
  roomType: string;
  description: string;
  capacity: number;
  totalUnits: number;
  pricePerNight: number;
  discountPrice: string;
  billingUnit: OwnerBillingUnit;
  amenities: string[];
  isAvailable: boolean;
}

const DEFAULT_ROOM_FORM: RoomFormState = {
  roomName: '',
  roomType: 'Private Room',
  description: '',
  capacity: 2,
  totalUnits: 2,
  pricePerNight: 2500,
  discountPrice: '',
  billingUnit: 'night',
  amenities: ['Attached Washroom', 'Air Conditioning', 'High-Speed Wi-Fi'],
  isAvailable: true,
};

export function OwnerRoomManagerModal({
  property,
  onClose,
  onUpdated,
  onNotifyToast,
}: OwnerRoomManagerModalProps) {
  const [editingRoom, setEditingRoom] = useState<OwnerRoomRecord | null>(null);
  const [showForm, setShowForm] = useState(property.rooms.length === 0);
  const [form, setForm] = useState<RoomFormState>(DEFAULT_ROOM_FORM);
  const [customAmenity, setCustomAmenity] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OwnerRoomRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [galleryRoom, setGalleryRoom] = useState<OwnerRoomRecord | null>(null);

  const openCreateForm = () => {
    setEditingRoom(null);
    setForm(DEFAULT_ROOM_FORM);
    setError(null);
    setShowForm(true);
  };

  const openEditForm = (room: OwnerRoomRecord) => {
    setEditingRoom(room);
    setForm({
      roomName: room.roomName,
      roomType: room.roomType,
      description: room.description,
      capacity: room.capacity,
      totalUnits: room.totalUnits,
      pricePerNight: room.pricePerNight,
      discountPrice: room.discountPrice !== null ? String(room.discountPrice) : '',
      billingUnit: room.billingUnit,
      amenities: room.amenities,
      isAvailable: room.isAvailable,
    });
    setError(null);
    setShowForm(true);
  };

  const toggleAmenity = (label: string) => {
    setForm((prev) => ({
      ...prev,
      amenities: prev.amenities.includes(label)
        ? prev.amenities.filter((a) => a !== label)
        : [...prev.amenities, label],
    }));
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.roomName.trim().length < 2) {
      setError('Room name must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(form.pricePerNight) || form.pricePerNight <= 0) {
      setError('Price must be greater than zero.');
      return;
    }
    if (form.discountPrice.trim() !== '') {
      const disc = Number(form.discountPrice);
      if (!Number.isFinite(disc) || disc < 0 || disc >= form.pricePerNight) {
        setError('Discount price must be non-negative and lower than the base price.');
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        roomName: form.roomName.trim(),
        roomType: form.roomType.trim() || 'Standard Room',
        description: form.description.trim(),
        capacity: Math.max(1, Math.floor(Number(form.capacity) || 1)),
        totalUnits: Math.max(1, Math.floor(Number(form.totalUnits) || 1)),
        pricePerNight: Number(form.pricePerNight),
        discountPrice:
          form.discountPrice.trim() === '' ? null : Number(form.discountPrice.trim()),
        billingUnit: form.billingUnit,
        amenities: form.amenities,
        isAvailable: form.isAvailable,
      };

      if (editingRoom) {
        await updateOwnerRoomApi(editingRoom.id, payload);
        onNotifyToast('Room updated in Supabase.');
      } else {
        await createOwnerRoomApi(property.id, payload);
        onNotifyToast('New room added to property.');
      }
      setShowForm(false);
      setEditingRoom(null);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save room.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAvailability = async (room: OwnerRoomRecord) => {
    try {
      await updateOwnerRoomApi(room.id, { isAvailable: !room.isAvailable });
      await onUpdated();
      onNotifyToast(
        !room.isAvailable
          ? `${room.roomName} is now available for booking.`
          : `${room.roomName} marked temporarily unavailable.`
      );
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Unable to toggle room availability.');
    }
  };

  const handleConfirmDeleteRoom = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteOwnerRoomApi(deleteTarget.id);
      setDeleteTarget(null);
      await onUpdated();
      onNotifyToast('Room deleted from property.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete room.';
      setError(msg);
      onNotifyToast(msg);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl sf-glass-glow p-5 sm:p-6 my-auto max-h-[92vh] overflow-y-auto space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-3.5">
          <div>
            <div className="text-[11px] font-semibold text-cyan-300 uppercase tracking-wider">
              Room &amp; Inventory Manager
            </div>
            <h2 className="font-display text-xl font-bold text-white mt-0.5">
              {property.title} ({property.rooms.length} Room Type
              {property.rooms.length === 1 ? '' : 's'})
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openCreateForm}
              className="sf-cta-gradient inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Room</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-400/50 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Create / Edit Room Form */}
        {showForm && (
          <form
            onSubmit={handleSaveRoom}
            className="rounded-2xl border border-cyan-400/35 bg-[#03102B]/90 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">
                {editingRoom ? `Edit Room · ${editingRoom.roomName}` : 'Add New Room / Unit Type'}
              </h3>
              {property.rooms.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingRoom(null);
                  }}
                  className="text-xs text-[#9BB5DB] hover:text-white"
                >
                  Close Form
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <label className="block">
                <span className="text-xs text-[#A6BFE4]">Room / Unit Title *</span>
                <input
                  type="text"
                  required
                  value={form.roomName}
                  onChange={(e) => setForm((p) => ({ ...p, roomName: e.target.value }))}
                  placeholder="e.g., Twin Sea-Facing Room"
                  className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white"
                />
              </label>

              <label className="block">
                <span className="text-xs text-[#A6BFE4]">Room Type</span>
                <input
                  type="text"
                  value={form.roomType}
                  onChange={(e) => setForm((p) => ({ ...p, roomType: e.target.value }))}
                  placeholder="e.g., Deluxe Suite / Twin Sharing"
                  className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white"
                />
              </label>

              <label className="block">
                <span className="text-xs text-[#A6BFE4]">Billing Unit</span>
                <select
                  value={form.billingUnit}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, billingUnit: e.target.value as OwnerBillingUnit }))
                  }
                  className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white"
                >
                  <option value="night">Per Night</option>
                  <option value="month">Per Month</option>
                  <option value="day">Per Day</option>
                  <option value="hour">Per Hour</option>
                </select>
              </label>

              <label className="block">
                <span className="text-xs text-[#A6BFE4]">Base Price (INR) *</span>
                <input
                  type="number"
                  min={100}
                  required
                  value={form.pricePerNight}
                  onChange={(e) => setForm((p) => ({ ...p, pricePerNight: Number(e.target.value) }))}
                  className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white tabular-nums"
                />
              </label>

              <label className="block">
                <span className="text-xs text-[#A6BFE4]">Discounted Price (Optional INR)</span>
                <input
                  type="number"
                  min={0}
                  value={form.discountPrice}
                  onChange={(e) => setForm((p) => ({ ...p, discountPrice: e.target.value }))}
                  placeholder="Leave blank if no discount"
                  className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white tabular-nums"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-xs text-[#A6BFE4]">Max Guests</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={form.capacity}
                    onChange={(e) => setForm((p) => ({ ...p, capacity: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[#A6BFE4]">Total Units</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={form.totalUnits}
                    onChange={(e) => setForm((p) => ({ ...p, totalUnits: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white"
                  />
                </label>
              </div>
            </div>

            <label className="block">
              <span className="text-xs text-[#A6BFE4]">Room Description</span>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Bed setup, view, ventilation, workspace notes..."
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#04132F] px-3 py-2 text-xs text-white"
              />
            </label>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#D5E6FF]">Room Amenities</div>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(new Set([...COMMON_ROOM_AMENITIES, ...form.amenities])).map((item) => {
                  const selected = form.amenities.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleAmenity(item)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                        selected
                          ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                          : 'border-white/15 bg-white/5 text-[#9BB5DB]'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2 max-w-xs">
                <input
                  type="text"
                  value={customAmenity}
                  onChange={(e) => setCustomAmenity(e.target.value)}
                  placeholder="Custom room amenity..."
                  className="flex-1 rounded-lg border border-cyan-400/30 bg-[#04132F] px-2.5 py-1 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = customAmenity.trim();
                    if (!clean) return;
                    if (!form.amenities.includes(clean)) {
                      setForm((p) => ({ ...p, amenities: [...p.amenities, clean] }));
                    }
                    setCustomAmenity('');
                  }}
                  className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-xs text-cyan-200"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#D5E6FF] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isAvailable}
                  onChange={(e) => setForm((p) => ({ ...p, isAvailable: e.target.checked }))}
                  className="h-4 w-4 accent-[#00D9FF]"
                />
                <span>Room is open for bookings (Available)</span>
              </label>

              <button
                type="submit"
                disabled={saving}
                className="sf-cta-gradient rounded-xl px-5 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingRoom ? 'Update Room' : 'Save New Room'}
              </button>
            </div>
          </form>
        )}

        {/* Existing Rooms List */}
        {property.rooms.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#03102B]/60 p-8 text-center text-xs text-[#9BB5DB]">
            No rooms added yet. Add at least one room type so guests can book and admin can approve
            this listing.
          </div>
        ) : (
          <div className="space-y-3">
            {property.rooms.map((room) => (
              <div
                key={room.id}
                className="rounded-2xl border border-white/15 bg-[#03102B]/75 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="h-16 w-20 rounded-xl overflow-hidden bg-white/5 shrink-0 border border-white/10">
                    {room.images[0]?.imageUrl ? (
                      <img
                        src={room.images[0].imageUrl}
                        alt={room.roomName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center text-[#9BB5DB]">
                        <BedDouble className="h-5 w-5" />
                      </div>
                    )}
                  </div>

                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-white">
                        {room.roomName}
                      </span>
                      <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-[#B9C9E5]">
                        {room.roomType}
                      </span>
                      <span
                        className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                          room.isAvailable
                            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                            : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                        }`}
                      >
                        {room.isAvailable ? 'Bookable' : 'Paused'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#D5E6FF] tabular-nums">
                      <span className="font-bold text-[#00D9FF]">
                        {room.discountPrice !== null ? (
                          <>
                            {formatINR(room.discountPrice)}{' '}
                            <span className="line-through text-[#9BB5DB] font-normal text-[11px]">
                              {formatINR(room.pricePerNight)}
                            </span>
                          </>
                        ) : (
                          formatINR(room.pricePerNight)
                        )}
                        /{room.billingUnit}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#9BB5DB]">
                        <Users className="h-3.5 w-3.5" /> {room.capacity} guests
                      </span>
                      <span className="text-[#9BB5DB]">
                        {room.totalUnits} total unit{room.totalUnits === 1 ? '' : 's'}
                      </span>
                      {room.activeBookingsCount > 0 && (
                        <span className="text-cyan-300">
                          {room.activeBookingsCount} active booking(s)
                        </span>
                      )}
                    </div>

                    {room.amenities.length > 0 && (
                      <div className="text-[11px] text-[#9BB5DB] truncate">
                        {room.amenities.slice(0, 5).join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setGalleryRoom(room)}
                    className="inline-flex items-center gap-1 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>Photos ({room.images.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleAvailability(room)}
                    className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10"
                  >
                    {room.isAvailable ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(room)}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(room)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {galleryRoom && (
        <OwnerPhotoGalleryModal
          targetType="room"
          targetId={galleryRoom.id}
          targetName={galleryRoom.roomName}
          initialImages={galleryRoom.images}
          onClose={() => setGalleryRoom(null)}
          onUpdated={onUpdated}
          onNotifyToast={onNotifyToast}
        />
      )}

      <OwnerConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete Room "${deleteTarget?.roomName || ''}"?`}
        description="This permanently removes the room type and its photos. Rooms with existing booking history or active holds cannot be deleted (disable availability instead)."
        confirmLabel="Delete Room"
        destructive
        loading={deleting}
        onConfirm={() => void handleConfirmDeleteRoom()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
