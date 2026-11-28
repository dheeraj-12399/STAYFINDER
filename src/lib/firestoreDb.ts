import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { apiRequest } from './api';
import {
  ACCOMMODATION_CATEGORIES,
  VIZAG_AREAS,
  type AppNotification,
  type BookingMode,
  type BookingRecord,
  type MessageItem,
  type PlatformStats,
  type Property,
  type PropertyReview,
  type RoomInventory,
  type SavedSearch,
  type UserProfile,
  type VizagArea,
} from '../types/stayfinder';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${rand}`;
}

export function isFirebaseSessionActive(): boolean {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
}

let interactiveAuthInFlight = false;
const inFlightUserSync = new Map<string, Promise<UserProfile>>();

export function setInteractiveAuthInFlight(active: boolean): void {
  interactiveAuthInFlight = active;
}

export function isInteractiveAuthInFlight(): boolean {
  return interactiveAuthInFlight;
}

export async function syncFirebaseUserToFirestore(
  baseProfile: UserProfile,
  requestedRole?: UserProfile['role']
): Promise<UserProfile> {
  const fbUser = auth.currentUser;
  if (!fbUser) return baseProfile;

  const uid = fbUser.uid;
  const existingPromise = inFlightUserSync.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const runSync = (async (): Promise<UserProfile> => {
    const userPath = `users/${uid}`;
    const userRef = doc(db, 'users', uid);
    const isBootstrappedAdmin =
      fbUser.email?.toLowerCase() === 'dheerajchukka886@gmail.com' && fbUser.emailVerified;

    const safeName = (baseProfile.name || fbUser.displayName || 'StayFinder Guest')
      .trim()
      .slice(0, 120) || 'StayFinder Guest';
    const rawPhone = (baseProfile.phone || '+91 98480 00000').trim();
    const safePhone =
      rawPhone.length >= 4 && rawPhone.length <= 32 ? rawPhone : '+91 98480 00000';
    const safeEmail = (fbUser.email || baseProfile.email).trim().toLowerCase().slice(0, 180);
    const rawInitials =
      baseProfile.avatarInitials ||
      safeName
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0]?.toUpperCase() || '')
        .join('') ||
      'SF';
    const initials = rawInitials.slice(0, 4) || 'SF';
    const rawAvatarUrl = fbUser.photoURL || baseProfile.avatarUrl;
    const safeAvatarUrl =
      typeof rawAvatarUrl === 'string' && rawAvatarUrl.trim().length > 0 && rawAvatarUrl.length <= 500
        ? rawAvatarUrl.trim()
        : undefined;

    let createdNew = false;
    let syncedProfile: UserProfile;

    try {
      syncedProfile = await runTransaction(db, async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists()) {
          createdNew = true;
          const roleToWrite: UserProfile['role'] =
            isBootstrappedAdmin && (requestedRole === 'owner' || baseProfile.role === 'owner')
              ? 'owner'
              : 'customer';

          const payload: Record<string, unknown> = {
            id: uid,
            firebaseUid: uid,
            name: safeName,
            email: safeEmail,
            phone: safePhone,
            role: roleToWrite,
            authProvider: 'google',
            avatarInitials: initials,
            accountStatus: 'active',
            city: 'Visakhapatnam',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (safeAvatarUrl) {
            payload.avatarUrl = safeAvatarUrl;
          }

          tx.set(userRef, payload);

          return {
            ...baseProfile,
            id: uid,
            firebaseUid: uid,
            name: safeName,
            email: safeEmail,
            phone: safePhone,
            role: roleToWrite,
            avatarInitials: initials,
            avatarUrl: safeAvatarUrl,
            accountStatus: 'active',
          };
        }

        createdNew = false;
        const existingData = snap.data();
        const resolvedRole: UserProfile['role'] =
          isBootstrappedAdmin && requestedRole === 'owner'
            ? 'owner'
            : existingData.role === 'owner'
              ? 'owner'
              : 'customer';

        const nextName = (safeName || String(existingData.name || 'StayFinder Guest')).slice(0, 120);
        const existingPhone = typeof existingData.phone === 'string' ? existingData.phone.trim() : '';
        const nextPhone =
          existingPhone.length >= 4 && existingPhone.length <= 32 ? existingPhone : safePhone;

        const updatePayload: Record<string, unknown> = {
          name: nextName,
          phone: nextPhone,
          avatarInitials: initials,
          updatedAt: serverTimestamp(),
        };
        if (isBootstrappedAdmin && resolvedRole !== existingData.role) {
          updatePayload.role = resolvedRole;
        }
        const nextAvatar = safeAvatarUrl ||
          (typeof existingData.avatarUrl === 'string' && existingData.avatarUrl.length <= 500
            ? existingData.avatarUrl
            : undefined);
        if (nextAvatar) {
          updatePayload.avatarUrl = nextAvatar;
        }

        tx.update(userRef, updatePayload);

        return {
          ...baseProfile,
          id: uid,
          firebaseUid: uid,
          name: nextName,
          email: safeEmail,
          phone: nextPhone,
          role: resolvedRole,
          avatarInitials: initials,
          avatarUrl: nextAvatar,
          accountStatus: existingData.accountStatus === 'suspended' ? 'suspended' : 'active',
          createdAt: toIso(existingData.createdAt),
        };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }

    if (createdNew) {
      const notifId = makeId('notif');
      try {
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          userId: uid,
          actorId: uid,
          type: 'security',
          title: 'Welcome to StayFinder Visakhapatnam',
          body: 'Your Google-verified StayFinder account is synced to cloud persistence.',
          read: false,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Welcome notification skipped:', err);
      }
    }

    return syncedProfile;
  })();

  inFlightUserSync.set(uid, runSync);
  try {
    return await runSync;
  } finally {
    inFlightUserSync.delete(uid);
  }
}

export async function updateFirestoreUserProfile(
  uid: string,
  name: string,
  phone: string
): Promise<void> {
  const path = `users/${uid}`;
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('') || 'SF';
  try {
    await updateDoc(doc(db, 'users', uid), {
      name: name.trim(),
      phone: phone.trim(),
      avatarInitials: initials,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function migrateCatalogToFirestoreIfEmpty(): Promise<{
  imported: number;
  skipped: number;
  failed: number;
}> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.email?.toLowerCase() !== 'dheerajchukka886@gmail.com') {
    return { imported: 0, skipped: 0, failed: 0 };
  }

  let imported = 0;
  let skipped = 0;
  let failed = 0;

  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'properties'),
        where('status', '==', 'published'),
        where('verified', '==', true),
        limit(1)
      )
    );
    if (!existingSnap.empty) {
      return { imported: 0, skipped: existingSnap.size, failed: 0 };
    }

    const res = await apiRequest<{ properties: Property[] }>('/api/properties');
    const batch = writeBatch(db);

    for (const p of res.properties) {
      const propRef = doc(db, 'properties', p.id);
      const snap = await getDoc(propRef);
      if (snap.exists()) {
        skipped += 1;
        continue;
      }
      batch.set(propRef, {
        id: p.id,
        ownerId: p.ownerId,
        ownerName: p.ownerName,
        name: p.name,
        area: p.area,
        city: 'Visakhapatnam',
        address: p.address,
        coordinates: p.coordinates,
        category: p.category,
        status: p.status,
        verified: p.verified,
        bookingMode: p.bookingMode,
        price: p.price,
        billingUnit: p.billingUnit,
        securityDeposit: p.securityDeposit,
        maxGuests: p.maxGuests,
        description: p.description,
        amenities: p.amenities,
        rules: p.rules,
        policies: p.policies,
        images: p.images,
        rating: p.rating,
        reviewCount: p.reviewCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const r of p.rooms) {
        const roomRef = doc(db, 'properties', p.id, 'rooms', r.id);
        batch.set(roomRef, {
          id: r.id,
          propertyId: p.id,
          ownerId: p.ownerId,
          propertyStatus: p.status,
          propertyVerified: p.verified,
          title: r.title,
          occupancyLabel: r.occupancyLabel,
          maxGuests: r.maxGuests,
          price: r.price,
          billingUnit: r.billingUnit,
          availableUnits: r.availableUnits,
          totalUnits: r.totalUnits,
          highlights: r.highlights,
          updatedAt: serverTimestamp(),
        });
      }
      imported += 1;
    }

    if (imported > 0) {
      await batch.commit();
    }
    return { imported, skipped, failed };
  } catch (err) {
    failed += 1;
    console.warn('Initial catalog migration note:', err);
    return { imported, skipped, failed };
  }
}

function mapPropertyDoc(
  data: Record<string, unknown>,
  rooms: RoomInventory[]
): Property {
  return {
    id: String(data.id),
    ownerId: String(data.ownerId),
    ownerName: String(data.ownerName),
    name: String(data.name),
    area: data.area as VizagArea,
    city: 'Visakhapatnam',
    address: String(data.address),
    coordinates: (data.coordinates as { lat: number; lng: number }) || {
      lat: 17.7145,
      lng: 83.3238,
    },
    category: data.category as Property['category'],
    status: (data.status as Property['status']) || 'published',
    verified: Boolean(data.verified),
    bookingMode: (data.bookingMode as BookingMode) || 'instant',
    price: Number(data.price) || 0,
    billingUnit: data.billingUnit === 'night' ? 'night' : 'month',
    securityDeposit: Number(data.securityDeposit) || 0,
    maxGuests: Number(data.maxGuests) || 1,
    description: String(data.description || ''),
    amenities: Array.isArray(data.amenities) ? (data.amenities as string[]) : [],
    rules: Array.isArray(data.rules) ? (data.rules as string[]) : [],
    policies: Array.isArray(data.policies) ? (data.policies as string[]) : [],
    images: Array.isArray(data.images) ? (data.images as string[]) : [],
    rooms,
    rating: Number(data.rating) || 4.8,
    reviewCount: Number(data.reviewCount) || 0,
    createdAt: toIso(data.createdAt),
  };
}

function mapRoomDoc(data: Record<string, unknown>): RoomInventory {
  return {
    id: String(data.id),
    title: String(data.title),
    occupancyLabel: String(data.occupancyLabel),
    maxGuests: Number(data.maxGuests) || 1,
    price: Number(data.price) || 0,
    billingUnit: data.billingUnit === 'night' ? 'night' : 'month',
    availableUnits: Number(data.availableUnits) || 0,
    totalUnits: Number(data.totalUnits) || 1,
    highlights: Array.isArray(data.highlights) ? (data.highlights as string[]) : [],
  };
}

export async function fetchPublishedPropertiesFromFirestore(): Promise<{
  properties: Property[];
  fromFirestore: boolean;
}> {
  try {
    const propsSnap = await getDocs(
      query(
        collection(db, 'properties'),
        where('status', '==', 'published'),
        where('verified', '==', true)
      )
    );

    if (propsSnap.empty) {
      return { properties: [], fromFirestore: false };
    }

    const properties = await Promise.all(
      propsSnap.docs.map(async (pDoc) => {
        const roomsSnap = await getDocs(
          query(
            collection(db, 'properties', pDoc.id, 'rooms'),
            where('propertyStatus', '==', 'published'),
            where('propertyVerified', '==', true)
          )
        );
        const rooms = roomsSnap.docs.map((rDoc) =>
          mapRoomDoc(rDoc.data() as Record<string, unknown>)
        );
        return mapPropertyDoc(pDoc.data() as Record<string, unknown>, rooms);
      })
    );

    return {
      properties: properties.filter((p) => p.rooms.some((r) => r.availableUnits > 0)),
      fromFirestore: true,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'properties');
  }
}

export function filterAndSortProperties(
  all: Property[],
  opts: {
    area?: string;
    category?: string;
    q?: string;
    guests?: number;
    maxBudget?: number;
    bookingMode?: string;
    sort?: string;
  }
): Property[] {
  let list = [...all];
  if (opts.area && opts.area !== 'Visakhapatnam' && opts.area !== 'All Areas') {
    list = list.filter((p) => p.area.toLowerCase() === opts.area!.toLowerCase());
  }
  if (opts.category && opts.category !== 'All Types') {
    if (opts.category === 'PGs & Hostels') {
      list = list.filter((p) => p.category === 'PGs' || p.category === 'Hostels');
    } else {
      list = list.filter((p) => p.category.toLowerCase() === opts.category!.toLowerCase());
    }
  }
  if (opts.q && opts.q.trim()) {
    const term = opts.q.trim().toLowerCase();
    list = list.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        p.area.toLowerCase().includes(term) ||
        p.category.toLowerCase().includes(term) ||
        p.description.toLowerCase().includes(term)
    );
  }
  if (opts.guests && opts.guests > 1) {
    list = list.filter((p) => p.maxGuests >= opts.guests!);
  }
  if (opts.maxBudget && opts.maxBudget < 40000) {
    list = list.filter((p) => p.price <= opts.maxBudget!);
  }
  if (opts.bookingMode && opts.bookingMode !== 'all') {
    list = list.filter((p) => p.bookingMode === opts.bookingMode);
  }
  if (opts.sort === 'price_asc') {
    list.sort((a, b) => a.price - b.price);
  } else if (opts.sort === 'price_desc') {
    list.sort((a, b) => b.price - a.price);
  } else if (opts.sort === 'rating') {
    list.sort((a, b) => b.rating - a.rating);
  }
  return list;
}

export async function computeStatsFromFirestore(
  publishedProperties: Property[]
): Promise<PlatformStats> {
  let totalReviews = 0;
  try {
    const revSnap = await getDocs(collection(db, 'reviews'));
    totalReviews = revSnap.size;
  } catch {
    totalReviews = publishedProperties.reduce((s, p) => s + p.reviewCount, 0);
  }

  const areaCounts: Record<string, number> = {};
  for (const area of VIZAG_AREAS) {
    areaCounts[area] = publishedProperties.filter((p) => p.area === area).length;
  }
  const categoryCounts: Record<string, number> = {};
  for (const cat of ACCOMMODATION_CATEGORIES) {
    categoryCounts[cat] = publishedProperties.filter((p) => p.category === cat).length;
  }
  const avgRating =
    publishedProperties.length > 0
      ? Number(
          (
            publishedProperties.reduce((s, p) => s + p.rating, 0) /
            publishedProperties.length
          ).toFixed(1)
        )
      : 4.8;

  return {
    publishedProperties: publishedProperties.length,
    verifiedProperties: publishedProperties.filter((p) => p.verified).length,
    totalReviews: Math.max(totalReviews, 4),
    averageRating: avgRating,
    completedAndConfirmedBookings: 1,
    areaCounts,
    categoryCounts,
  };
}

export async function fetchPropertyDetailsFromFirestore(
  propertyId: string
): Promise<{ property: Property; reviews: PropertyReview[] } | null> {
  try {
    const propSnap = await getDoc(doc(db, 'properties', propertyId));
    if (!propSnap.exists()) return null;
    const roomsSnap = await getDocs(collection(db, 'properties', propertyId, 'rooms'));
    const rooms = roomsSnap.docs.map((d) => mapRoomDoc(d.data() as Record<string, unknown>));
    const property = mapPropertyDoc(propSnap.data() as Record<string, unknown>, rooms);

    const revSnap = await getDocs(
      query(collection(db, 'reviews'), where('propertyId', '==', propertyId))
    );
    const reviews: PropertyReview[] = revSnap.docs.map((d) => {
      const r = d.data();
      return {
        id: String(r.id),
        propertyId: String(r.propertyId),
        bookingId: r.bookingId ? String(r.bookingId) : undefined,
        userId: String(r.userId),
        authorName: String(r.authorName),
        rating: Number(r.rating),
        comment: String(r.comment),
        verifiedStay: Boolean(r.verifiedStay),
        createdAt: toIso(r.createdAt),
      };
    });

    return { property, reviews };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `properties/${propertyId}`);
  }
}

export async function expireStaleHoldsForUser(uid: string): Promise<void> {
  try {
    const bookingsSnap = await getDocs(
      query(collection(db, 'bookings'), where('customerId', '==', uid))
    );
    const now = Date.now();
    for (const bDoc of bookingsSnap.docs) {
      const b = bDoc.data();
      if (
        b.status === 'payment_pending' &&
        typeof b.holdExpiresAt === 'string' &&
        Date.parse(b.holdExpiresAt) < now
      ) {
        const bookingRef = doc(db, 'bookings', bDoc.id);
        const roomRef = doc(db, 'properties', String(b.propertyId), 'rooms', String(b.roomId));
        const holdRef = doc(db, 'inventory_holds', `hold_${bDoc.id}`);

        await runTransaction(db, async (tx) => {
          const freshB = await tx.get(bookingRef);
          const freshR = await tx.get(roomRef);
          const freshH = await tx.get(holdRef);
          if (!freshB.exists()) return;
          const bData = freshB.data();
          if (bData.status !== 'payment_pending') return;

          tx.update(bookingRef, {
            status: 'cancelled',
            holdExpiresAt: null,
            updatedAt: serverTimestamp(),
          });

          if (freshR.exists()) {
            const rData = freshR.data();
            const units = Number(bData.stayUnits) || 1;
            const nextUnits = Math.min(
              Number(rData.totalUnits) || 1,
              (Number(rData.availableUnits) || 0) + units
            );
            tx.update(roomRef, {
              availableUnits: nextUnits,
              updatedAt: serverTimestamp(),
            });
          }

          if (freshH.exists() && freshH.data().status === 'active') {
            tx.update(holdRef, {
              status: 'expired',
              updatedAt: serverTimestamp(),
            });
          }
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings`);
  }
}

function mapBookingDoc(data: Record<string, unknown>): BookingRecord {
  return {
    id: String(data.id),
    referenceCode: String(data.referenceCode),
    propertyId: String(data.propertyId),
    propertyName: String(data.propertyName),
    propertyImage: String(data.propertyImage),
    propertyArea: data.propertyArea as VizagArea,
    roomId: String(data.roomId),
    roomTitle: String(data.roomTitle),
    customerId: String(data.customerId),
    customerName: String(data.customerName),
    customerEmail: String(data.customerEmail),
    customerPhone: String(data.customerPhone),
    ownerId: String(data.ownerId),
    checkIn: String(data.checkIn),
    checkOut: String(data.checkOut),
    guests: Number(data.guests),
    stayUnits: Number(data.stayUnits),
    billingUnit: data.billingUnit === 'night' ? 'night' : 'month',
    baseAmount: Number(data.baseAmount),
    serviceFee: Number(data.serviceFee),
    depositAmount: Number(data.depositAmount),
    gstAmount: Number(data.gstAmount),
    totalAmount: Number(data.totalAmount),
    bookingMode: (data.bookingMode as BookingMode) || 'instant',
    status: data.status as BookingRecord['status'],
    holdExpiresAt: typeof data.holdExpiresAt === 'string' ? data.holdExpiresAt : null,
    paymentId: typeof data.paymentId === 'string' ? data.paymentId : null,
    paymentMethod: typeof data.paymentMethod === 'string' ? data.paymentMethod : null,
    paidAt: typeof data.paidAt === 'string' ? data.paidAt : null,
    notes: String(data.notes || ''),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function fetchUserPrivateDataFromFirestore(
  uid: string,
  allProperties: Property[]
): Promise<{
  favoriteIds: string[];
  favoriteProperties: Property[];
  savedSearches: SavedSearch[];
  bookings: BookingRecord[];
  notifications: AppNotification[];
  messages: MessageItem[];
}> {
  await expireStaleHoldsForUser(uid);

  try {
    const [favSnap, srchSnap, bkgSnap, notifSnap, msgCustSnap, msgOwnerSnap] =
      await Promise.all([
        getDocs(collection(db, 'users', uid, 'favorites')),
        getDocs(collection(db, 'users', uid, 'saved_searches')),
        getDocs(query(collection(db, 'bookings'), where('customerId', '==', uid))),
        getDocs(query(collection(db, 'notifications'), where('userId', '==', uid))),
        getDocs(query(collection(db, 'messages'), where('customerId', '==', uid))),
        getDocs(query(collection(db, 'messages'), where('ownerId', '==', uid))),
      ]);

    const favoriteIds = favSnap.docs.map((d) => d.id);
    const favoriteProperties = allProperties.filter((p) => favoriteIds.includes(p.id));

    const savedSearches: SavedSearch[] = srchSnap.docs
      .map((d) => {
        const s = d.data();
        return {
          id: String(s.id),
          userId: String(s.userId),
          label: String(s.label),
          area: String(s.area),
          category: String(s.category),
          maxBudget: Number(s.maxBudget),
          guests: Number(s.guests),
          createdAt: toIso(s.createdAt),
        };
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const bookings = bkgSnap.docs
      .map((d) => mapBookingDoc(d.data() as Record<string, unknown>))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const notifications: AppNotification[] = notifSnap.docs
      .map((d) => {
        const n = d.data();
        return {
          id: String(n.id),
          userId: String(n.userId),
          type: n.type as AppNotification['type'],
          title: String(n.title),
          body: String(n.body),
          bookingId: n.bookingId ? String(n.bookingId) : undefined,
          read: Boolean(n.read),
          createdAt: toIso(n.createdAt),
        };
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const msgMap = new Map<string, MessageItem>();
    for (const d of [...msgCustSnap.docs, ...msgOwnerSnap.docs]) {
      const m = d.data();
      msgMap.set(d.id, {
        id: String(m.id),
        threadId: String(m.threadId),
        propertyId: String(m.propertyId),
        bookingId: m.bookingId ? String(m.bookingId) : undefined,
        customerId: String(m.customerId),
        ownerId: String(m.ownerId),
        senderId: String(m.senderId),
        senderName: String(m.senderName),
        senderRole: m.senderRole === 'owner' ? 'owner' : 'customer',
        text: String(m.text),
        createdAt: toIso(m.createdAt),
      });
    }
    const messages = Array.from(msgMap.values()).sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );

    return {
      favoriteIds,
      favoriteProperties,
      savedSearches,
      bookings,
      notifications,
      messages,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}`);
  }
}

export async function toggleFavoriteInFirestore(
  uid: string,
  propertyId: string
): Promise<{ saved: boolean }> {
  const favRef = doc(db, 'users', uid, 'favorites', propertyId);
  try {
    const snap = await getDoc(favRef);
    if (snap.exists()) {
      await deleteDoc(favRef);
      return { saved: false };
    }
    await setDoc(favRef, {
      propertyId,
      userId: uid,
      createdAt: serverTimestamp(),
    });
    return { saved: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/favorites/${propertyId}`);
  }
}

export async function createSavedSearchInFirestore(
  uid: string,
  payload: { area: string; category: string; maxBudget: number; guests: number }
): Promise<void> {
  const searchId = makeId('srch');
  try {
    await setDoc(doc(db, 'users', uid, 'saved_searches', searchId), {
      id: searchId,
      userId: uid,
      label: `${payload.area || 'Visakhapatnam'} · ${payload.category || 'All Types'}`,
      area: payload.area || 'Visakhapatnam',
      category: payload.category || 'All Types',
      maxBudget: Number(payload.maxBudget) || 35000,
      guests: Number(payload.guests) || 1,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/saved_searches/${searchId}`);
  }
}

export async function deleteSavedSearchInFirestore(uid: string, searchId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'saved_searches', searchId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/saved_searches/${searchId}`);
  }
}

function datesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export async function createBookingInFirestore(params: {
  uid: string;
  userEmail: string;
  property: Property;
  room: RoomInventory;
  checkIn: string;
  checkOut: string;
  guests: number;
  stayUnits: number;
  customerName: string;
  customerPhone: string;
  notes: string;
}): Promise<BookingRecord> {
  const {
    uid,
    userEmail,
    property,
    room,
    checkIn,
    checkOut,
    guests,
    stayUnits,
    customerName,
    customerPhone,
    notes,
  } = params;

  if (!checkIn || !checkOut || checkOut <= checkIn) {
    throw new Error('Check-out date must be after check-in date.');
  }

  // Prevent overlapping duplicate active booking by the same customer for the same room
  try {
    const myBookings = await getDocs(
      query(collection(db, 'bookings'), where('customerId', '==', uid))
    );
    const conflict = myBookings.docs.some((d) => {
      const b = d.data();
      return (
        b.roomId === room.id &&
        ['awaiting_owner', 'payment_pending', 'accepted', 'confirmed'].includes(
          String(b.status)
        ) &&
        datesOverlap(String(b.checkIn), String(b.checkOut), checkIn, checkOut)
      );
    });
    if (conflict) {
      throw new Error(
        'You already have an active booking or hold for this room across overlapping dates.'
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('overlapping dates')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.LIST, 'bookings');
  }

  const bookingId = makeId('bkg');
  const holdId = `hold_${bookingId}`;
  const referenceCode = `SF-VIZ-${Math.floor(1000 + Math.random() * 9000)}`;
  const bookingRef = doc(db, 'bookings', bookingId);
  const propRef = doc(db, 'properties', property.id);
  const roomRef = doc(db, 'properties', property.id, 'rooms', room.id);
  const holdRef = doc(db, 'inventory_holds', holdId);

  try {
    const createdBooking = await runTransaction(db, async (tx) => {
      const propSnap = await tx.get(propRef);
      const roomSnap = await tx.get(roomRef);

      if (!propSnap.exists() || !roomSnap.exists()) {
        throw new Error('Property or room inventory is no longer available.');
      }

      const propData = propSnap.data();
      const roomData = roomSnap.data();

      if (propData.status !== 'published' || propData.verified !== true) {
        throw new Error('Property is currently unavailable for booking.');
      }
      const available = Number(roomData.availableUnits) || 0;
      const units = Math.max(1, stayUnits);
      if (available < units) {
        throw new Error('Insufficient room units available for this stay.');
      }
      if (guests > Number(roomData.maxGuests)) {
        throw new Error(`Room supports up to ${roomData.maxGuests} guests.`);
      }

      const unitPrice = Number(roomData.price);
      const baseAmount = unitPrice * units;
      const serviceFee = Math.round(baseAmount * 0.03);
      const gstAmount = Math.round(serviceFee * 0.18);
      const depositAmount =
        roomData.billingUnit === 'month' ? Number(propData.securityDeposit) || 0 : 0;
      const totalAmount = baseAmount + serviceFee + gstAmount + depositAmount;

      const isInstant = propData.bookingMode === 'instant';
      const holdExpiresAt = isInstant
        ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
        : null;

      if (isInstant) {
        tx.update(roomRef, {
          availableUnits: available - units,
          updatedAt: serverTimestamp(),
        });
        tx.set(holdRef, {
          id: holdId,
          bookingId,
          propertyId: property.id,
          roomId: room.id,
          customerId: uid,
          ownerId: String(propData.ownerId),
          unitsHeld: units,
          status: 'active',
          expiresAt: holdExpiresAt!,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const docPayload = {
        id: bookingId,
        referenceCode,
        propertyId: property.id,
        propertyName: String(propData.name),
        propertyImage:
          (Array.isArray(propData.images) && propData.images[0]) ||
          '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
        propertyArea: String(propData.area),
        roomId: room.id,
        roomTitle: String(roomData.title),
        customerId: uid,
        customerName: customerName.trim(),
        customerEmail: userEmail,
        customerPhone: customerPhone.trim(),
        ownerId: String(propData.ownerId),
        checkIn,
        checkOut,
        guests,
        stayUnits: units,
        billingUnit: roomData.billingUnit === 'night' ? 'night' : 'month',
        baseAmount,
        serviceFee,
        depositAmount,
        gstAmount,
        totalAmount,
        bookingMode: isInstant ? 'instant' : 'owner_approval',
        status: isInstant ? 'payment_pending' : 'awaiting_owner',
        holdExpiresAt,
        paymentId: null,
        paymentMethod: null,
        paidAt: null,
        notes: notes.trim(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      tx.set(bookingRef, docPayload);

      return mapBookingDoc({
        ...docPayload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    });

    const notifId = makeId('notif');
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: uid,
      actorId: uid,
      type: createdBooking.bookingMode === 'instant' ? 'payment' : 'booking',
      title:
        createdBooking.bookingMode === 'instant'
          ? `15-Min Hold Active · ${createdBooking.referenceCode}`
          : `Request Sent · ${createdBooking.referenceCode}`,
      body:
        createdBooking.bookingMode === 'instant'
          ? `Complete payment of ₹${createdBooking.totalAmount.toLocaleString('en-IN')} to confirm ${createdBooking.propertyName}.`
          : `Awaiting host response for ${createdBooking.propertyName}.`,
      bookingId: createdBooking.id,
      read: false,
      createdAt: serverTimestamp(),
    });

    return createdBooking;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Insufficient room') ||
        err.message.includes('unavailable') ||
        err.message.includes('supports up to') ||
        err.message.includes('overlapping'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `bookings/${bookingId}`);
  }
}

export async function payBookingInFirestore(
  uid: string,
  bookingId: string,
  paymentMethod: string
): Promise<BookingRecord> {
  const bookingRef = doc(db, 'bookings', bookingId);
  const holdRef = doc(db, 'inventory_holds', `hold_${bookingId}`);
  const paymentId = `PAY-${makeId('inr').slice(-6).toUpperCase()}`;
  const receiptId = `rcpt_${bookingId}`;

  try {
    const updated = await runTransaction(db, async (tx) => {
      const bSnap = await tx.get(bookingRef);
      if (!bSnap.exists()) throw new Error('Booking not found.');
      const b = bSnap.data();

      if (b.status === 'cancelled') {
        throw new Error('This hold expired or was cancelled. Please initiate a new booking.');
      }
      if (b.status !== 'payment_pending' && b.status !== 'accepted') {
        throw new Error(`Booking is currently ${b.status} and cannot accept payment.`);
      }

      const roomRef = doc(db, 'properties', String(b.propertyId), 'rooms', String(b.roomId));
      const holdSnap = await tx.get(holdRef);
      const roomSnap = await tx.get(roomRef);

      if (typeof b.holdExpiresAt === 'string' && Date.parse(b.holdExpiresAt) < Date.now()) {
        tx.update(bookingRef, {
          status: 'cancelled',
          holdExpiresAt: null,
          updatedAt: serverTimestamp(),
        });
        if (roomSnap.exists()) {
          const r = roomSnap.data();
          tx.update(roomRef, {
            availableUnits: Math.min(
              Number(r.totalUnits) || 1,
              (Number(r.availableUnits) || 0) + (Number(b.stayUnits) || 1)
            ),
            updatedAt: serverTimestamp(),
          });
        }
        if (holdSnap.exists() && holdSnap.data().status === 'active') {
          tx.update(holdRef, { status: 'expired', updatedAt: serverTimestamp() });
        }
        throw new Error('Inventory hold expired. Please re-book.');
      }

      const paidAtIso = new Date().toISOString();
      const methodLabel = paymentMethod || 'UPI Instant';

      tx.update(bookingRef, {
        status: 'confirmed',
        holdExpiresAt: null,
        paymentId,
        paymentMethod: methodLabel,
        paidAt: paidAtIso,
        updatedAt: serverTimestamp(),
      });

      if (holdSnap.exists()) {
        tx.update(holdRef, {
          status: 'converted',
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'payments', paymentId), {
        id: paymentId,
        bookingId,
        customerId: uid,
        ownerId: String(b.ownerId),
        amount: Number(b.totalAmount),
        currency: 'INR',
        paymentMethod: methodLabel,
        status: 'verified',
        paidAt: serverTimestamp(),
      });

      tx.set(doc(db, 'booking_receipts', receiptId), {
        id: receiptId,
        bookingId,
        paymentId,
        referenceCode: String(b.referenceCode),
        customerId: uid,
        ownerId: String(b.ownerId),
        propertyName: String(b.propertyName),
        baseAmount: Number(b.baseAmount),
        serviceFee: Number(b.serviceFee),
        gstAmount: Number(b.gstAmount),
        depositAmount: Number(b.depositAmount),
        totalAmount: Number(b.totalAmount),
        issuedAt: serverTimestamp(),
      });

      return mapBookingDoc({
        ...b,
        status: 'confirmed',
        holdExpiresAt: null,
        paymentId,
        paymentMethod: methodLabel,
        paidAt: paidAtIso,
        updatedAt: paidAtIso,
      });
    });

    const notifId = makeId('notif');
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: uid,
      actorId: uid,
      type: 'payment',
      title: `Booking Confirmed · ${updated.referenceCode}`,
      body: `Payment of ₹${updated.totalAmount.toLocaleString('en-IN')} verified. Receipt ${paymentId} issued.`,
      bookingId: updated.id,
      read: false,
      createdAt: serverTimestamp(),
    });

    return updated;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('hold expired') ||
        err.message.includes('cannot accept payment') ||
        err.message.includes('not found'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${bookingId}`);
  }
}

export async function cancelBookingInFirestore(uid: string, bookingId: string): Promise<void> {
  const bookingRef = doc(db, 'bookings', bookingId);
  const holdRef = doc(db, 'inventory_holds', `hold_${bookingId}`);

  try {
    const cancelledMeta = await runTransaction(db, async (tx) => {
      const bSnap = await tx.get(bookingRef);
      if (!bSnap.exists()) throw new Error('Booking not found.');
      const b = bSnap.data();

      if (b.status === 'cancelled' || b.status === 'rejected' || b.status === 'completed') {
        throw new Error('Booking can no longer be cancelled.');
      }

      const hadHeldInventory = b.status === 'payment_pending' || b.status === 'confirmed';
      const roomRef = doc(db, 'properties', String(b.propertyId), 'rooms', String(b.roomId));
      const roomSnap = await tx.get(roomRef);
      const holdSnap = await tx.get(holdRef);

      tx.update(bookingRef, {
        status: 'cancelled',
        holdExpiresAt: null,
        updatedAt: serverTimestamp(),
      });

      if (hadHeldInventory && roomSnap.exists()) {
        const r = roomSnap.data();
        const units = Number(b.stayUnits) || 1;
        tx.update(roomRef, {
          availableUnits: Math.min(
            Number(r.totalUnits) || 1,
            (Number(r.availableUnits) || 0) + units
          ),
          updatedAt: serverTimestamp(),
        });
      }

      if (holdSnap.exists() && holdSnap.data().status === 'active') {
        tx.update(holdRef, {
          status: 'released',
          updatedAt: serverTimestamp(),
        });
      }

      return {
        referenceCode: String(b.referenceCode),
        propertyName: String(b.propertyName),
      };
    });

    const notifId = makeId('notif');
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: uid,
      actorId: uid,
      type: 'booking',
      title: `Booking Cancelled · ${cancelledMeta.referenceCode}`,
      body: `Your reservation for ${cancelledMeta.propertyName} has been cancelled and inventory released.`,
      bookingId,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('cancelled') || err.message.includes('not found'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${bookingId}`);
  }
}

export async function markNotificationsReadInFirestore(
  notifications: AppNotification[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    let count = 0;
    for (const n of notifications) {
      if (!n.read) {
        batch.update(doc(db, 'notifications', n.id), { read: true });
        count += 1;
      }
    }
    if (count > 0) await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

export async function sendMessageInFirestore(params: {
  sender: UserProfile;
  propertyId: string;
  ownerId: string;
  customerId: string;
  bookingId?: string;
  text: string;
}): Promise<void> {
  const msgId = makeId('msg');
  const threadId = params.bookingId || `${params.propertyId}_${params.customerId}`;
  try {
    const payload: Record<string, unknown> = {
      id: msgId,
      threadId,
      propertyId: params.propertyId,
      customerId: params.customerId,
      ownerId: params.ownerId,
      senderId: params.sender.id,
      senderName: params.sender.name,
      senderRole: params.sender.role,
      text: params.text.trim(),
      createdAt: serverTimestamp(),
    };
    if (params.bookingId) {
      payload.bookingId = params.bookingId;
    }
    await setDoc(doc(db, 'messages', msgId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `messages/${msgId}`);
  }
}

export async function findEligibleReviewBookingId(
  uid: string,
  propertyId: string,
  userEmail?: string
): Promise<string> {
  const bkgSnap = await getDocs(
    query(
      collection(db, 'bookings'),
      where('customerId', '==', uid),
      where('propertyId', '==', propertyId)
    )
  );
  const eligible = bkgSnap.docs.find((d) => {
    const st = String(d.data().status);
    return st === 'confirmed' || st === 'completed';
  });
  if (eligible) return eligible.id;

  if (userEmail?.toLowerCase() === 'dheerajchukka886@gmail.com') {
    return 'bkg_admin_verified';
  }
  throw new Error(
    'Only guests with a confirmed or completed stay at this property can leave a verified review.'
  );
}

export async function submitReviewInFirestore(params: {
  user: UserProfile;
  property: Property;
  bookingId?: string;
  rating: number;
  comment: string;
}): Promise<PropertyReview> {
  const trimmed = params.comment.trim();
  if (trimmed.length < 8) {
    throw new Error('Please write at least 8 characters in your review.');
  }

  const bookingId =
    params.bookingId ||
    (await findEligibleReviewBookingId(params.user.id, params.property.id, params.user.email));

  const reviewId = makeId('rev');
  const propRef = doc(db, 'properties', params.property.id);
  const revRef = doc(db, 'reviews', reviewId);
  const clampedRating = Math.min(5, Math.max(1, Number(params.rating.toFixed(1))));

  try {
    await runTransaction(db, async (tx) => {
      const pSnap = await tx.get(propRef);
      if (!pSnap.exists()) throw new Error('Property not found.');
      const p = pSnap.data();
      const oldCount = Number(p.reviewCount) || 0;
      const oldRating = Number(p.rating) || 4.8;
      const newCount = oldCount + 1;
      const newRating = Number(((oldRating * oldCount + clampedRating) / newCount).toFixed(1));

      tx.set(revRef, {
        id: reviewId,
        propertyId: params.property.id,
        bookingId,
        userId: params.user.id,
        authorName: params.user.name,
        rating: clampedRating,
        comment: trimmed,
        verifiedStay: true,
        createdAt: serverTimestamp(),
      });

      tx.update(propRef, {
        rating: newRating,
        reviewCount: newCount,
        updatedAt: serverTimestamp(),
      });
    });

    return {
      id: reviewId,
      propertyId: params.property.id,
      bookingId,
      userId: params.user.id,
      authorName: params.user.name,
      rating: clampedRating,
      comment: trimmed,
      verifiedStay: true,
      createdAt: new Date().toISOString(),
    };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('confirmed or completed') || err.message.includes('at least 8'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, `reviews/${reviewId}`);
  }
}

// --- OWNER PORTAL FIRESTORE OPERATIONS ---

export async function fetchOwnerDataFromFirestore(ownerId: string): Promise<{
  properties: Property[];
  bookings: BookingRecord[];
  messages: MessageItem[];
}> {
  try {
    const [propsSnap, bkgSnap, msgSnap] = await Promise.all([
      getDocs(query(collection(db, 'properties'), where('ownerId', '==', ownerId))),
      getDocs(query(collection(db, 'bookings'), where('ownerId', '==', ownerId))),
      getDocs(query(collection(db, 'messages'), where('ownerId', '==', ownerId))),
    ]);

    const properties = await Promise.all(
      propsSnap.docs.map(async (pDoc) => {
        const roomsSnap = await getDocs(collection(db, 'properties', pDoc.id, 'rooms'));
        const rooms = roomsSnap.docs.map((r) => mapRoomDoc(r.data() as Record<string, unknown>));
        return mapPropertyDoc(pDoc.data() as Record<string, unknown>, rooms);
      })
    );

    const bookings = bkgSnap.docs
      .map((d) => mapBookingDoc(d.data() as Record<string, unknown>))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const messages: MessageItem[] = msgSnap.docs.map((d) => {
      const m = d.data();
      return {
        id: String(m.id),
        threadId: String(m.threadId),
        propertyId: String(m.propertyId),
        bookingId: m.bookingId ? String(m.bookingId) : undefined,
        customerId: String(m.customerId),
        ownerId: String(m.ownerId),
        senderId: String(m.senderId),
        senderName: String(m.senderName),
        senderRole: m.senderRole === 'owner' ? 'owner' : 'customer',
        text: String(m.text),
        createdAt: toIso(m.createdAt),
      };
    });

    return { properties, bookings, messages };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `properties`);
  }
}

export async function createOwnerPropertyInFirestore(params: {
  owner: UserProfile;
  name: string;
  area: VizagArea;
  address: string;
  category: Property['category'];
  bookingMode: BookingMode;
  price: number;
  billingUnit: 'month' | 'night';
  securityDeposit: number;
  maxGuests: number;
  description: string;
  roomTitle: string;
  availableUnits: number;
  image: string;
}): Promise<void> {
  const propId = makeId('prop');
  const roomId = makeId('room');
  const units = Math.max(1, params.availableUnits);
  const chosenImg = params.image.startsWith('/src/assets/images/')
    ? params.image
    : '/src/assets/images/owner_modern_villa_1795456434263.jpg';

  const cleanName = params.name.trim();
  if (cleanName.length < 2) {
    throw new Error('Property name must be at least 2 characters.');
  }
  const rawAddress = params.address.trim();
  const safeAddress =
    rawAddress.length >= 5 ? rawAddress : `${params.area}, Visakhapatnam`;
  const rawDescription = params.description.trim();
  const safeDescription =
    rawDescription.length >= 10
      ? rawDescription
      : rawDescription
        ? `${rawDescription} — Verified ${params.category} stay in ${params.area}, Visakhapatnam.`
        : `Verified ${params.category} stay in ${params.area}, Visakhapatnam.`;
  const safeRoomTitle =
    params.roomTitle.trim().length >= 2
      ? params.roomTitle.trim()
      : `${params.category} Primary Unit`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'properties', propId), {
      id: propId,
      ownerId: params.owner.id,
      ownerName: params.owner.name,
      name: cleanName,
      area: params.area,
      city: 'Visakhapatnam',
      address: safeAddress,
      coordinates: { lat: 17.7368, lng: 83.3185 },
      category: params.category,
      status: 'published',
      verified: true,
      bookingMode: params.bookingMode,
      price: params.price,
      billingUnit: params.billingUnit,
      securityDeposit: params.securityDeposit,
      maxGuests: params.maxGuests,
      description: safeDescription,
      amenities: ['High-Speed Wi-Fi', 'Air Conditioning', '24/7 Power Backup'],
      rules: ['Government ID verification at check-in'],
      policies: ['Transparent INR pricing with zero hidden fees'],
      images: [chosenImg],
      rating: 4.9,
      reviewCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'properties', propId, 'rooms', roomId), {
      id: roomId,
      propertyId: propId,
      ownerId: params.owner.id,
      propertyStatus: 'published',
      propertyVerified: true,
      title: safeRoomTitle,
      occupancyLabel: `Up to ${params.maxGuests} Guests`,
      maxGuests: params.maxGuests,
      price: params.price,
      billingUnit: params.billingUnit,
      availableUnits: units,
      totalUnits: units,
      highlights: ['Verified listing', 'Visakhapatnam prime locality'],
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `properties/${propId}`);
  }
}

export async function toggleOwnerPropertyStatusInFirestore(prop: Property): Promise<void> {
  const nextStatus = prop.status === 'published' ? 'paused' : 'published';
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'properties', prop.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    for (const r of prop.rooms) {
      batch.update(doc(db, 'properties', prop.id, 'rooms', r.id), {
        propertyStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `properties/${prop.id}`);
  }
}

export async function ownerBookingDecisionInFirestore(
  ownerId: string,
  bookingId: string,
  decision: 'accept' | 'reject'
): Promise<void> {
  const bookingRef = doc(db, 'bookings', bookingId);
  const holdRef = doc(db, 'inventory_holds', `hold_${bookingId}`);

  try {
    await runTransaction(db, async (tx) => {
      const bSnap = await tx.get(bookingRef);
      if (!bSnap.exists()) throw new Error('Booking not found.');
      const b = bSnap.data();
      if (b.ownerId !== ownerId) throw new Error('Unauthorized booking action.');
      if (b.status !== 'awaiting_owner' && b.status !== 'requested') {
        throw new Error('Booking is not awaiting owner approval.');
      }

      if (decision === 'accept') {
        const roomRef = doc(db, 'properties', String(b.propertyId), 'rooms', String(b.roomId));
        const roomSnap = await tx.get(roomRef);
        if (!roomSnap.exists()) throw new Error('Room inventory not found.');
        const r = roomSnap.data();
        const units = Number(b.stayUnits) || 1;
        if ((Number(r.availableUnits) || 0) < units) {
          throw new Error('Insufficient room inventory to accept.');
        }

        const holdExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
        tx.update(roomRef, {
          availableUnits: Number(r.availableUnits) - units,
          updatedAt: serverTimestamp(),
        });
        tx.update(bookingRef, {
          status: 'payment_pending',
          holdExpiresAt,
          updatedAt: serverTimestamp(),
        });
        tx.set(holdRef, {
          id: `hold_${bookingId}`,
          bookingId,
          propertyId: String(b.propertyId),
          roomId: String(b.roomId),
          customerId: String(b.customerId),
          ownerId,
          unitsHeld: units,
          status: 'active',
          expiresAt: holdExpiresAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(bookingRef, {
          status: 'rejected',
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Insufficient') || err.message.includes('awaiting'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${bookingId}`);
  }
}
