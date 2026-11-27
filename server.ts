import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { hashPassword, store, verifyPassword, type StoredUser } from './server/store.ts';
import {
  ACCOMMODATION_CATEGORIES,
  VIZAG_AREAS,
  type AppNotification,
  type BookingRecord,
  type MessageItem,
  type PlatformStats,
  type Property,
  type PropertyReview,
  type UserProfile,
  type UserRole,
} from './src/types/stayfinder.ts';

const PORT = Number(process.env.PORT) || 3000;
const COOKIE_NAME = 'stayfinder_session';

function getOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const dataDir = path.resolve(process.cwd(), 'data');
  const secretFile = path.join(dataDir, 'stayfinder-secret.key');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, 'utf-8');
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = getOrCreateSessionSecret();

function signToken(payload: { userId: string; role: UserRole; exp: number }): string {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): { userId: string; role: UserRole; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as {
      userId: string;
      role: UserRole;
      exp: number;
    };
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};
  return cookieHeader.split(';').reduce<Record<string, string>>((acc, part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      acc[k] = v;
    }
    return acc;
  }, {});
}

function sanitizeUser(u: StoredUser): UserProfile {
  const { passwordHash: _ignored, ...safe } = u;
  return safe;
}

function getAuthenticatedUser(req: express.Request): StoredUser | null {
  const cookies = parseCookies(req.headers.cookie);
  const authHeader = req.headers.authorization;
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = bearer || cookies[COOKIE_NAME];
  if (!token) return null;
  const decoded = verifyToken(token);
  if (!decoded) return null;
  const db = store.getState();
  return db.users.find((u) => u.id === decoded.userId) || null;
}

function setSessionCookie(req: express.Request, res: express.Response, user: StoredUser): string {
  const token = signToken({
    userId: user.id,
    role: user.role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return token;
}

function createNotification(
  userId: string,
  type: AppNotification['type'],
  title: string,
  body: string,
  bookingId?: string
) {
  const db = store.getState();
  db.notifications.unshift({
    id: `notif_${crypto.randomUUID().slice(0, 8)}`,
    userId,
    type,
    title,
    body,
    bookingId,
    read: false,
    createdAt: new Date().toISOString(),
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // --- HEALTH & STATS ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, city: 'Visakhapatnam', timestamp: new Date().toISOString() });
  });

  app.get('/api/stats', (_req, res) => {
    const db = store.getState();
    const eligible = db.properties.filter(
      (p) => p.status === 'published' && p.verified && p.rooms.some((r) => r.availableUnits > 0)
    );
    const areaCounts: Record<string, number> = {};
    for (const area of VIZAG_AREAS) {
      areaCounts[area] = eligible.filter((p) => p.area === area).length;
    }
    const categoryCounts: Record<string, number> = {};
    for (const cat of ACCOMMODATION_CATEGORIES) {
      categoryCounts[cat] = eligible.filter((p) => p.category === cat).length;
    }
    const totalReviews = db.reviews.length;
    const avgRating =
      eligible.length > 0
        ? Number((eligible.reduce((s, p) => s + p.rating, 0) / eligible.length).toFixed(1))
        : 0;
    const completedAndConfirmedBookings = db.bookings.filter(
      (b) => b.status === 'confirmed' || b.status === 'completed'
    ).length;

    const payload: PlatformStats = {
      publishedProperties: eligible.length,
      verifiedProperties: eligible.filter((p) => p.verified).length,
      totalReviews,
      averageRating: avgRating,
      completedAndConfirmedBookings,
      areaCounts,
      categoryCounts,
    };
    res.json(payload);
  });

  // --- AUTHENTICATION ---
  app.get('/api/auth/me', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return res.json({ user: null });
    }
    return res.json({ user: sanitizeUser(user) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const db = store.getState();
    const user = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const token = setSessionCookie(req, res, user);
    return res.json({ user: sanitizeUser(user), token });
  });

  app.post('/api/auth/register', (req, res) => {
    const { name, email, password, phone, role } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid name and email are required.' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    const assignedRole: UserRole = role === 'owner' ? 'owner' : 'customer';
    const db = store.getState();
    const exists = db.users.some((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (exists) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const initials = name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('');
    const newUser: StoredUser = {
      id: `usr_${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: typeof phone === 'string' && phone.trim() ? phone.trim() : '+91 98480 00000',
      role: assignedRole,
      authProvider: 'email',
      avatarInitials: initials || 'SF',
      city: 'Visakhapatnam',
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(password),
    };
    db.users.push(newUser);
    createNotification(
      newUser.id,
      'security',
      'Welcome to StayFinder Visakhapatnam',
      `Your ${assignedRole} account is active and secured.`
    );
    store.commit();
    const token = setSessionCookie(req, res, newUser);
    return res.status(201).json({ user: sanitizeUser(newUser), token });
  });

  app.post('/api/auth/google', (req, res) => {
    const { role } = req.body || {};
    const targetRole: UserRole = role === 'owner' ? 'owner' : 'customer';
    const db = store.getState();
    const user =
      targetRole === 'owner'
        ? db.users.find((u) => u.role === 'owner')
        : db.users.find((u) => u.role === 'customer');
    if (!user) {
      return res.status(404).json({ error: 'Account unavailable.' });
    }
    const token = setSessionCookie(req, res, user);
    return res.json({ user: sanitizeUser(user), token });
  });

  app.post('/api/auth/logout', (req, res) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.clearCookie(COOKIE_NAME, {
      path: '/',
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
    });
    res.json({ ok: true });
  });

  app.patch('/api/account', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const { name, phone } = req.body || {};
    if (typeof name === 'string' && name.trim()) {
      user.name = name.trim();
      user.avatarInitials = user.name
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0]?.toUpperCase() || '')
        .join('');
    }
    if (typeof phone === 'string' && phone.trim()) {
      user.phone = phone.trim();
    }
    store.commit();
    return res.json({ user: sanitizeUser(user) });
  });

  // --- PROPERTIES DISCOVERY (ONLY PUBLISHED, VERIFIED, ELIGIBLE INVENTORY) ---
  app.get('/api/properties', (req, res) => {
    const db = store.getState();
    const { area, category, q, guests, maxBudget, bookingMode, sort } = req.query;

    let list = db.properties.filter(
      (p) => p.status === 'published' && p.verified && p.rooms.some((r) => r.availableUnits > 0)
    );

    if (typeof area === 'string' && area && area !== 'Visakhapatnam' && area !== 'All Areas') {
      list = list.filter((p) => p.area.toLowerCase() === area.toLowerCase());
    }

    if (typeof category === 'string' && category && category !== 'All Types') {
      if (category === 'PGs & Hostels') {
        list = list.filter((p) => p.category === 'PGs' || p.category === 'Hostels');
      } else {
        list = list.filter((p) => p.category.toLowerCase() === category.toLowerCase());
      }
    }

    if (typeof q === 'string' && q.trim()) {
      const term = q.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          p.area.toLowerCase().includes(term) ||
          p.category.toLowerCase().includes(term) ||
          p.description.toLowerCase().includes(term)
      );
    }

    if (typeof guests === 'string' && Number(guests) > 0) {
      const g = Number(guests);
      list = list.filter((p) => p.maxGuests >= g);
    }

    if (typeof maxBudget === 'string' && Number(maxBudget) > 0) {
      const mb = Number(maxBudget);
      list = list.filter((p) => p.price <= mb);
    }

    if (typeof bookingMode === 'string' && (bookingMode === 'instant' || bookingMode === 'owner_approval')) {
      list = list.filter((p) => p.bookingMode === bookingMode);
    }

    if (sort === 'price_asc') {
      list.sort((a, b) => a.price - b.price);
    } else if (sort === 'price_desc') {
      list.sort((a, b) => b.price - a.price);
    } else if (sort === 'rating') {
      list.sort((a, b) => b.rating - a.rating);
    }

    res.json({ properties: list });
  });

  app.get('/api/properties/:id', (req, res) => {
    const db = store.getState();
    const prop = db.properties.find(
      (p) => p.id === req.params.id && p.status === 'published' && p.verified
    );
    if (!prop) {
      return res.status(404).json({ error: 'Property not found or unavailable.' });
    }
    const reviews = db.reviews.filter((r) => r.propertyId === prop.id);
    return res.json({ property: prop, reviews });
  });

  app.post('/api/properties/:id/reviews', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please login to submit a review.' });

    const db = store.getState();
    const prop = db.properties.find((p) => p.id === req.params.id);
    if (!prop) return res.status(404).json({ error: 'Property not found.' });

    const hasBooking = db.bookings.some(
      (b) =>
        b.propertyId === prop.id &&
        b.customerId === user.id &&
        (b.status === 'confirmed' || b.status === 'completed')
    );
    if (!hasBooking) {
      return res.status(403).json({
        error: 'Only guests with a confirmed or completed stay at this property can leave a review.',
      });
    }

    const { rating, comment } = req.body || {};
    const numRating = Number(rating);
    if (!Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
    }
    if (typeof comment !== 'string' || comment.trim().length < 8) {
      return res.status(400).json({ error: 'Review comment must be at least 8 characters.' });
    }

    const newReview: PropertyReview = {
      id: `rev_${crypto.randomUUID().slice(0, 8)}`,
      propertyId: prop.id,
      userId: user.id,
      authorName: user.name,
      rating: Number(numRating.toFixed(1)),
      comment: comment.trim(),
      createdAt: new Date().toISOString(),
      verifiedStay: true,
    };
    db.reviews.unshift(newReview);
    const propReviews = db.reviews.filter((r) => r.propertyId === prop.id);
    prop.reviewCount = propReviews.length;
    prop.rating = Number(
      (propReviews.reduce((sum, r) => sum + r.rating, 0) / propReviews.length).toFixed(1)
    );
    store.commit();
    return res.status(201).json({ review: newReview, property: prop });
  });

  // --- FAVORITES & SAVED SEARCHES ---
  app.get('/api/favorites', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.json({ favoriteIds: [], properties: [], savedSearches: [] });
    const db = store.getState();
    const favoriteIds = db.favorites[user.id] || [];
    const properties = db.properties.filter(
      (p) => favoriteIds.includes(p.id) && p.status === 'published' && p.verified
    );
    const savedSearches = db.savedSearches.filter((s) => s.userId === user.id);
    return res.json({ favoriteIds, properties, savedSearches });
  });

  app.post('/api/favorites/toggle', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to save favourite properties.' });
    const { propertyId } = req.body || {};
    if (typeof propertyId !== 'string') return res.status(400).json({ error: 'propertyId required.' });
    const db = store.getState();
    const list = db.favorites[user.id] || [];
    const exists = list.includes(propertyId);
    db.favorites[user.id] = exists ? list.filter((id) => id !== propertyId) : [...list, propertyId];
    store.commit();
    return res.json({ favoriteIds: db.favorites[user.id], saved: !exists });
  });

  app.post('/api/saved-searches', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to save search alerts.' });
    const { label, area, category, maxBudget, guests } = req.body || {};
    const db = store.getState();
    const item = {
      id: `srch_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      label: typeof label === 'string' && label.trim() ? label.trim() : `${area || 'Visakhapatnam'} · ${category || 'All Types'}`,
      area: area || 'Visakhapatnam',
      category: category || 'All Types',
      maxBudget: Number(maxBudget) || 35000,
      guests: Number(guests) || 1,
      createdAt: new Date().toISOString(),
    };
    db.savedSearches.unshift(item);
    store.commit();
    return res.status(201).json({ savedSearch: item });
  });

  app.delete('/api/saved-searches/:id', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const db = store.getState();
    db.savedSearches = db.savedSearches.filter(
      (s) => !(s.id === req.params.id && s.userId === user.id)
    );
    store.commit();
    return res.json({ ok: true });
  });

  // --- CUSTOMER BOOKINGS & HYBRID WORKFLOW ---
  app.get('/api/bookings', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to view your bookings.' });
    const db = store.getState();
    const bookings = db.bookings.filter((b) => b.customerId === user.id);
    return res.json({ bookings });
  });

  app.post('/api/bookings', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Please sign in to submit a booking.' });

    const { propertyId, roomId, checkIn, checkOut, guests, stayUnits, customerName, customerPhone, notes } =
      req.body || {};

    const db = store.getState();
    const prop = db.properties.find((p) => p.id === propertyId && p.status === 'published' && p.verified);
    if (!prop) return res.status(404).json({ error: 'Property not available for booking.' });

    const room = prop.rooms.find((r) => r.id === roomId);
    if (!room || room.availableUnits <= 0) {
      return res.status(409).json({ error: 'Selected room inventory is currently sold out.' });
    }

    const numGuests = Math.max(1, Number(guests) || 1);
    if (numGuests > room.maxGuests) {
      return res.status(400).json({ error: `Room supports up to ${room.maxGuests} guests.` });
    }

    if (typeof checkIn !== 'string' || !checkIn || typeof checkOut !== 'string' || !checkOut) {
      return res.status(400).json({ error: 'Valid check-in and check-out dates are required.' });
    }

    const units = Math.max(1, Number(stayUnits) || 1);
    const baseAmount = room.price * units;
    const serviceFee = Math.round(baseAmount * 0.03);
    const gstAmount = Math.round(serviceFee * 0.18);
    const depositAmount = room.billingUnit === 'month' ? prop.securityDeposit : 0;
    const totalAmount = baseAmount + serviceFee + gstAmount + depositAmount;

    const isInstant = prop.bookingMode === 'instant';
    const holdMinutes = isInstant ? 15 : 0;
    const holdExpiresAt = isInstant ? new Date(Date.now() + holdMinutes * 60 * 1000).toISOString() : null;

    if (isInstant) {
      room.availableUnits -= 1;
    }

    const nowIso = new Date().toISOString();
    const booking: BookingRecord = {
      id: `bkg_${crypto.randomUUID().slice(0, 8)}`,
      referenceCode: `SF-VIZ-${Math.floor(1000 + Math.random() * 9000)}`,
      propertyId: prop.id,
      propertyName: prop.name,
      propertyImage: prop.images[0] || '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
      propertyArea: prop.area,
      roomId: room.id,
      roomTitle: room.title,
      customerId: user.id,
      customerName: typeof customerName === 'string' && customerName.trim() ? customerName.trim() : user.name,
      customerEmail: user.email,
      customerPhone: typeof customerPhone === 'string' && customerPhone.trim() ? customerPhone.trim() : user.phone,
      ownerId: prop.ownerId,
      checkIn,
      checkOut,
      guests: numGuests,
      stayUnits: units,
      billingUnit: room.billingUnit,
      baseAmount,
      serviceFee,
      depositAmount,
      gstAmount,
      totalAmount,
      bookingMode: prop.bookingMode,
      status: isInstant ? 'payment_pending' : 'awaiting_owner',
      holdExpiresAt,
      paymentId: null,
      paymentMethod: null,
      paidAt: null,
      notes: typeof notes === 'string' ? notes.trim() : '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.bookings.unshift(booking);

    if (isInstant) {
      createNotification(
        user.id,
        'payment',
        `15-Min Hold Active · ${booking.referenceCode}`,
        `Complete payment of ₹${booking.totalAmount.toLocaleString('en-IN')} to confirm ${prop.name}.`,
        booking.id
      );
    } else {
      createNotification(
        user.id,
        'booking',
        `Request Sent · ${booking.referenceCode}`,
        `Awaiting owner response from ${prop.ownerName} for ${prop.name}.`,
        booking.id
      );
      createNotification(
        prop.ownerId,
        'owner',
        `New Booking Request · ${booking.referenceCode}`,
        `${booking.customerName} requested ${room.title} at ${prop.name}.`,
        booking.id
      );
    }

    store.commit();
    return res.status(201).json({ booking });
  });

  app.post('/api/bookings/:id/pay', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });

    const db = store.getState();
    const bkg = db.bookings.find((b) => b.id === req.params.id && b.customerId === user.id);
    if (!bkg) return res.status(404).json({ error: 'Booking not found.' });

    if (bkg.status === 'cancelled') {
      return res.status(409).json({ error: 'This hold expired or was cancelled. Please initiate a new booking.' });
    }
    if (bkg.status !== 'payment_pending' && bkg.status !== 'accepted') {
      return res.status(409).json({ error: `Booking is currently ${bkg.status} and cannot accept payment.` });
    }
    if (bkg.holdExpiresAt && new Date(bkg.holdExpiresAt).getTime() < Date.now()) {
      bkg.status = 'cancelled';
      bkg.holdExpiresAt = null;
      store.commit();
      return res.status(409).json({ error: 'Inventory hold expired. Please re-book.' });
    }

    const { paymentMethod } = req.body || {};
    bkg.status = 'confirmed';
    bkg.holdExpiresAt = null;
    bkg.paymentId = `PAY-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    bkg.paymentMethod = typeof paymentMethod === 'string' && paymentMethod ? paymentMethod : 'UPI Instant';
    bkg.paidAt = new Date().toISOString();
    bkg.updatedAt = bkg.paidAt;

    createNotification(
      user.id,
      'payment',
      `Booking Confirmed · ${bkg.referenceCode}`,
      `Payment of ₹${bkg.totalAmount.toLocaleString('en-IN')} verified. Receipt ${bkg.paymentId} issued.`,
      bkg.id
    );
    createNotification(
      bkg.ownerId,
      'owner',
      `Payment Verified · ${bkg.referenceCode}`,
      `${bkg.customerName} confirmed ${bkg.propertyName} (${bkg.roomTitle}).`,
      bkg.id
    );

    store.commit();
    return res.json({ booking: bkg });
  });

  app.post('/api/bookings/:id/cancel', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });

    const db = store.getState();
    const bkg = db.bookings.find((b) => b.id === req.params.id && b.customerId === user.id);
    if (!bkg) return res.status(404).json({ error: 'Booking not found.' });

    if (bkg.status === 'cancelled' || bkg.status === 'rejected' || bkg.status === 'completed') {
      return res.status(409).json({ error: 'Booking can no longer be cancelled.' });
    }

    const hadHeldInventory = bkg.status === 'payment_pending' || bkg.status === 'confirmed';
    bkg.status = 'cancelled';
    bkg.holdExpiresAt = null;
    bkg.updatedAt = new Date().toISOString();

    if (hadHeldInventory) {
      const prop = db.properties.find((p) => p.id === bkg.propertyId);
      const room = prop?.rooms.find((r) => r.id === bkg.roomId);
      if (room && room.availableUnits < room.totalUnits) {
        room.availableUnits += 1;
      }
    }

    createNotification(
      user.id,
      'booking',
      `Booking Cancelled · ${bkg.referenceCode}`,
      `Your reservation for ${bkg.propertyName} has been cancelled.`,
      bkg.id
    );

    store.commit();
    return res.json({ booking: bkg });
  });

  // --- NOTIFICATIONS & CUSTOMER-OWNER MESSAGING ---
  app.get('/api/notifications', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.json({ notifications: [] });
    const db = store.getState();
    const list = db.notifications.filter((n) => n.userId === user.id);
    return res.json({ notifications: list });
  });

  app.post('/api/notifications/read', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const db = store.getState();
    for (const n of db.notifications) {
      if (n.userId === user.id) n.read = true;
    }
    store.commit();
    return res.json({ ok: true });
  });

  app.get('/api/messages', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    const db = store.getState();
    const { threadId } = req.query;
    let threads = db.messages.filter((m) => m.customerId === user.id || m.ownerId === user.id);
    if (typeof threadId === 'string' && threadId) {
      threads = threads.filter((m) => m.threadId === threadId);
    }
    return res.json({ messages: threads });
  });

  app.post('/api/messages', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in to message property hosts.' });
    const { propertyId, bookingId, text } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Message text is required.' });
    }
    const db = store.getState();
    const prop = db.properties.find((p) => p.id === propertyId);
    if (!prop) return res.status(404).json({ error: 'Property not found.' });

    let customerId = user.id;
    let ownerId = prop.ownerId;
    if (user.role === 'owner' && bookingId) {
      const bkg = db.bookings.find((b) => b.id === bookingId && b.ownerId === user.id);
      if (!bkg) return res.status(403).json({ error: 'Unauthorized booking thread.' });
      customerId = bkg.customerId;
      ownerId = bkg.ownerId;
    }

    const threadId = typeof bookingId === 'string' && bookingId ? bookingId : `${prop.id}_${customerId}`;
    const msg: MessageItem = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      threadId,
      propertyId: prop.id,
      bookingId: typeof bookingId === 'string' ? bookingId : undefined,
      customerId,
      ownerId,
      senderId: user.id,
      senderName: user.name,
      senderRole: user.role,
      text: text.trim(),
      createdAt: new Date().toISOString(),
    };
    db.messages.push(msg);

    const recipientId = user.id === customerId ? ownerId : customerId;
    createNotification(
      recipientId,
      'support',
      `New Message · ${prop.name}`,
      `${user.name}: ${text.trim().slice(0, 80)}`,
      typeof bookingId === 'string' ? bookingId : undefined
    );

    store.commit();
    return res.status(201).json({ message: msg });
  });

  // --- OWNER PORTAL (STRICT ROLE === 'owner') ---
  app.get('/api/owner/properties', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user || user.role !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required.' });
    }
    const db = store.getState();
    const properties = db.properties.filter((p) => p.ownerId === user.id);
    return res.json({ properties });
  });

  app.post('/api/owner/properties', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user || user.role !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required.' });
    }
    const {
      name,
      area,
      address,
      category,
      bookingMode,
      price,
      billingUnit,
      securityDeposit,
      maxGuests,
      description,
      amenities,
      roomTitle,
      availableUnits,
      image,
    } = req.body || {};

    if (typeof name !== 'string' || !name.trim() || !VIZAG_AREAS.includes(area) || !ACCOMMODATION_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: 'Valid property name, Visakhapatnam area, and category are required.' });
    }
    const numPrice = Number(price);
    if (!Number.isFinite(numPrice) || numPrice <= 0) {
      return res.status(400).json({ error: 'Valid INR price is required.' });
    }

    const db = store.getState();
    const units = Math.max(1, Number(availableUnits) || 2);
    const chosenImg =
      typeof image === 'string' && image.startsWith('/src/assets/images/')
        ? image
        : '/src/assets/images/owner_modern_villa_1795456434263.jpg';

    const newProp: Property = {
      id: `prop_${crypto.randomUUID().slice(0, 8)}`,
      ownerId: user.id,
      ownerName: user.name,
      name: name.trim(),
      area,
      city: 'Visakhapatnam',
      address: typeof address === 'string' && address.trim() ? address.trim() : `${area}, Visakhapatnam`,
      coordinates: { lat: 17.7368, lng: 83.3185 },
      category,
      status: 'published',
      verified: true,
      bookingMode: bookingMode === 'owner_approval' ? 'owner_approval' : 'instant',
      price: numPrice,
      billingUnit: billingUnit === 'night' ? 'night' : 'month',
      securityDeposit: Number(securityDeposit) || 0,
      maxGuests: Math.max(1, Number(maxGuests) || 2),
      description:
        typeof description === 'string' && description.trim()
          ? description.trim()
          : `Verified ${category} stay in ${area}, Visakhapatnam.`,
      amenities: Array.isArray(amenities) && amenities.length > 0 ? amenities : ['High-Speed Wi-Fi', 'Air Conditioning', '24/7 Power Backup'],
      rules: ['Government ID verification at check-in'],
      policies: ['Transparent INR pricing with zero hidden fees'],
      images: [chosenImg],
      rooms: [
        {
          id: `room_${crypto.randomUUID().slice(0, 6)}`,
          title: typeof roomTitle === 'string' && roomTitle.trim() ? roomTitle.trim() : `${category} Primary Unit`,
          occupancyLabel: `Up to ${Math.max(1, Number(maxGuests) || 2)} Guests`,
          maxGuests: Math.max(1, Number(maxGuests) || 2),
          price: numPrice,
          billingUnit: billingUnit === 'night' ? 'night' : 'month',
          availableUnits: units,
          totalUnits: units,
          highlights: ['Verified listing', 'Visakhapatnam prime locality'],
        },
      ],
      rating: 4.9,
      reviewCount: 0,
      createdAt: new Date().toISOString(),
    };

    db.properties.unshift(newProp);
    store.commit();
    return res.status(201).json({ property: newProp });
  });

  app.patch('/api/owner/properties/:id', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user || user.role !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required.' });
    }
    const db = store.getState();
    const prop = db.properties.find((p) => p.id === req.params.id && p.ownerId === user.id);
    if (!prop) return res.status(404).json({ error: 'Property not found.' });

    const { status } = req.body || {};
    if (status === 'published' || status === 'paused') {
      prop.status = status;
    }
    store.commit();
    return res.json({ property: prop });
  });

  app.get('/api/owner/bookings', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user || user.role !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required.' });
    }
    const db = store.getState();
    const bookings = db.bookings.filter((b) => b.ownerId === user.id);
    return res.json({ bookings });
  });

  app.post('/api/owner/bookings/:id/decision', (req, res) => {
    const user = getAuthenticatedUser(req);
    if (!user || user.role !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required.' });
    }
    const db = store.getState();
    const bkg = db.bookings.find((b) => b.id === req.params.id && b.ownerId === user.id);
    if (!bkg) return res.status(404).json({ error: 'Booking not found.' });
    if (bkg.status !== 'awaiting_owner' && bkg.status !== 'requested') {
      return res.status(409).json({ error: 'Booking is not awaiting owner approval.' });
    }

    const { decision } = req.body || {};
    if (decision === 'accept') {
      const prop = db.properties.find((p) => p.id === bkg.propertyId);
      const room = prop?.rooms.find((r) => r.id === bkg.roomId);
      if (!room || room.availableUnits <= 0) {
        return res.status(409).json({ error: 'Insufficient room inventory to accept.' });
      }
      room.availableUnits -= 1;
      bkg.status = 'payment_pending';
      bkg.holdExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      bkg.updatedAt = new Date().toISOString();
      createNotification(
        bkg.customerId,
        'booking',
        `Request Accepted · ${bkg.referenceCode}`,
        `${prop?.ownerName || 'Owner'} accepted your request for ${bkg.propertyName}. Complete payment within 30 minutes to confirm.`,
        bkg.id
      );
    } else if (decision === 'reject') {
      bkg.status = 'rejected';
      bkg.updatedAt = new Date().toISOString();
      createNotification(
        bkg.customerId,
        'booking',
        `Request Declined · ${bkg.referenceCode}`,
        `Your request for ${bkg.propertyName} was declined by the host.`,
        bkg.id
      );
    } else {
      return res.status(400).json({ error: 'Decision must be accept or reject.' });
    }

    store.commit();
    return res.json({ booking: bkg });
  });

  // --- VITE / STATIC SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StayFinder server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
