import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  ACCOMMODATION_CATEGORIES,
  VIZAG_AREAS,
  type BookingMode,
  type OwnerBillingUnit,
  type OwnerPropertyRecord,
} from '../../types/stayfinder';
import { createOwnerPropertyApi, updateOwnerPropertyApi } from '../../lib/ownerApi';
import { trackAnalyticsEvent } from '../../lib/analytics';
import { COMMON_PROPERTY_AMENITIES } from './ownerStatusHelpers';

interface OwnerPropertyEditorModalProps {
  property: OwnerPropertyRecord | null;
  categories: string[];
  neighborhoods: string[];
  onClose: () => void;
  onSaved: (saved: OwnerPropertyRecord, mode: 'created' | 'updated') => Promise<void> | void;
  onNotifyToast: (msg: string) => void;
}

export function OwnerPropertyEditorModal({
  property,
  categories,
  neighborhoods,
  onClose,
  onSaved,
  onNotifyToast,
}: OwnerPropertyEditorModalProps) {
  const isEditing = Boolean(property);
  const categoryOptions = Array.from(
    new Set([...(categories.length > 0 ? categories : []), ...ACCOMMODATION_CATEGORIES])
  );
  const areaOptions = Array.from(
    new Set([...(neighborhoods.length > 0 ? neighborhoods : []), ...VIZAG_AREAS])
  );

  const [title, setTitle] = useState(property?.title || '');
  const [propertyName, setPropertyName] = useState(property?.propertyName || '');
  const [category, setCategory] = useState(property?.categoryName || categoryOptions[0] || 'Apartments');
  const [propertyType, setPropertyType] = useState(
    property?.propertyType || property?.categoryName || 'Apartments'
  );
  const [neighborhood, setNeighborhood] = useState(
    property?.neighborhood || areaOptions[0] || 'Beach Road'
  );
  const [address, setAddress] = useState(property?.address || '');
  const [city, setCity] = useState(property?.city || 'Visakhapatnam');
  const [stateVal, setStateVal] = useState(property?.state || 'Andhra Pradesh');
  const [country, setCountry] = useState(property?.country || 'India');
  const [postalCode, setPostalCode] = useState(property?.postalCode || '');
  const [latitude, setLatitude] = useState(
    property?.latitude !== null && property?.latitude !== undefined ? String(property.latitude) : ''
  );
  const [longitude, setLongitude] = useState(
    property?.longitude !== null && property?.longitude !== undefined ? String(property.longitude) : ''
  );
  const [description, setDescription] = useState(property?.description || '');
  const [bookingMode, setBookingMode] = useState<BookingMode>(
    property?.bookingMode || 'owner_approval'
  );
  const [securityDeposit, setSecurityDeposit] = useState(property?.securityDeposit ?? 0);
  const [amenities, setAmenities] = useState<string[]>(
    property?.amenities?.length
      ? property.amenities
      : ['High-Speed Wi-Fi', 'Air Conditioning', '24/7 Power Backup']
  );
  const [customAmenity, setCustomAmenity] = useState('');
  const [rules, setRules] = useState<string[]>(
    property?.rules?.length ? property.rules : ['Government ID required at check-in']
  );
  const [newRule, setNewRule] = useState('');
  const [policies, setPolicies] = useState<string[]>(
    property?.policies?.length
      ? property.policies
      : ['Transparent INR pricing with zero hidden fees']
  );
  const [newPolicy, setNewPolicy] = useState('');

  // Optional initial room when creating a property
  const [includeInitialRoom, setIncludeInitialRoom] = useState(!isEditing);
  const [roomName, setRoomName] = useState('Primary Coastal Suite');
  const [roomType, setRoomType] = useState('Private Suite');
  const [roomCapacity, setRoomCapacity] = useState(2);
  const [roomUnits, setRoomUnits] = useState(2);
  const [roomPrice, setRoomPrice] = useState(2500);
  const [roomBillingUnit, setRoomBillingUnit] = useState<OwnerBillingUnit>('night');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const toggleAmenity = (label: string) => {
    setAmenities((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const addCustomAmenity = () => {
    const clean = customAmenity.trim();
    if (!clean) return;
    if (!amenities.some((a) => a.toLowerCase() === clean.toLowerCase())) {
      setAmenities((prev) => [...prev, clean]);
    }
    setCustomAmenity('');
  };

  const addRule = () => {
    const clean = newRule.trim();
    if (!clean) return;
    setRules((prev) => [...prev, clean]);
    setNewRule('');
  };

  const addPolicy = () => {
    const clean = newPolicy.trim();
    if (!clean) return;
    setPolicies((prev) => [...prev, clean]);
    setNewPolicy('');
  };

  const handleSave = async (submitForApproval: boolean) => {
    if (submitting) return;
    setError(null);
    if (title.trim().length < 3) {
      setError('Property title must be at least 3 characters.');
      return;
    }
    if (!neighborhood.trim()) {
      setError('Please select a Visakhapatnam neighborhood.');
      return;
    }
    if (address.trim().length < 4) {
      setError('Full street address is required.');
      return;
    }
    if (!isEditing && submitForApproval && !includeInitialRoom) {
      setError('Include at least one initial room before submitting for admin approval, or save as Draft first.');
      return;
    }

    setSubmitting(true);
    try {
      const basePayload: Record<string, unknown> = {
        title: title.trim(),
        propertyName: (propertyName.trim() || title.trim()),
        category,
        propertyType: propertyType.trim() || category,
        neighborhood: neighborhood.trim(),
        address: address.trim(),
        city: city.trim() || 'Visakhapatnam',
        state: stateVal.trim() || 'Andhra Pradesh',
        country: country.trim() || 'India',
        postalCode: postalCode.trim(),
        latitude: latitude.trim() === '' ? null : Number(latitude),
        longitude: longitude.trim() === '' ? null : Number(longitude),
        description: description.trim(),
        bookingMode,
        securityDeposit: Math.max(0, Number(securityDeposit) || 0),
        amenities,
        rules,
        policies,
      };

      if (isEditing && property) {
        const res = await updateOwnerPropertyApi(property.id, basePayload);
        onNotifyToast('Property details updated in Supabase.');
        await onSaved(res.property, 'updated');
      } else {
        if (includeInitialRoom) {
          basePayload.initialRoom = {
            roomName: roomName.trim() || 'Primary Suite',
            roomType: roomType.trim() || 'Standard Room',
            capacity: Math.max(1, Number(roomCapacity) || 2),
            totalUnits: Math.max(1, Number(roomUnits) || 1),
            pricePerNight: Math.max(100, Number(roomPrice) || 1500),
            billingUnit: roomBillingUnit,
            amenities: amenities.slice(0, 6),
          };
        }
        basePayload.submitForApproval = submitForApproval;
        const res = await createOwnerPropertyApi(basePayload);
        trackAnalyticsEvent({
          eventName: 'owner_listing_created',
          area: neighborhood.trim(),
          category,
          propertyId: res.property.id,
          metadata: {
            submittedForApproval: submitForApproval,
          },
        });
        onNotifyToast(
          submitForApproval
            ? 'Property saved and submitted for admin approval.'
            : 'Property saved as draft in Supabase.'
        );
        await onSaved(res.property, 'created');
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save property.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl sf-glass-glow p-5 sm:p-7 my-auto max-h-[92vh] overflow-y-auto space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              {isEditing ? `Edit Property · ${property?.title}` : 'Add New Property Listing'}
            </h2>
            <p className="text-xs text-[#9BB5DB] mt-0.5">
              Changes save directly to Supabase PostgreSQL. Admin approval is required before new
              listings appear in public search.
            </p>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Listing Title *</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Bayview Suites Beach Road"
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Display Property Name</span>
            <input
              type="text"
              value={propertyName}
              onChange={(e) => setPropertyName(e.target.value)}
              placeholder="Defaults to Listing Title"
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Category *</span>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPropertyType(e.target.value);
              }}
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            >
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Property Type Label</span>
            <input
              type="text"
              value={propertyType}
              onChange={(e) => setPropertyType(e.target.value)}
              placeholder="e.g., Boutique Serviced Apartment"
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Neighborhood / Vizag Locality *</span>
            <select
              value={areaOptions.includes(neighborhood) ? neighborhood : 'CUSTOM'}
              onChange={(e) => {
                if (e.target.value !== 'CUSTOM') setNeighborhood(e.target.value);
              }}
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            >
              {areaOptions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Booking Workflow</span>
            <select
              value={bookingMode}
              onChange={(e) => setBookingMode(e.target.value as BookingMode)}
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            >
              <option value="owner_approval">Owner Approval Required</option>
              <option value="instant">Instant Booking (15-min Hold)</option>
            </select>
          </label>

          <label className="block sm:col-span-2">
            <span className="text-xs text-[#A6BFE4]">Street Address *</span>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Door No, Street, Landmark, Visakhapatnam"
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">Security Deposit (INR)</span>
            <input
              type="number"
              min={0}
              value={securityDeposit}
              onChange={(e) => setSecurityDeposit(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white tabular-nums"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">City</span>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#A6BFE4]">State</span>
            <input
              type="text"
              value={stateVal}
              onChange={(e) => setStateVal(e.target.value)}
              className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
            />
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[11px] text-[#A6BFE4]">Country</span>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-2 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[#A6BFE4]">PIN Code</span>
              <input
                type="text"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="530003"
                className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-2 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-[#A6BFE4]">Lat / Lng</span>
              <div className="mt-1 flex gap-1">
                <input
                  type="text"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  placeholder="17.71"
                  className="w-1/2 rounded-lg border border-cyan-400/30 bg-[#03102B] px-1.5 py-2 text-[11px] text-white"
                />
                <input
                  type="text"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  placeholder="83.32"
                  className="w-1/2 rounded-lg border border-cyan-400/30 bg-[#03102B] px-1.5 py-2 text-[11px] text-white"
                />
              </div>
            </label>
          </div>
        </div>

        <label className="block">
          <span className="text-xs text-[#A6BFE4]">Property Description</span>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe room comfort, proximity to RK Beach / Rushikonda IT Park / MVP Colony, meals, and host support..."
            className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-2 text-xs text-white"
          />
        </label>

        {/* Property Amenities */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#D5E6FF]">Property Amenities</div>
          <div className="flex flex-wrap gap-2">
            {Array.from(new Set([...COMMON_PROPERTY_AMENITIES, ...amenities])).map((item) => {
              const selected = amenities.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleAmenity(item)}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selected
                      ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                      : 'border-white/15 bg-white/5 text-[#9BB5DB] hover:border-white/30'
                  }`}
                >
                  {item}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2 max-w-sm pt-1">
            <input
              type="text"
              value={customAmenity}
              onChange={(e) => setCustomAmenity(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomAmenity();
                }
              }}
              placeholder="Add custom amenity..."
              className="flex-1 rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={addCustomAmenity}
              className="rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200"
            >
              Add
            </button>
          </div>
        </div>

        {/* House Rules & Cancellation/Stay Policies */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-white">House Rules</div>
            <div className="space-y-1.5">
              {rules.map((r, idx) => (
                <div
                  key={`${r}_${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs text-[#D5E6FF]"
                >
                  <span className="truncate">{r}</span>
                  <button
                    type="button"
                    onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-rose-300 hover:text-rose-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={newRule}
                onChange={(e) => setNewRule(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addRule();
                  }
                }}
                placeholder="e.g., Quiet hours after 10 PM"
                className="flex-1 rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={addRule}
                className="rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#03102B]/70 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-white">Booking &amp; Stay Policies</div>
            <div className="space-y-1.5">
              {policies.map((p, idx) => (
                <div
                  key={`${p}_${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs text-[#D5E6FF]"
                >
                  <span className="truncate">{p}</span>
                  <button
                    type="button"
                    onClick={() => setPolicies((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-rose-300 hover:text-rose-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={newPolicy}
                onChange={(e) => setNewPolicy(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addPolicy();
                  }
                }}
                placeholder="e.g., Free cancellation up to 48 hours"
                className="flex-1 rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={addPolicy}
                className="rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Optional Initial Room Setup (Create Mode Only) */}
        {!isEditing && (
          <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/5 p-4 space-y-3">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-white">
                  Configure First Room / Unit Now
                </div>
                <div className="text-[11px] text-[#9BB5DB]">
                  Required to submit for admin approval (you can add more room types right after).
                </div>
              </div>
              <input
                type="checkbox"
                checked={includeInitialRoom}
                onChange={(e) => setIncludeInitialRoom(e.target.checked)}
                className="h-4 w-4 accent-[#00D9FF]"
              />
            </label>

            {includeInitialRoom && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-1">
                <label className="block lg:col-span-2">
                  <span className="text-[11px] text-[#A6BFE4]">Room / Unit Name</span>
                  <input
                    type="text"
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#A6BFE4]">Room Type</span>
                  <input
                    type="text"
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#A6BFE4]">Price (INR)</span>
                  <input
                    type="number"
                    min={100}
                    value={roomPrice}
                    onChange={(e) => setRoomPrice(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-3 py-1.5 text-xs text-white tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#A6BFE4]">Billing Unit</span>
                  <select
                    value={roomBillingUnit}
                    onChange={(e) => setRoomBillingUnit(e.target.value as OwnerBillingUnit)}
                    className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="night">Per Night</option>
                    <option value="month">Per Month</option>
                    <option value="day">Per Day</option>
                    <option value="hour">Per Hour</option>
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[11px] text-[#A6BFE4]">Guests</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={roomCapacity}
                      onChange={(e) => setRoomCapacity(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2 py-1.5 text-xs text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#A6BFE4]">Units</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={roomUnits}
                      onChange={(e) => setRoomUnits(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-cyan-400/30 bg-[#03102B] px-2 py-1.5 text-xs text-white"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-white/10 pt-4">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
          >
            Cancel
          </button>

          {isEditing ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSave(false)}
              className="sf-cta-gradient rounded-xl px-5 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              {submitting ? 'Saving Changes...' : 'Save Property Changes'}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSave(false)}
                className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-60"
              >
                {submitting ? 'Saving...' : 'Save as Draft'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSave(true)}
                className="sf-cta-gradient rounded-xl px-5 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Save & Submit for Approval'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
