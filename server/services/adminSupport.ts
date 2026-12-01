import crypto from 'crypto';
import { query, withTransaction } from '../db.ts';
import { ensurePhase5Schema } from './adminSchema.ts';
import { logAdminAuditTx } from './adminAudit.ts';
import { MarketplaceError, insertNotificationTx, isValidUuid } from './marketplace.ts';
import type {
  PaginatedResult,
  SupportTicketItem,
  SupportTicketMessageItem,
  SupportTicketPriority,
  SupportTicketStatus,
} from '../../src/types/admin.ts';

function toIso(val: string | Date): string {
  return val instanceof Date ? val.toISOString() : String(val);
}

const VALID_CATEGORIES = new Set([
  'booking',
  'payment',
  'refund',
  'verification',
  'account',
  'abuse',
  'general',
]);
const VALID_STATUSES = new Set<SupportTicketStatus>(['open', 'in_progress', 'resolved', 'closed']);
const VALID_PRIORITIES = new Set<SupportTicketPriority>(['low', 'medium', 'high', 'urgent']);

const TICKET_SELECT_SQL = `
  SELECT
    t.*,
    u.full_name AS user_name,
    u.email AS user_email,
    u.role AS user_role,
    b.booking_reference,
    COALESCE(p.property_name, p.title) AS property_name,
    au.full_name AS assigned_admin_name,
    COALESCE((SELECT COUNT(*)::int FROM public.support_ticket_messages tm WHERE tm.ticket_id = t.id), 0) AS messages_count
  FROM public.support_tickets t
  JOIN public.users u ON u.id = t.user_id
  LEFT JOIN public.bookings b ON b.id = t.booking_id
  LEFT JOIN public.properties p ON p.id = t.property_id
  LEFT JOIN public.users au ON au.id = t.assigned_admin_id
`;

interface RawTicketRow {
  id: string;
  ticket_number: string;
  user_id: string;
  user_name: string;
  user_email: string;
  user_role: string;
  booking_id: string | null;
  booking_reference: string | null;
  property_id: string | null;
  property_name: string | null;
  category: string;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  assigned_admin_id: string | null;
  assigned_admin_name: string | null;
  resolution_notes: string | null;
  messages_count: number;
  created_at: string | Date;
  updated_at: string | Date;
}

function mapTicketRow(r: RawTicketRow): SupportTicketItem {
  return {
    id: r.id,
    ticketNumber: r.ticket_number,
    userId: r.user_id,
    userName: r.user_name,
    userEmail: r.user_email,
    userRole: r.user_role,
    bookingId: r.booking_id,
    bookingReference: r.booking_reference,
    propertyId: r.property_id,
    propertyName: r.property_name,
    category: r.category,
    subject: r.subject,
    description: r.description,
    status: r.status,
    priority: r.priority,
    assignedAdminId: r.assigned_admin_id,
    assignedAdminName: r.assigned_admin_name,
    resolutionNotes: r.resolution_notes,
    messagesCount: Number(r.messages_count || 0),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

export async function createSupportTicket(input: {
  userId: string;
  userRole: 'customer' | 'owner' | 'admin';
  category?: unknown;
  priority?: unknown;
  subject?: unknown;
  description?: unknown;
  bookingId?: unknown;
  propertyId?: unknown;
}): Promise<SupportTicketItem> {
  await ensurePhase5Schema();

  const subject = typeof input.subject === 'string' ? input.subject.trim().slice(0, 160) : '';
  const description =
    typeof input.description === 'string' ? input.description.trim().slice(0, 3000) : '';
  if (subject.length < 4) {
    throw new MarketplaceError('Ticket subject must be at least 4 characters.', 400, 'INVALID_SUBJECT');
  }
  if (description.length < 10) {
    throw new MarketplaceError(
      'Please provide at least 10 characters describing the issue.',
      400,
      'INVALID_DESCRIPTION'
    );
  }

  const rawCat = typeof input.category === 'string' ? input.category.trim().toLowerCase() : 'general';
  const category = VALID_CATEGORIES.has(rawCat) ? rawCat : 'general';
  const rawPri = typeof input.priority === 'string' ? input.priority.trim().toLowerCase() : 'medium';
  const priority: SupportTicketPriority = VALID_PRIORITIES.has(rawPri as SupportTicketPriority)
    ? (rawPri as SupportTicketPriority)
    : 'medium';

  const bookingId = isValidUuid(input.bookingId) ? input.bookingId : null;
  const propertyId = isValidUuid(input.propertyId) ? input.propertyId : null;
  const ticketNumber = `SF-TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const createdId = await withTransaction(async (client) => {
    if (bookingId) {
      const bCheck = await client.query<{ id: string }>(
        `SELECT id FROM public.bookings WHERE id = $1 AND (customer_id = $2 OR owner_id = $2) LIMIT 1`,
        [bookingId, input.userId]
      );
      if (bCheck.rows.length === 0) {
        throw new MarketplaceError('Referenced booking not found on your account.', 403, 'FORBIDDEN');
      }
    }
    if (propertyId) {
      const pCheck = await client.query<{ id: string }>(
        `SELECT id FROM public.properties WHERE id = $1 LIMIT 1`,
        [propertyId]
      );
      if (pCheck.rows.length === 0) {
        throw new MarketplaceError('Referenced property not found.', 404, 'NOT_FOUND');
      }
    }

    const ins = await client.query<{ id: string }>(
      `INSERT INTO public.support_tickets (
         ticket_number, user_id, booking_id, property_id,
         category, subject, description, status, priority
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8)
       RETURNING id`,
      [ticketNumber, input.userId, bookingId, propertyId, category, subject, description, priority]
    );
    const ticketId = ins.rows[0].id;

    await client.query(
      `INSERT INTO public.support_ticket_messages (ticket_id, sender_id, sender_role, message_text)
       VALUES ($1, $2, $3, $4)`,
      [ticketId, input.userId, input.userRole, description]
    );

    return ticketId;
  });

  const detail = await query<RawTicketRow>(`${TICKET_SELECT_SQL} WHERE t.id = $1 LIMIT 1`, [createdId]);
  return mapTicketRow(detail.rows[0]);
}

export async function listUserSupportTickets(userId: string): Promise<SupportTicketItem[]> {
  await ensurePhase5Schema();
  const res = await query<RawTicketRow>(
    `${TICKET_SELECT_SQL} WHERE t.user_id = $1 ORDER BY t.updated_at DESC LIMIT 50`,
    [userId]
  );
  return res.rows.map(mapTicketRow);
}

export async function getSupportTicketDetailForUser(
  userId: string,
  ticketId: string
): Promise<{ ticket: SupportTicketItem; messages: SupportTicketMessageItem[] } | null> {
  await ensurePhase5Schema();
  if (!isValidUuid(ticketId)) return null;

  const tRes = await query<RawTicketRow>(
    `${TICKET_SELECT_SQL} WHERE t.id = $1 AND t.user_id = $2 LIMIT 1`,
    [ticketId, userId]
  );
  if (tRes.rows.length === 0) return null;

  const msgs = await query<{
    id: string;
    ticket_id: string;
    sender_id: string;
    sender_name: string;
    sender_role: 'customer' | 'owner' | 'admin';
    message_text: string;
    created_at: string | Date;
  }>(
    `SELECT tm.*, u.full_name AS sender_name
     FROM public.support_ticket_messages tm
     JOIN public.users u ON u.id = tm.sender_id
     WHERE tm.ticket_id = $1
     ORDER BY tm.created_at ASC`,
    [ticketId]
  );

  return {
    ticket: mapTicketRow(tRes.rows[0]),
    messages: msgs.rows.map((m) => ({
      id: m.id,
      ticketId: m.ticket_id,
      senderId: m.sender_id,
      senderName: m.sender_name,
      senderRole: m.sender_role,
      messageText: m.message_text,
      createdAt: toIso(m.created_at),
    })),
  };
}

export async function replySupportTicketForUser(input: {
  userId: string;
  userRole: 'customer' | 'owner';
  ticketId: string;
  messageText: string;
}): Promise<SupportTicketMessageItem> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.ticketId)) {
    throw new MarketplaceError('Invalid ticket ID.', 400, 'INVALID_ID');
  }
  const text = input.messageText.trim().slice(0, 3000);
  if (text.length < 2) {
    throw new MarketplaceError('Reply message cannot be empty.', 400, 'EMPTY_MESSAGE');
  }

  return withTransaction(async (client) => {
    const tRes = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM public.support_tickets WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [input.ticketId, input.userId]
    );
    if (tRes.rows.length === 0) {
      throw new MarketplaceError('Support ticket not found.', 404, 'NOT_FOUND');
    }

    const ins = await client.query<{
      id: string;
      ticket_id: string;
      sender_id: string;
      sender_role: 'customer' | 'owner' | 'admin';
      message_text: string;
      created_at: string | Date;
    }>(
      `INSERT INTO public.support_ticket_messages (ticket_id, sender_id, sender_role, message_text)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [input.ticketId, input.userId, input.userRole, text]
    );

    const nextStatus = tRes.rows[0].status === 'closed' ? 'open' : tRes.rows[0].status;
    await client.query(
      `UPDATE public.support_tickets SET status = $1, updated_at = NOW() WHERE id = $2`,
      [nextStatus, input.ticketId]
    );

    const userRes = await client.query<{ full_name: string }>(
      `SELECT full_name FROM public.users WHERE id = $1 LIMIT 1`,
      [input.userId]
    );

    const m = ins.rows[0];
    return {
      id: m.id,
      ticketId: m.ticket_id,
      senderId: m.sender_id,
      senderName: userRes.rows[0]?.full_name || 'User',
      senderRole: m.sender_role,
      messageText: m.message_text,
      createdAt: toIso(m.created_at),
    };
  });
}

export async function listAdminSupportTickets(filters: {
  q?: string;
  status?: string;
  priority?: string;
  category?: string;
  page?: number;
  limit?: number;
}): Promise<PaginatedResult<SupportTicketItem>> {
  await ensurePhase5Schema();

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const offset = (page - 1) * limit;

  const params: unknown[] = [];
  const conds: string[] = [];
  const addParam = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (filters.status && filters.status !== 'all') {
    conds.push(`t.status = ${addParam(filters.status)}`);
  }
  if (filters.priority && filters.priority !== 'all') {
    conds.push(`t.priority = ${addParam(filters.priority)}`);
  }
  if (filters.category && filters.category !== 'all') {
    conds.push(`t.category = ${addParam(filters.category)}`);
  }
  if (filters.q?.trim()) {
    const idx = addParam(`%${filters.q.trim()}%`);
    conds.push(
      `(t.ticket_number ILIKE ${idx} OR t.subject ILIKE ${idx} OR t.description ILIKE ${idx} OR u.full_name ILIKE ${idx} OR u.email ILIKE ${idx})`
    );
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.support_tickets t
     JOIN public.users u ON u.id = t.user_id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const limitIdx = addParam(limit);
  const offsetIdx = addParam(offset);

  const listRes = await query<RawTicketRow>(
    `${TICKET_SELECT_SQL}
     ${whereSql}
     ORDER BY
       CASE t.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'resolved' THEN 2 ELSE 3 END ASC,
       CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC,
       t.updated_at DESC
     LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
    params
  );

  return {
    items: listRes.rows.map(mapTicketRow),
    pagination: { page, limit, total, totalPages },
  };
}

export async function getAdminSupportTicketDetail(
  ticketId: string
): Promise<{ ticket: SupportTicketItem; messages: SupportTicketMessageItem[] } | null> {
  await ensurePhase5Schema();
  if (!isValidUuid(ticketId)) return null;

  const tRes = await query<RawTicketRow>(`${TICKET_SELECT_SQL} WHERE t.id = $1 LIMIT 1`, [ticketId]);
  if (tRes.rows.length === 0) return null;

  const msgs = await query<{
    id: string;
    ticket_id: string;
    sender_id: string;
    sender_name: string;
    sender_role: 'customer' | 'owner' | 'admin';
    message_text: string;
    created_at: string | Date;
  }>(
    `SELECT tm.*, u.full_name AS sender_name
     FROM public.support_ticket_messages tm
     JOIN public.users u ON u.id = tm.sender_id
     WHERE tm.ticket_id = $1
     ORDER BY tm.created_at ASC`,
    [ticketId]
  );

  return {
    ticket: mapTicketRow(tRes.rows[0]),
    messages: msgs.rows.map((m) => ({
      id: m.id,
      ticketId: m.ticket_id,
      senderId: m.sender_id,
      senderName: m.sender_name,
      senderRole: m.sender_role,
      messageText: m.message_text,
      createdAt: toIso(m.created_at),
    })),
  };
}

export async function updateAdminSupportTicket(input: {
  adminUserId: string;
  adminEmail: string;
  ticketId: string;
  status?: unknown;
  priority?: unknown;
  assignedToSelf?: boolean;
  resolutionNotes?: unknown;
  ipAddress?: string;
}): Promise<SupportTicketItem> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.ticketId)) {
    throw new MarketplaceError('Invalid ticket ID.', 400, 'INVALID_ID');
  }

  await withTransaction(async (client) => {
    const tRes = await client.query<{
      id: string;
      ticket_number: string;
      user_id: string;
      status: SupportTicketStatus;
      priority: SupportTicketPriority;
      assigned_admin_id: string | null;
      resolution_notes: string | null;
      subject: string;
    }>(`SELECT * FROM public.support_tickets WHERE id = $1 FOR UPDATE`, [input.ticketId]);
    if (tRes.rows.length === 0) {
      throw new MarketplaceError('Support ticket not found.', 404, 'NOT_FOUND');
    }
    const existing = tRes.rows[0];

    const nextStatus: SupportTicketStatus =
      typeof input.status === 'string' && VALID_STATUSES.has(input.status as SupportTicketStatus)
        ? (input.status as SupportTicketStatus)
        : existing.status;
    const nextPriority: SupportTicketPriority =
      typeof input.priority === 'string' &&
      VALID_PRIORITIES.has(input.priority as SupportTicketPriority)
        ? (input.priority as SupportTicketPriority)
        : existing.priority;
    const nextAssigned = input.assignedToSelf ? input.adminUserId : existing.assigned_admin_id;
    const nextResolutionNotes =
      typeof input.resolutionNotes === 'string'
        ? input.resolutionNotes.trim().slice(0, 1500)
        : existing.resolution_notes;

    await client.query(
      `UPDATE public.support_tickets
       SET status = $1,
           priority = $2,
           assigned_admin_id = $3,
           resolution_notes = $4,
           updated_at = NOW()
       WHERE id = $5`,
      [nextStatus, nextPriority, nextAssigned, nextResolutionNotes, existing.id]
    );

    if (nextStatus !== existing.status) {
      await insertNotificationTx(client, {
        userId: existing.user_id,
        type: 'support',
        title: `Support Ticket ${existing.ticket_number} · ${nextStatus.replace('_', ' ').toUpperCase()}`,
        message: `Your support request "${existing.subject}" is now ${nextStatus.replace('_', ' ')}.`,
      });
    }

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'support_ticket.update',
      entityType: 'support_ticket',
      entityId: existing.id,
      previousState: {
        status: existing.status,
        priority: existing.priority,
        assignedAdminId: existing.assigned_admin_id,
      },
      newState: {
        status: nextStatus,
        priority: nextPriority,
        assignedAdminId: nextAssigned,
      },
      reason: nextResolutionNotes || null,
      ipAddress: input.ipAddress,
    });
  });

  const refreshed = await query<RawTicketRow>(`${TICKET_SELECT_SQL} WHERE t.id = $1 LIMIT 1`, [
    input.ticketId,
  ]);
  return mapTicketRow(refreshed.rows[0]);
}

export async function replyAdminSupportTicket(input: {
  adminUserId: string;
  adminEmail: string;
  ticketId: string;
  messageText: string;
  ipAddress?: string;
}): Promise<SupportTicketMessageItem> {
  await ensurePhase5Schema();
  if (!isValidUuid(input.ticketId)) {
    throw new MarketplaceError('Invalid ticket ID.', 400, 'INVALID_ID');
  }
  const text = input.messageText.trim().slice(0, 3000);
  if (text.length < 2) {
    throw new MarketplaceError('Reply message cannot be empty.', 400, 'EMPTY_MESSAGE');
  }

  return withTransaction(async (client) => {
    const tRes = await client.query<{
      id: string;
      ticket_number: string;
      user_id: string;
      status: SupportTicketStatus;
      subject: string;
    }>(`SELECT id, ticket_number, user_id, status, subject FROM public.support_tickets WHERE id = $1 FOR UPDATE`, [
      input.ticketId,
    ]);
    if (tRes.rows.length === 0) {
      throw new MarketplaceError('Support ticket not found.', 404, 'NOT_FOUND');
    }
    const t = tRes.rows[0];

    const ins = await client.query<{
      id: string;
      ticket_id: string;
      sender_id: string;
      sender_role: 'customer' | 'owner' | 'admin';
      message_text: string;
      created_at: string | Date;
    }>(
      `INSERT INTO public.support_ticket_messages (ticket_id, sender_id, sender_role, message_text)
       VALUES ($1, $2, 'admin', $3)
       RETURNING *`,
      [t.id, input.adminUserId, text]
    );

    const nextStatus = t.status === 'open' ? 'in_progress' : t.status;
    await client.query(
      `UPDATE public.support_tickets
       SET status = $1,
           assigned_admin_id = COALESCE(assigned_admin_id, $2),
           updated_at = NOW()
       WHERE id = $3`,
      [nextStatus, input.adminUserId, t.id]
    );

    await insertNotificationTx(client, {
      userId: t.user_id,
      type: 'support',
      title: `Support Reply · ${t.ticket_number}`,
      message: `${t.subject}: ${text.slice(0, 120)}`,
    });

    await logAdminAuditTx(client, {
      adminUserId: input.adminUserId,
      adminEmail: input.adminEmail,
      action: 'support_ticket.reply',
      entityType: 'support_ticket',
      entityId: t.id,
      newState: { status: nextStatus },
      reason: text.slice(0, 200),
      ipAddress: input.ipAddress,
    });

    const userRes = await client.query<{ full_name: string }>(
      `SELECT full_name FROM public.users WHERE id = $1 LIMIT 1`,
      [input.adminUserId]
    );

    const m = ins.rows[0];
    return {
      id: m.id,
      ticketId: m.ticket_id,
      senderId: m.sender_id,
      senderName: userRes.rows[0]?.full_name || 'StayFinder Admin',
      senderRole: 'admin',
      messageText: m.message_text,
      createdAt: toIso(m.created_at),
    };
  });
}
