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
  | 'pending'
  | 'requested'
  | 'awaiting_owner'
  | 'accepted'
  | 'payment_pending'
  | 'confirmed'
  | 'rejected'
  | 'cancelled'
  | 'completed'
  | 'expired';

export type UserRole = 'customer' | 'owner' | 'admin';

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
  accountStatus?: 'active' | 'suspended' | 'deleted';
  emailVerified?: boolean;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  mfaEnrolled?: boolean;
  sessionMfaVerified?: boolean;
  suspendedReason?: string | null;
  onboardingCompletedAt?: string | null;
  privacyAcceptedAt?: string | null;
  termsAcceptedAt?: string | null;
  city: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RoomInventory {
  id: string;
  title: string;
  description?: string;
  roomType?: string;
  occupancyLabel: string;
  maxGuests: number;
  price: number;
  originalPrice?: number;
  discountPrice?: number | null;
  billingUnit: 'night' | 'month';
  availableUnits: number;
  totalUnits: number;
  highlights: string[];
  images?: string[];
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
  propertyType?: string;
  status: 'published' | 'draft' | 'paused';
  verified: boolean;
  bookingMode: BookingMode;
  price: number;
  originalPrice?: number;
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

export interface BookingReceiptSummary {
  receiptNumber: string;
  generatedAt: string;
  data: Record<string, unknown>;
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
  quantity?: number;
  stayUnits: number;
  nights?: number;
  billingUnit: 'night' | 'month';
  baseAmount: number;
  serviceFee: number;
  depositAmount: number;
  gstAmount: number;
  totalAmount: number;
  bookingMode: BookingMode;
  status: BookingStatus;
  paymentStatus?: string;
  approvalRequired?: boolean;
  cancellationReason?: string | null;
  holdExpiresAt: string | null;
  paymentId: string | null;
  paymentMethod: string | null;
  paidAt: string | null;
  notes: string;
  receipt?: BookingReceiptSummary | null;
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
  filters?: Record<string, unknown>;
  createdAt: string;
  updatedAt?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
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

export type OwnerListingStatus = 'draft' | 'published' | 'unpublished' | 'suspended';
export type OwnerVerificationStatus = 'pending' | 'verified' | 'rejected';
export type OwnerBillingUnit = 'night' | 'month' | 'day' | 'hour';

export interface OwnerImageRecord {
  id: string;
  imageUrl: string;
  caption: string | null;
  displayOrder: number;
  isCover: boolean;
  createdAt: string;
}

export interface OwnerRoomRecord {
  id: string;
  propertyId: string;
  roomName: string;
  description: string;
  roomType: string;
  capacity: number;
  totalUnits: number;
  pricePerNight: number;
  discountPrice: number | null;
  billingUnit: OwnerBillingUnit;
  amenities: string[];
  isAvailable: boolean;
  images: OwnerImageRecord[];
  activeBookingsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OwnerPropertyRecord {
  id: string;
  ownerId: string;
  categoryId: string | null;
  categoryName: string;
  title: string;
  propertyName: string;
  description: string;
  propertyType: string;
  address: string;
  neighborhood: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  latitude: number | null;
  longitude: number | null;
  coverImageUrl: string | null;
  amenities: string[];
  rules: string[];
  policies: string[];
  securityDeposit: number;
  bookingMode: BookingMode;
  listingStatus: OwnerListingStatus;
  verificationStatus: OwnerVerificationStatus;
  rejectionReason?: string | null;
  suspensionReason?: string | null;
  moderationNotes?: string | null;
  moderatedAt?: string | null;
  averageRating: number;
  reviewCount: number;
  images: OwnerImageRecord[];
  rooms: OwnerRoomRecord[];
  totalUnits: number;
  bookingsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OwnerConversationSummary {
  threadId: string;
  propertyId: string;
  propertyName: string;
  bookingId: string | null;
  bookingReference: string | null;
  customerId: string;
  customerName: string;
  customerEmail: string;
  lastMessageText: string;
  lastMessageAt: string;
  lastSenderId: string;
  unreadCount: number;
  messageCount: number;
}

export interface OwnerDashboardData {
  metrics: {
    totalProperties: number;
    publishedProperties: number;
    draftProperties: number;
    pendingApprovalProperties: number;
    pausedProperties: number;
    rejectedProperties: number;
    suspendedProperties: number;
    totalRooms: number;
    totalUnits: number;
    totalBookings: number;
    pendingBookingRequests: number;
    confirmedBookings: number;
    cancelledBookings: number;
    completedBookings: number;
    upcomingCheckIns: number;
    upcomingCheckOuts: number;
    occupancyRate30d: number | null;
    bookedUnitNights30d: number;
    capacityUnitNights30d: number;
    totalPaidRevenue: number;
    pendingPaymentAmount: number;
    monthlyRevenue: Array<{ month: string; revenue: number; bookings: number }>;
  };
  recentBookings: BookingRecord[];
  recentNotifications: AppNotification[];
  recentMessages: OwnerConversationSummary[];
}

export interface PropertyCategoryOption {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
}

export interface NeighborhoodOption {
  id: string;
  name: string;
  city: string;
  state: string;
}

