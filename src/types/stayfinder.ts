export const ACCOMMODATION_CATEGORIES = [
  'PGs',
  'Hostels',
  'Rooms',
  'Shared Rooms',
  'Flats',
  'Apartments',
  'Studio Apartments',
  'Co-living',
  'Guest Houses',
  'Short Stays',
] as const;

export type AccommodationCategory = (typeof ACCOMMODATION_CATEGORIES)[number];

export const VIZAG_AREAS = [
  'MVP Colony',
  'Madhurawada',
  'Rushikonda',
  'Gajuwaka',
  'Seethammadhara',
  'Dwaraka Nagar',
  'Akkayyapalem',
  'Beach Road',
] as const;

export type VizagArea = (typeof VIZAG_AREAS)[number];

export type BookingMode = 'instant' | 'owner_approval';

export type BookingStatus =
  | 'requested'
  | 'awaiting_owner'
  | 'accepted'
  | 'payment_pending'
  | 'confirmed'
  | 'rejected'
  | 'cancelled'
  | 'completed';

export type UserRole = 'customer' | 'owner';

export interface UserProfile {
  id: string;
  firebaseUid?: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  authProvider: 'google' | 'email';
  avatarInitials: string;
  avatarUrl?: string;
  accountStatus?: 'active' | 'suspended';
  city: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RoomInventory {
  id: string;
  title: string;
  occupancyLabel: string;
  maxGuests: number;
  price: number;
  billingUnit: 'night' | 'month';
  availableUnits: number;
  totalUnits: number;
  highlights: string[];
}

export interface PropertyReview {
  id: string;
  propertyId: string;
  bookingId?: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAt: string;
  verifiedStay: boolean;
}

export interface Property {
  id: string;
  ownerId: string;
  ownerName: string;
  name: string;
  area: VizagArea;
  city: 'Visakhapatnam';
  address: string;
  coordinates: { lat: number; lng: number };
  category: AccommodationCategory;
  status: 'published' | 'draft' | 'paused';
  verified: boolean;
  bookingMode: BookingMode;
  price: number;
  billingUnit: 'night' | 'month';
  securityDeposit: number;
  maxGuests: number;
  description: string;
  amenities: string[];
  rules: string[];
  policies: string[];
  images: string[];
  rooms: RoomInventory[];
  rating: number;
  reviewCount: number;
  createdAt: string;
}

export interface BookingRecord {
  id: string;
  referenceCode: string;
  propertyId: string;
  propertyName: string;
  propertyImage: string;
  propertyArea: VizagArea;
  roomId: string;
  roomTitle: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  ownerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  stayUnits: number;
  billingUnit: 'night' | 'month';
  baseAmount: number;
  serviceFee: number;
  depositAmount: number;
  gstAmount: number;
  totalAmount: number;
  bookingMode: BookingMode;
  status: BookingStatus;
  holdExpiresAt: string | null;
  paymentId: string | null;
  paymentMethod: string | null;
  paidAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavedSearch {
  id: string;
  userId: string;
  label: string;
  area: string;
  category: string;
  maxBudget: number;
  guests: number;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: 'booking' | 'owner' | 'payment' | 'security' | 'support';
  title: string;
  body: string;
  bookingId?: string;
  read: boolean;
  createdAt: string;
}

export interface MessageItem {
  id: string;
  threadId: string;
  propertyId: string;
  bookingId?: string;
  customerId: string;
  ownerId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  createdAt: string;
}

export interface PlatformStats {
  publishedProperties: number;
  verifiedProperties: number;
  totalReviews: number;
  averageRating: number;
  completedAndConfirmedBookings: number;
  areaCounts: Record<string, number>;
  categoryCounts: Record<string, number>;
}

export interface CoastalWeather {
  area: string;
  city: 'Visakhapatnam';
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  weatherCode: number;
  condition: string;
  coastalNote: string;
  isDay: boolean;
  observedAt: string;
  source: string;
}

