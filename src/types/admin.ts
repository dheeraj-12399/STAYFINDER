import type { BookingStatus, OwnerListingStatus, OwnerVerificationStatus, PaginationMeta } from './stayfinder';

export type AdminSectionTab =
  | 'overview'
  | 'analytics_executive'
  | 'analytics_revenue'
  | 'analytics_bookings'
  | 'analytics_customers'
  | 'analytics_owners'
  | 'analytics_properties'
  | 'analytics_market'
  | 'analytics_funnel'
  | 'analytics_growth'
  | 'analytics_activity'
  | 'analytics_fraud'
  | 'custom_reports'
  | 'soc'
  | 'system_health'
  | 'verification'
  | 'properties'
  | 'users'
  | 'bookings'
  | 'payments'
  | 'reviews'
  | 'support'
  | 'notifications'
  | 'audit'
  | 'settings';

export interface AdminBootstrapStatus {
  initialized: boolean;
  canBootstrap: boolean;
  hasConfiguredSecret: boolean;
  isCurrentUserAdmin: boolean;
  isCurrentUserSuperAdmin: boolean;
}

export interface AdminOverviewMetrics {
  totalUsers: number;
  totalCustomers: number;
  totalOwners: number;
  suspendedUsers: number;
  totalProperties: number;
  publishedProperties: number;
  pendingVerificationProperties: number;
  suspendedProperties: number;
  rejectedProperties: number;
  totalBookings: number;
  confirmedBookings: number;
  pendingBookings: number;
  cancelledBookings: number;
  completedBookings: number;
  totalRevenue: number;
  grossBookingValue: number;
  refundedAmount: number;
  totalReviews: number;
  hiddenReviews: number;
  openSupportTickets: number;
}

export interface AdminTimeSeriesPoint {
  period: string;
  revenue: number;
  bookings: number;
}

export interface AdminDistributionItem {
  label: string;
  count: number;
  revenue?: number;
}

export interface AdminOverviewData {
  metrics: AdminOverviewMetrics;
  revenueSeries: AdminTimeSeriesPoint[];
  bookingsByStatus: AdminDistributionItem[];
  propertiesByNeighborhood: AdminDistributionItem[];
  propertiesByCategory: AdminDistributionItem[];
  recentModeration: Array<{
    id: string;
    propertyId: string;
    propertyName: string;
    action: string;
    reason: string | null;
    adminName: string;
    createdAt: string;
  }>;
  recentBookings: AdminBookingListItem[];
}

export interface AdminPropertyListItem {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string | null;
  title: string;
  propertyName: string;
  propertyType: string;
  categoryName: string;
  neighborhood: string;
  city: string;
  address: string;
  coverImageUrl: string;
  listingStatus: OwnerListingStatus;
  verificationStatus: OwnerVerificationStatus;
  rejectionReason: string | null;
  suspensionReason: string | null;
  moderationNotes: string | null;
  moderatedAt: string | null;
  bookingMode: 'instant' | 'owner_approval';
  securityDeposit: number;
  averageRating: number;
  reviewCount: number;
  roomsCount: number;
  totalUnits: number;
  minPrice: number;
  bookingsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminPropertyDetail extends AdminPropertyListItem {
  description: string;
  amenities: string[];
  rules: string[];
  policies: string[];
  images: Array<{
    id: string;
    imageUrl: string;
    caption: string | null;
    displayOrder: number;
    isCover: boolean;
  }>;
  rooms: Array<{
    id: string;
    roomName: string;
    roomType: string | null;
    capacity: number;
    totalUnits: number;
    pricePerNight: number;
    discountPrice: number | null;
    billingUnit: string;
    isAvailable: boolean;
    amenities: string[];
    images: string[];
  }>;
  moderationHistory: Array<{
    id: string;
    action: string;
    previousVerificationStatus: string | null;
    newVerificationStatus: string | null;
    previousListingStatus: string | null;
    newListingStatus: string | null;
    reason: string | null;
    notes: string | null;
    adminName: string;
    createdAt: string;
  }>;
}

export interface AdminUserListItem {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  role: 'customer' | 'owner' | 'admin';
  accountStatus: 'active' | 'suspended' | 'deleted';
  emailVerified: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  suspendedReason: string | null;
  suspendedAt: string | null;
  propertiesCount: number;
  bookingsCount: number;
  reviewsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserDetail {
  user: AdminUserListItem;
  properties: Array<{
    id: string;
    name: string;
    neighborhood: string;
    listingStatus: OwnerListingStatus;
    verificationStatus: OwnerVerificationStatus;
    createdAt: string;
  }>;
  bookings: Array<{
    id: string;
    referenceCode: string;
    propertyName: string;
    checkIn: string;
    checkOut: string;
    totalAmount: number;
    bookingStatus: BookingStatus;
    paymentStatus: string;
    createdAt: string;
  }>;
  reviews: Array<{
    id: string;
    propertyName: string;
    rating: number;
    comment: string;
    isHidden: boolean;
    createdAt: string;
  }>;
}

export interface AdminBookingListItem {
  id: string;
  referenceCode: string;
  propertyId: string;
  propertyName: string;
  neighborhood: string;
  roomId: string;
  roomTitle: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  quantity: number;
  nights: number;
  billingUnit: 'night' | 'month';
  subtotal: number;
  serviceFee: number;
  gstAmount: number;
  depositAmount: number;
  totalAmount: number;
  bookingStatus: BookingStatus;
  paymentStatus: string;
  bookingMode: 'instant' | 'owner_approval';
  cancellationReason: string | null;
  holdExpiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface AdminBookingDetail {
  booking: AdminBookingListItem & {
    notes: string;
    paymentMethod: string | null;
    receiptNumber: string | null;
  };
  payments: AdminPaymentItem[];
  messages: Array<{
    id: string;
    senderName: string;
    senderRole: string;
    text: string;
    createdAt: string;
  }>;
}

export interface AdminPaymentItem {
  id: string;
  bookingId: string;
  bookingReference: string;
  propertyName: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  amount: number;
  refundAmount: number;
  refundStatus: string;
  refundNotes: string | null;
  refundedAt: string | null;
  currency: string;
  paymentMethod: string | null;
  paymentProvider: string | null;
  transactionReference: string | null;
  paymentStatus: string;
  paidAt: string | null;
  createdAt: string;
}

export interface AdminReviewItem {
  id: string;
  propertyId: string;
  propertyName: string;
  neighborhood: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  bookingId: string | null;
  rating: number;
  comment: string;
  isVerifiedGuest: boolean;
  isHidden: boolean;
  moderationReason: string | null;
  moderatedAt: string | null;
  createdAt: string;
}

export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type SupportTicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface SupportTicketItem {
  id: string;
  ticketNumber: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  bookingId: string | null;
  bookingReference: string | null;
  propertyId: string | null;
  propertyName: string | null;
  category: string;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  assignedAdminId: string | null;
  assignedAdminName: string | null;
  resolutionNotes: string | null;
  messagesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketMessageItem {
  id: string;
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: 'customer' | 'owner' | 'admin';
  messageText: string;
  createdAt: string;
}

export interface AdminAuditLogItem {
  id: string;
  adminUserId: string | null;
  adminName: string | null;
  adminEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  previousState: Record<string, unknown> | null;
  newState: Record<string, unknown> | null;
  reason: string | null;
  correlationId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface PlatformSettingsMap {
  service_fee_percent: number;
  gst_percent: number;
  hold_minutes: number;
  min_nights: number;
  max_nights: number;
  maintenance_mode: { enabled: boolean; message: string };
  featured_neighborhoods: string[];
  support_contact: { email: string; phone: string; office: string };
  booking_policies: {
    instantHoldMinutes: number;
    ownerApprovalWindowHours: number;
    cancellationPolicy: string;
  };
}

export interface AdminTeamMember {
  userId: string;
  email: string;
  fullName: string;
  isActive: boolean;
  isSuperAdmin: boolean;
  notes: string | null;
  createdAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

export type AnalyticsDatePreset =
  | 'today'
  | '7d'
  | '30d'
  | '90d'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'custom';

export type AnalyticsGranularity = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface AnalyticsFilterState {
  preset: AnalyticsDatePreset;
  dateFrom: string;
  dateTo: string;
  granularity: AnalyticsGranularity;
  compare: boolean;
  neighborhood: string;
  category: string;
  bookingMode: string;
  q: string;
}

export interface ResolvedAnalyticsWindow {
  preset: AnalyticsDatePreset;
  granularity: AnalyticsGranularity;
  startIso: string;
  endIso: string;
  dateFromLabel: string;
  dateToLabel: string;
  prevStartIso: string;
  prevEndIso: string;
  compare: boolean;
  daysSpan: number;
  neighborhood: string | null;
  category: string | null;
  bookingMode: 'instant' | 'owner_approval' | null;
}

export interface AnalyticsDeltaMetric {
  value: number;
  previous: number;
  deltaPct: number | null;
}

export interface ExecutiveAnalyticsData {
  window: ResolvedAnalyticsWindow;
  kpis: {
    grossBookingValue: AnalyticsDeltaMetric;
    netCollectedPayments: AnalyticsDeltaMetric;
    platformServiceRevenue: { value: number; gstCollected: number };
    refundsTotal: { value: number; previous: number };
    totalBookings: AnalyticsDeltaMetric;
    confirmedBookings: AnalyticsDeltaMetric;
    cancellationRatePct: number;
    avgBookingValue: number;
    avgStayNights: number;
    newUsers: AnalyticsDeltaMetric;
    totalActiveUsers: number;
    newOwners: number;
    publishedProperties: number;
    newPropertiesAdded: number;
    totalActiveUnits: number;
    conversionRatePct: number;
    sessionsCount: number;
    propertyViews: number;
    bookingStarts: number;
    avgPlatformRating: number;
    pendingVerifications: number;
    openSupportTickets: number;
    openHighSecurityAlerts: number;
    failedPaymentsCount: number;
  };
  trendSeries: Array<{
    period: string;
    gbv: number;
    platformRevenue: number;
    bookings: number;
    confirmed: number;
    cancellations: number;
  }>;
  neighborhoodPerformance: Array<{
    label: string;
    bookings: number;
    revenue: number;
    properties: number;
  }>;
  recentBookings: Array<{
    id: string;
    referenceCode: string;
    propertyName: string;
    neighborhood: string;
    customerName: string;
    totalAmount: number;
    bookingStatus: string;
    createdAt: string;
  }>;
  dataAvailability: {
    payoutLedgerConfigured: boolean;
    marketingSpendConfigured: boolean;
    note: string;
  };
}

export interface RevenueAnalyticsData {
  window: ResolvedAnalyticsWindow;
  summary: {
    grossBookingValue: number;
    collectedGross: number;
    serviceFeeRevenue: number;
    gstCollected: number;
    depositsHeld: number;
    totalRefunded: number;
    pendingRefundValue: number;
    netHostShareEstimate: number;
    avgOrderValue: number;
    paidCount: number;
    refundedCount: number;
  };
  byMethod: Array<{ label: string; count: number; amount: number }>;
  byCategory: Array<{ label: string; bookings: number; gbv: number; fee: number }>;
  byNeighborhood: Array<{ label: string; bookings: number; gbv: number; fee: number }>;
  trend: Array<{ period: string; gbv: number; serviceFee: number; gst: number; refunds: number }>;
  ledger: Array<{
    id: string;
    bookingReference: string;
    propertyName: string;
    neighborhood: string;
    amount: number;
    refundAmount: number;
    paymentMethod: string;
    paymentStatus: string;
    refundStatus: string;
    transactionReference: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
}

export interface BookingOccupancyAnalyticsData {
  window: ResolvedAnalyticsWindow;
  summary: {
    totalUnits: number;
    bookedUnitNights: number;
    occupancyRatePct: number;
    avgBookingLeadDays: number;
  };
  byStatus: Array<{ label: string; count: number; value: number }>;
  byMode: Array<{ mode: string; count: number; confirmed: number; revenue: number }>;
  byBillingUnit: Array<{ unit: string; count: number; revenue: number }>;
  stayLengthDistribution: Array<{ bucket: string; count: number }>;
  heatmap: Array<{ dow: number; hour: number; count: number }>;
  trend: Array<{ period: string; total: number; confirmed: number; expired: number; cancelled: number }>;
}

export interface CustomerIntelligenceData {
  window: ResolvedAnalyticsWindow;
  summary: {
    totalCustomers: number;
    newCustomersWindow: number;
    verifiedCustomers: number;
    repeatCustomers: number;
    repeatCustomerRatePct: number;
    activeBookersWindow: number;
    totalFavorites: number;
    totalSavedSearches: number;
  };
  authProviders: Array<{ provider: string; count: number }>;
  topCustomers: Array<{
    id: string;
    fullName: string;
    email: string;
    accountStatus: string;
    bookingsCount: number;
    confirmedCount: number;
    totalSpend: number;
    lastBookingAt: string | null;
    createdAt: string;
  }>;
}

export interface OwnerIntelligenceData {
  window: ResolvedAnalyticsWindow;
  summary: {
    totalOwners: number;
    newOwnersWindow: number;
    ownersWithPublished: number;
    totalOwnerGbvWindow: number;
  };
  owners: Array<{
    id: string;
    fullName: string;
    email: string;
    accountStatus: string;
    propertiesCount: number;
    publishedCount: number;
    bookingsCount: number;
    confirmedCount: number;
    cancelledOrRejectedCount: number;
    confirmationRatePct: number;
    gbvWindow: number;
    avgRating: number;
  }>;
}

export interface PropertyIntelligenceData {
  window: ResolvedAnalyticsWindow;
  verificationBreakdown: Array<{ status: string; count: number }>;
  properties: Array<{
    id: string;
    name: string;
    neighborhood: string;
    category: string;
    listingStatus: string;
    verificationStatus: string;
    bookingMode: string;
    averageRating: number;
    reviewCount: number;
    totalUnits: number;
    viewsWindow: number;
    bookingsWindow: number;
    confirmedWindow: number;
    viewToBookPct: number;
    revenueWindow: number;
  }>;
}

export interface MarketLocationData {
  window: ResolvedAnalyticsWindow;
  neighborhoods: Array<{
    neighborhood: string;
    totalProperties: number;
    publishedProperties: number;
    totalUnits: number;
    avgNightlyPrice: number;
    bookingsWindow: number;
    confirmedWindow: number;
    revenueWindow: number;
    avgRating: number;
  }>;
  categories: Array<{
    category: string;
    properties: number;
    bookings: number;
    revenue: number;
    avgPrice: number;
  }>;
  searchDemand: Array<{ area: string; category: string; searches: number }>;
}

export interface ConversionFunnelData {
  window: ResolvedAnalyticsWindow;
  stages: Array<{
    stage: string;
    count: number;
    pctOfTop: number;
    stepConversionPct: number;
  }>;
  authSignups: number;
  expiredAbandonedHolds: number;
  deviceBreakdown: Array<{ device: string; count: number }>;
  referrerBreakdown: Array<{ domain: string; count: number }>;
}

export interface GrowthCohortData {
  window: ResolvedAnalyticsWindow;
  monthlyGrowth: Array<{
    month: string;
    newCustomers: number;
    newOwners: number;
    newProperties: number;
    confirmedBookings: number;
    gbv: number;
  }>;
  cohorts: Array<{
    cohortMonth: string;
    cohortSize: number;
    m0Booked: number;
    m1Retained: number;
    m2Retained: number;
    m3Retained: number;
    m0Pct: number;
    m1Pct: number;
    m2Pct: number;
    m3Pct: number;
  }>;
}

export interface LiveActivityFeedData {
  generatedAt: string;
  items: Array<{
    id: string;
    stream: 'booking' | 'payment' | 'admin' | 'security' | 'telemetry';
    title: string;
    detail: string;
    severity?: string;
    timestamp: string;
  }>;
}

export interface FraudRiskAnalyticsData {
  window: ResolvedAnalyticsWindow;
  signals: {
    serialCancellersCount: number;
    activeHoldSpikesCount: number;
    highRefundOwnersCount: number;
    recentFraudEventsCount: number;
  };
  serialCancellers: Array<{
    user_id: string;
    full_name: string;
    email: string;
    account_status: string;
    total_bookings: number;
    cancelled_bookings: number;
    expired_bookings: number;
  }>;
  unpaidHoldSpikes: Array<{
    customer_id: string;
    full_name: string;
    email: string;
    active_pending_holds: number;
  }>;
  highRefundOwners: Array<{
    owner_id: string;
    full_name: string;
    email: string;
    refunded_count: number;
    refundedAmount: number;
    cancelled_count: number;
  }>;
  recentBlockedSignals: Array<{
    id: string;
    eventType: string;
    severity: string;
    title: string;
    ipAddress: string | null;
    createdAt: string;
  }>;
  reviewIntegrityFlags: Array<{
    property_id: string;
    property_name: string;
    neighborhood: string;
    total_reviews: number;
    unverified_reviews: number;
    hidden_reviews: number;
  }>;
}

export type CustomReportDataset = 'bookings' | 'revenue' | 'properties' | 'customers' | 'security';

export interface AdminSavedReport {
  id: string;
  name: string;
  description: string | null;
  reportType: CustomReportDataset | string;
  config: Record<string, unknown>;
  createdBy: string | null;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomReportRunResult {
  dataset: CustomReportDataset;
  window: ResolvedAnalyticsWindow;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}

export interface AdminMfaStatus {
  mfaEnrolledInDb: boolean;
  sessionMfaVerified: boolean;
  secondFactorMethod: string | null;
  strictPolicyEnabled: boolean;
  stepUpWindowMinutes: number;
  stepUpValidSecondsRemaining: number;
}

export type SecuritySeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type SecurityIncidentStatus = 'new' | 'investigating' | 'resolved' | 'dismissed';

export interface SecurityEventRecord {
  id: string;
  severity: SecuritySeverity;
  category: string;
  eventType: string;
  title: string;
  description: string;
  status: SecurityIncidentStatus;
  source: string;
  userId: string | null;
  userEmail: string | null;
  targetEntityType: string | null;
  targetEntityId: string | null;
  ipAddress: string | null;
  requestId: string | null;
  metadata: Record<string, unknown>;
  investigationNotes: string | null;
  resolvedBy: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSecurityPolicy {
  enforceMfaStrict: boolean;
  stepUpWindowMinutes: number;
  retentionDaysAnalytics: number;
  retentionDaysErrors: number;
  retentionDaysSecurityResolved: number;
}

export interface DatabasePostureSummary {
  databaseSizePretty: string;
  publicTableCount: number;
  tablesWithRlsEnabled: number;
  tablesWithRlsDisabled: string[];
  policiesCount: number;
  storageBucket: {
    name: string;
    exists: boolean;
    isPublic: boolean;
  };
  storagePoliciesCount: number;
}

export interface SocOverviewData {
  windowDays: number;
  summary: {
    openCritical: number;
    openHigh: number;
    openMedium: number;
    openLow: number;
    totalEventsWindow: number;
    events24h: number;
    failedAuth24h: number;
    rateLimits24h: number;
    idorOrForbidden24h: number;
    paymentAnomaliesWindow: number;
    resolvedWindow: number;
  };
  accountPosture: {
    suspendedAccounts: number;
    deletedAccounts: number;
    unverifiedAccounts: number;
    revokedSessionsUsers: number;
    adminsCount: number;
    adminsMfaEnrolled: number;
  };
  eventsByCategory: Array<{ category: string; count: number; openCount: number }>;
  timeline: Array<{ day: string; criticalHigh: number; mediumLow: number; total: number }>;
  restrictedAccounts: Array<{
    id: string;
    email: string;
    fullName: string;
    role: string;
    accountStatus: string;
    suspendedReason: string | null;
    tokensRevokedBefore: string | null;
    updatedAt: string;
  }>;
  databasePosture: DatabasePostureSummary | null;
  securityPolicy: AdminSecurityPolicy;
}

export interface SystemHealthDiagnosticsData {
  checkedAt: string;
  queryLatencyMs: number;
  uptimeSeconds: number;
  nodeVersion: string;
  memoryMb: { rss: number; heapUsed: number; heapTotal: number };
  poolStats: { totalCount: number; idleCount: number; waitingCount: number } | null;
  databaseHealth: { configured: boolean; connected: boolean; message: string };
  supabaseHealth: {
    supabaseUrlConfigured: boolean;
    serverSecretConfigured: boolean;
    clientInitialized: boolean;
    usersQuerySuccessful: boolean;
    status: string;
  };
  databasePosture: DatabasePostureSummary | null;
  telemetryCounts: {
    errors24h: number;
    serverErrors24h: number;
    clientErrors24h: number;
    server5xx24h: number;
    analyticsRowsTotal: number;
    securityEventsTotal: number;
    auditLogsTotal: number;
  };
  topErrorRoutes: Array<{
    route: string;
    source: string;
    statusCode: number | null;
    count: number;
    lastSeen: string;
  }>;
  errorTrend14d: Array<{ day: string; serverCount: number; clientCount: number }>;
  retentionPolicy: {
    analyticsDays: number;
    errorDays: number;
    resolvedSecurityDays: number;
  };
}
