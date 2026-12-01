import { ApiError, apiRequest, getAuthToken } from './api';
import { auth } from './firebase';
import type {
  AdminAuditLogItem,
  AdminBookingDetail,
  AdminBookingListItem,
  AdminBootstrapStatus,
  AdminMfaStatus,
  AdminOverviewData,
  AdminPaymentItem,
  AdminPropertyDetail,
  AdminPropertyListItem,
  AdminReviewItem,
  AdminSavedReport,
  AdminSecurityPolicy,
  AdminTeamMember,
  AdminUserDetail,
  AdminUserListItem,
  AnalyticsFilterState,
  BookingOccupancyAnalyticsData,
  ConversionFunnelData,
  CustomReportDataset,
  CustomReportRunResult,
  CustomerIntelligenceData,
  ExecutiveAnalyticsData,
  FraudRiskAnalyticsData,
  GrowthCohortData,
  LiveActivityFeedData,
  MarketLocationData,
  OwnerIntelligenceData,
  PaginatedResult,
  PlatformSettingsMap,
  PropertyIntelligenceData,
  RevenueAnalyticsData,
  SecurityEventRecord,
  SocOverviewData,
  SupportTicketItem,
  SupportTicketMessageItem,
  SupportTicketPriority,
  SupportTicketStatus,
  SystemHealthDiagnosticsData,
} from '../types/admin';
import type { NeighborhoodOption, PropertyCategoryOption, UserProfile } from '../types/stayfinder';

export interface PublicPlatformConfig {
  serviceFeePercent: number;
  gstPercent: number;
  holdMinutes: number;
  minNights: number;
  maxNights: number;
  maintenanceMode: { enabled: boolean; message: string };
  supportContact: { email: string; phone: string; office: string };
  bookingPolicies: {
    instantHoldMinutes: number;
    ownerApprovalWindowHours: number;
    cancellationPolicy: string;
  };
}

export async function fetchPublicPlatformConfig(): Promise<PublicPlatformConfig> {
  return apiRequest<PublicPlatformConfig>('/api/platform/public-config');
}

export async function fetchAdminBootstrapStatus(): Promise<AdminBootstrapStatus> {
  return apiRequest<AdminBootstrapStatus>('/api/admin/bootstrap/status');
}

export async function claimAdminBootstrapApi(
  secret: string
): Promise<{ status: AdminBootstrapStatus; user: UserProfile }> {
  return apiRequest<{ status: AdminBootstrapStatus; user: UserProfile }>('/api/admin/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ secret }),
  });
}

export async function fetchAdminOverview(params?: {
  dateFrom?: string;
  dateTo?: string;
}): Promise<AdminOverviewData> {
  const qs = new URLSearchParams();
  if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params?.dateTo) qs.set('dateTo', params.dateTo);
  const queryStr = qs.toString();
  const res = await apiRequest<{ overview: AdminOverviewData }>(
    `/api/admin/overview${queryStr ? `?${queryStr}` : ''}`
  );
  return res.overview;
}

export async function fetchAdminProperties(params: {
  q?: string;
  verificationStatus?: string;
  listingStatus?: string;
  neighborhood?: string;
  category?: string;
  bookingMode?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminPropertyListItem>> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.verificationStatus && params.verificationStatus !== 'all') {
    qs.set('verificationStatus', params.verificationStatus);
  }
  if (params.listingStatus && params.listingStatus !== 'all') {
    qs.set('listingStatus', params.listingStatus);
  }
  if (params.neighborhood && params.neighborhood !== 'all') {
    qs.set('neighborhood', params.neighborhood);
  }
  if (params.category && params.category !== 'all') {
    qs.set('category', params.category);
  }
  if (params.bookingMode && params.bookingMode !== 'all') {
    qs.set('bookingMode', params.bookingMode);
  }
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<PaginatedResult<AdminPropertyListItem>>(
    `/api/admin/properties?${qs.toString()}`
  );
}

export async function fetchAdminPropertyDetail(propertyId: string): Promise<AdminPropertyDetail> {
  const res = await apiRequest<{ property: AdminPropertyDetail }>(
    `/api/admin/properties/${propertyId}`
  );
  return res.property;
}

export async function moderateAdminPropertyApi(
  propertyId: string,
  action: 'approve' | 'reject' | 'suspend' | 'restore',
  payload?: { reason?: string; notes?: string }
): Promise<AdminPropertyDetail> {
  const res = await apiRequest<{ property: AdminPropertyDetail }>(
    `/api/admin/properties/${propertyId}/${action}`,
    {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }
  );
  return res.property;
}

export async function fetchAdminUsers(params: {
  q?: string;
  role?: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminUserListItem>> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.role && params.role !== 'all') qs.set('role', params.role);
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<PaginatedResult<AdminUserListItem>>(`/api/admin/users?${qs.toString()}`);
}

export async function fetchAdminUserDetail(userId: string): Promise<AdminUserDetail> {
  return apiRequest<AdminUserDetail>(`/api/admin/users/${userId}`);
}

export async function updateAdminUserStatusApi(
  userId: string,
  action: 'suspend' | 'restore',
  reason?: string
): Promise<AdminUserDetail> {
  return apiRequest<AdminUserDetail>(`/api/admin/users/${userId}/${action}`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function fetchAdminBookings(params: {
  q?: string;
  bookingStatus?: string;
  paymentStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminBookingListItem>> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.bookingStatus && params.bookingStatus !== 'all') {
    qs.set('bookingStatus', params.bookingStatus);
  }
  if (params.paymentStatus && params.paymentStatus !== 'all') {
    qs.set('paymentStatus', params.paymentStatus);
  }
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<PaginatedResult<AdminBookingListItem>>(
    `/api/admin/bookings?${qs.toString()}`
  );
}

export async function fetchAdminBookingDetail(bookingId: string): Promise<AdminBookingDetail> {
  return apiRequest<AdminBookingDetail>(`/api/admin/bookings/${bookingId}`);
}

export async function interveneAdminBookingApi(
  bookingId: string,
  action: 'cancel' | 'expire' | 'complete',
  reason: string
): Promise<AdminBookingDetail> {
  return apiRequest<AdminBookingDetail>(`/api/admin/bookings/${bookingId}/intervene`, {
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  });
}

export async function fetchAdminPayments(params: {
  q?: string;
  paymentStatus?: string;
  refundStatus?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminPaymentItem>> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.paymentStatus && params.paymentStatus !== 'all') {
    qs.set('paymentStatus', params.paymentStatus);
  }
  if (params.refundStatus && params.refundStatus !== 'all') {
    qs.set('refundStatus', params.refundStatus);
  }
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<PaginatedResult<AdminPaymentItem>>(`/api/admin/payments?${qs.toString()}`);
}

export async function updateAdminPaymentRefundApi(
  paymentId: string,
  payload: {
    refundStatus: 'requested' | 'approved' | 'refunded' | 'partially_refunded' | 'rejected';
    refundAmount?: number;
    notes: string;
  }
): Promise<AdminPaymentItem> {
  const res = await apiRequest<{ payment: AdminPaymentItem }>(
    `/api/admin/payments/${paymentId}/refund`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.payment;
}

export async function fetchAdminReviews(params: {
  q?: string;
  visibility?: string;
  rating?: number;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminReviewItem>> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.visibility && params.visibility !== 'all') qs.set('visibility', params.visibility);
  if (params.rating) qs.set('rating', String(params.rating));
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<PaginatedResult<AdminReviewItem>>(`/api/admin/reviews?${qs.toString()}`);
}

export async function moderateAdminReviewApi(
  reviewId: string,
  action: 'hide' | 'restore',
  reason?: string
): Promise<{ id: string; isHidden: boolean; averageRating: number; reviewCount: number }> {
  return apiRequest<{
    id: string;
    isHidden: boolean;
    averageRating: number;
    reviewCount: number;
  }>(`/api/admin/reviews/${reviewId}/moderate`, {
    method: 'POST',
    body: JSON.stringify({ action, reason }),
  });
}

export async function fetchAdminSupportTickets(params: {
  q?: string;
  status?: string;
  priority?: string;
  category?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<SupportTicketItem>> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.priority && params.priority !== 'all') qs.set('priority', params.priority);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<PaginatedResult<SupportTicketItem>>(
    `/api/admin/support/tickets?${qs.toString()}`
  );
}

export async function fetchAdminSupportTicketDetail(ticketId: string): Promise<{
  ticket: SupportTicketItem;
  messages: SupportTicketMessageItem[];
}> {
  return apiRequest<{ ticket: SupportTicketItem; messages: SupportTicketMessageItem[] }>(
    `/api/admin/support/tickets/${ticketId}`
  );
}

export async function updateAdminSupportTicketApi(
  ticketId: string,
  payload: {
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    assignedToSelf?: boolean;
    resolutionNotes?: string;
  }
): Promise<SupportTicketItem> {
  const res = await apiRequest<{ ticket: SupportTicketItem }>(
    `/api/admin/support/tickets/${ticketId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.ticket;
}

export async function replyAdminSupportTicketApi(
  ticketId: string,
  messageText: string
): Promise<SupportTicketMessageItem> {
  const res = await apiRequest<{ message: SupportTicketMessageItem }>(
    `/api/admin/support/tickets/${ticketId}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ messageText }),
    }
  );
  return res.message;
}

export async function sendAdminBroadcastApi(payload: {
  audience: 'all' | 'customers' | 'owners' | 'neighborhood' | 'user';
  targetValue?: string;
  type: 'booking' | 'owner' | 'payment' | 'security' | 'support';
  title: string;
  message: string;
}): Promise<{ recipientCount: number; message: string }> {
  return apiRequest<{ recipientCount: number; message: string }>(
    '/api/admin/notifications/broadcast',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function fetchAdminAuditLogs(params: {
  q?: string;
  action?: string;
  entityType?: string;
  adminUserId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<AdminAuditLogItem>> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.action && params.action !== 'all') qs.set('action', params.action);
  if (params.entityType && params.entityType !== 'all') qs.set('entityType', params.entityType);
  if (params.adminUserId?.trim()) qs.set('adminUserId', params.adminUserId.trim());
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<PaginatedResult<AdminAuditLogItem>>(
    `/api/admin/audit-logs?${qs.toString()}`
  );
}

export async function fetchAdminSettings(): Promise<PlatformSettingsMap> {
  const res = await apiRequest<{ settings: PlatformSettingsMap }>('/api/admin/settings');
  return res.settings;
}

export async function updateAdminSettingsApi(
  updates: Partial<PlatformSettingsMap>
): Promise<PlatformSettingsMap> {
  const res = await apiRequest<{ settings: PlatformSettingsMap }>('/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.settings;
}

export async function fetchCategoriesCatalog(): Promise<PropertyCategoryOption[]> {
  const res = await apiRequest<{ categories: PropertyCategoryOption[] }>('/api/categories');
  return res.categories;
}

export async function fetchNeighborhoodsCatalog(): Promise<NeighborhoodOption[]> {
  const res = await apiRequest<{ neighborhoods: NeighborhoodOption[] }>('/api/neighborhoods');
  return res.neighborhoods;
}

export async function createAdminCategoryApi(payload: {
  name: string;
  description?: string;
  icon?: string;
}): Promise<PropertyCategoryOption> {
  const res = await apiRequest<{ category: PropertyCategoryOption }>('/api/admin/categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.category;
}

export async function deleteAdminCategoryApi(categoryId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/admin/categories/${categoryId}`, {
    method: 'DELETE',
  });
}

export async function createAdminNeighborhoodApi(payload: {
  name: string;
  city?: string;
  state?: string;
}): Promise<NeighborhoodOption> {
  const res = await apiRequest<{ neighborhood: NeighborhoodOption }>('/api/admin/neighborhoods', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.neighborhood;
}

export async function deleteAdminNeighborhoodApi(neighborhoodId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/admin/neighborhoods/${neighborhoodId}`, {
    method: 'DELETE',
  });
}

export async function fetchAdminTeam(): Promise<AdminTeamMember[]> {
  const res = await apiRequest<{ team: AdminTeamMember[] }>('/api/admin/team');
  return res.team;
}

export async function grantAdminAccessApi(payload: {
  email: string;
  isSuperAdmin?: boolean;
  notes?: string;
}): Promise<AdminTeamMember> {
  const res = await apiRequest<{ member: AdminTeamMember }>('/api/admin/team', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.member;
}

export async function updateAdminMembershipApi(
  userId: string,
  payload: { isActive?: boolean; isSuperAdmin?: boolean }
): Promise<AdminTeamMember> {
  const res = await apiRequest<{ member: AdminTeamMember }>(`/api/admin/team/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.member;
}

// --- Customer / Owner Support Tickets ---
export async function fetchMySupportTickets(): Promise<SupportTicketItem[]> {
  const res = await apiRequest<{ tickets: SupportTicketItem[] }>('/api/support/tickets');
  return res.tickets;
}

export async function createMySupportTicket(payload: {
  category: string;
  priority: SupportTicketPriority;
  subject: string;
  description: string;
  bookingId?: string;
  propertyId?: string;
}): Promise<SupportTicketItem> {
  const res = await apiRequest<{ ticket: SupportTicketItem }>('/api/support/tickets', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.ticket;
}

export async function fetchMySupportTicketDetail(ticketId: string): Promise<{
  ticket: SupportTicketItem;
  messages: SupportTicketMessageItem[];
}> {
  return apiRequest<{ ticket: SupportTicketItem; messages: SupportTicketMessageItem[] }>(
    `/api/support/tickets/${ticketId}`
  );
}

export async function replyMySupportTicket(
  ticketId: string,
  messageText: string
): Promise<SupportTicketMessageItem> {
  const res = await apiRequest<{ message: SupportTicketMessageItem }>(
    `/api/support/tickets/${ticketId}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ messageText }),
    }
  );
  return res.message;
}

// --- Admin MFA, Step-Up Auth, 14-Workspace Analytics, Reports, SOC & System Health ---

function buildAnalyticsQs(
  filter: Partial<AnalyticsFilterState> & { page?: number; limit?: number }
): string {
  const qs = new URLSearchParams();
  if (filter.preset) qs.set('preset', filter.preset);
  if (filter.preset === 'custom' || !filter.preset) {
    if (filter.dateFrom) qs.set('dateFrom', filter.dateFrom);
    if (filter.dateTo) qs.set('dateTo', filter.dateTo);
  }
  if (filter.granularity) qs.set('granularity', filter.granularity);
  if (filter.compare !== undefined) qs.set('compare', filter.compare ? 'true' : 'false');
  if (filter.neighborhood && filter.neighborhood !== 'all') {
    qs.set('neighborhood', filter.neighborhood);
  }
  if (filter.category && filter.category !== 'all') qs.set('category', filter.category);
  if (filter.bookingMode && filter.bookingMode !== 'all') {
    qs.set('bookingMode', filter.bookingMode);
  }
  if (filter.q?.trim()) qs.set('q', filter.q.trim());
  if (filter.page) qs.set('page', String(filter.page));
  if (filter.limit) qs.set('limit', String(filter.limit));
  return qs.toString();
}

export async function fetchAdminMfaStatus(): Promise<AdminMfaStatus> {
  return apiRequest<AdminMfaStatus>('/api/admin/mfa/status');
}

export async function confirmAdminMfaEnrolledApi(): Promise<{
  ok: boolean;
  sessionMfaVerified: boolean;
}> {
  return apiRequest<{ ok: boolean; sessionMfaVerified: boolean }>(
    '/api/admin/mfa/enrolled-confirm',
    { method: 'POST', body: JSON.stringify({}) }
  );
}

export async function fetchExecutiveAnalytics(
  filter: Partial<AnalyticsFilterState>
): Promise<ExecutiveAnalyticsData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<ExecutiveAnalyticsData>(`/api/admin/analytics/executive${qs ? `?${qs}` : ''}`);
}

export async function fetchRevenueAnalytics(
  filter: Partial<AnalyticsFilterState>
): Promise<RevenueAnalyticsData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<RevenueAnalyticsData>(`/api/admin/analytics/revenue${qs ? `?${qs}` : ''}`);
}

export async function fetchBookingsAnalytics(
  filter: Partial<AnalyticsFilterState>
): Promise<BookingOccupancyAnalyticsData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<BookingOccupancyAnalyticsData>(
    `/api/admin/analytics/bookings${qs ? `?${qs}` : ''}`
  );
}

export async function fetchCustomersAnalytics(
  filter: Partial<AnalyticsFilterState> & { page?: number; limit?: number }
): Promise<CustomerIntelligenceData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<CustomerIntelligenceData>(
    `/api/admin/analytics/customers${qs ? `?${qs}` : ''}`
  );
}

export async function fetchOwnersAnalytics(
  filter: Partial<AnalyticsFilterState> & { page?: number; limit?: number }
): Promise<OwnerIntelligenceData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<OwnerIntelligenceData>(`/api/admin/analytics/owners${qs ? `?${qs}` : ''}`);
}

export async function fetchPropertiesAnalytics(
  filter: Partial<AnalyticsFilterState> & { limit?: number }
): Promise<PropertyIntelligenceData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<PropertyIntelligenceData>(
    `/api/admin/analytics/properties${qs ? `?${qs}` : ''}`
  );
}

export async function fetchMarketAnalytics(
  filter: Partial<AnalyticsFilterState>
): Promise<MarketLocationData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<MarketLocationData>(`/api/admin/analytics/market${qs ? `?${qs}` : ''}`);
}

export async function fetchFunnelAnalytics(
  filter: Partial<AnalyticsFilterState>
): Promise<ConversionFunnelData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<ConversionFunnelData>(`/api/admin/analytics/funnel${qs ? `?${qs}` : ''}`);
}

export async function fetchGrowthAnalytics(
  filter: Partial<AnalyticsFilterState>
): Promise<GrowthCohortData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<GrowthCohortData>(`/api/admin/analytics/growth${qs ? `?${qs}` : ''}`);
}

export async function fetchLiveActivityAnalytics(limit = 40): Promise<LiveActivityFeedData> {
  return apiRequest<LiveActivityFeedData>(`/api/admin/analytics/activity?limit=${limit}`);
}

export async function fetchFraudAnalytics(
  filter: Partial<AnalyticsFilterState>
): Promise<FraudRiskAnalyticsData> {
  const qs = buildAnalyticsQs(filter);
  return apiRequest<FraudRiskAnalyticsData>(`/api/admin/analytics/fraud${qs ? `?${qs}` : ''}`);
}

export async function downloadAnalyticsCsvExport(
  dataset: CustomReportDataset,
  filter: Partial<AnalyticsFilterState>
): Promise<{ filename: string; csv: string }> {
  let token = getAuthToken();
  if (auth.currentUser) {
    try {
      token = await auth.currentUser.getIdToken();
    } catch {
      // Fallback to cached memory token
    }
  }
  const qs = new URLSearchParams(buildAnalyticsQs(filter));
  qs.set('dataset', dataset);

  const res = await fetch(`/api/admin/analytics/export?${qs.toString()}`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      'X-Requested-With': 'StayFinder',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      requestId?: string;
    };
    throw new ApiError(
      errBody.error || `CSV export failed (${res.status})`,
      res.status,
      errBody.code,
      errBody.requestId
    );
  }

  const csv = await res.text();
  const disp = res.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : `stayfinder-${dataset}-report.csv`;
  return { filename, csv };
}

export async function fetchSavedReports(): Promise<AdminSavedReport[]> {
  const res = await apiRequest<{ reports: AdminSavedReport[] }>('/api/admin/reports');
  return res.reports;
}

export async function createSavedReportApi(payload: {
  name: string;
  description?: string;
  reportType: CustomReportDataset;
  config: Record<string, unknown>;
}): Promise<AdminSavedReport> {
  const res = await apiRequest<{ report: AdminSavedReport }>('/api/admin/reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.report;
}

export async function deleteSavedReportApi(reportId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/admin/reports/${reportId}`, {
    method: 'DELETE',
  });
}

export async function runCustomReportApi(payload: {
  dataset: CustomReportDataset;
  filter: Partial<AnalyticsFilterState> & { limit?: number };
}): Promise<CustomReportRunResult> {
  return apiRequest<CustomReportRunResult>('/api/admin/reports/run', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchSocOverview(days = 30): Promise<SocOverviewData> {
  return apiRequest<SocOverviewData>(`/api/admin/soc/overview?days=${days}`);
}

export async function fetchSocEvents(params: {
  q?: string;
  severity?: string;
  category?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<SecurityEventRecord>> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.severity && params.severity !== 'all') qs.set('severity', params.severity);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<PaginatedResult<SecurityEventRecord>>(`/api/admin/soc/events?${qs.toString()}`);
}

export async function updateSocEventApi(
  eventId: string,
  payload: {
    status: 'new' | 'investigating' | 'resolved' | 'dismissed';
    investigationNotes?: string;
  }
): Promise<SecurityEventRecord> {
  const res = await apiRequest<{ event: SecurityEventRecord }>(
    `/api/admin/soc/events/${eventId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.event;
}

export async function revokeAdminUserSessionsApi(
  userId: string,
  reason: string
): Promise<{ revokedAt: string; firebaseRevoked: boolean }> {
  return apiRequest<{ revokedAt: string; firebaseRevoked: boolean }>(
    `/api/admin/users/${userId}/revoke-sessions`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
}

export async function fetchAdminSecurityPolicy(): Promise<AdminSecurityPolicy> {
  const res = await apiRequest<{ policy: AdminSecurityPolicy }>('/api/admin/security-settings');
  return res.policy;
}

export async function updateAdminSecurityPolicyApi(
  updates: Partial<AdminSecurityPolicy>
): Promise<AdminSecurityPolicy> {
  const res = await apiRequest<{ policy: AdminSecurityPolicy }>('/api/admin/security-settings', {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.policy;
}

export async function fetchSystemHealthDiagnostics(): Promise<SystemHealthDiagnosticsData> {
  return apiRequest<SystemHealthDiagnosticsData>('/api/admin/system/health');
}

export async function triggerRetentionPruneApi(): Promise<{
  prunedAnalytics: number;
  prunedErrors: number;
  prunedSecurityResolved: number;
}> {
  return apiRequest<{
    prunedAnalytics: number;
    prunedErrors: number;
    prunedSecurityResolved: number;
  }>('/api/admin/system/retention-prune', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
