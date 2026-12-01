import { apiRequest } from './api';
import type {
  AppNotification,
  BookingRecord,
  MessageItem,
  OwnerConversationSummary,
  OwnerDashboardData,
  OwnerImageRecord,
  OwnerPropertyRecord,
  OwnerRoomRecord,
  UserProfile,
} from '../types/stayfinder';

export const ALLOWED_OWNER_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
export const MAX_OWNER_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateOwnerImageFile(file: File): { mimeType: string } {
  const mime = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
  if (!ALLOWED_OWNER_IMAGE_TYPES.has(mime)) {
    throw new Error('Unsupported format. Please select a JPEG, PNG, or WebP image.');
  }
  if (file.size <= 0) {
    throw new Error('Selected image file is empty.');
  }
  if (file.size > MAX_OWNER_IMAGE_BYTES) {
    throw new Error('Image exceeds the 10 MB maximum file size limit.');
  }
  return { mimeType: mime };
}

export function fileToBase64WithProgress(
  file: File,
  onProgress?: (pct: number) => void
): Promise<{ fileBase64: string; mimeType: string }> {
  const { mimeType } = validateOwnerImageFile(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(75, Math.round((ev.loaded / ev.total) * 75)));
      }
    };
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Failed to read image file.'));
        return;
      }
      if (onProgress) onProgress(82);
      resolve({ fileBase64: reader.result, mimeType });
    };
    reader.onerror = () => reject(new Error('Unable to read image file from device.'));
    reader.readAsDataURL(file);
  });
}

// --- Dashboard ---
export function fetchOwnerDashboard(): Promise<{ dashboard: OwnerDashboardData }> {
  return apiRequest<{ dashboard: OwnerDashboardData }>('/api/owner/dashboard');
}

// --- Properties ---
export function fetchOwnerProperties(): Promise<{ properties: OwnerPropertyRecord[] }> {
  return apiRequest<{ properties: OwnerPropertyRecord[] }>('/api/owner/properties');
}

export function fetchOwnerPropertyById(id: string): Promise<{ property: OwnerPropertyRecord }> {
  return apiRequest<{ property: OwnerPropertyRecord }>(`/api/owner/properties/${id}`);
}

export function createOwnerPropertyApi(
  payload: Record<string, unknown>
): Promise<{ property: OwnerPropertyRecord }> {
  return apiRequest<{ property: OwnerPropertyRecord }>('/api/owner/properties', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateOwnerPropertyApi(
  id: string,
  payload: Record<string, unknown>
): Promise<{ property: OwnerPropertyRecord }> {
  return apiRequest<{ property: OwnerPropertyRecord }>(`/api/owner/properties/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function changeOwnerPropertyStatusApi(
  id: string,
  action: 'save_draft' | 'submit' | 'pause' | 'resume'
): Promise<{ property: OwnerPropertyRecord }> {
  return apiRequest<{ property: OwnerPropertyRecord }>(`/api/owner/properties/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
}

export function deleteOwnerPropertyApi(id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/owner/properties/${id}`, {
    method: 'DELETE',
  });
}

// --- Rooms ---
export function fetchOwnerPropertyRooms(propertyId: string): Promise<{ rooms: OwnerRoomRecord[] }> {
  return apiRequest<{ rooms: OwnerRoomRecord[] }>(`/api/owner/properties/${propertyId}/rooms`);
}

export function createOwnerRoomApi(
  propertyId: string,
  payload: Record<string, unknown>
): Promise<{ room: OwnerRoomRecord }> {
  return apiRequest<{ room: OwnerRoomRecord }>(`/api/owner/properties/${propertyId}/rooms`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateOwnerRoomApi(
  roomId: string,
  payload: Record<string, unknown>
): Promise<{ room: OwnerRoomRecord }> {
  return apiRequest<{ room: OwnerRoomRecord }>(`/api/owner/rooms/${roomId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteOwnerRoomApi(roomId: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/owner/rooms/${roomId}`, {
    method: 'DELETE',
  });
}

// --- Property Images (Supabase Storage) ---
export async function uploadOwnerPropertyImageFile(
  propertyId: string,
  file: File,
  options?: { caption?: string; isCover?: boolean; onProgress?: (pct: number) => void }
): Promise<{ image: OwnerImageRecord }> {
  const { fileBase64, mimeType } = await fileToBase64WithProgress(file, options?.onProgress);
  const res = await apiRequest<{ image: OwnerImageRecord }>(
    `/api/owner/properties/${propertyId}/images`,
    {
      method: 'POST',
      body: JSON.stringify({
        fileBase64,
        mimeType,
        caption: options?.caption,
        isCover: options?.isCover,
      }),
    }
  );
  if (options?.onProgress) options.onProgress(100);
  return res;
}

export function updateOwnerPropertyImageApi(
  propertyId: string,
  imageId: string,
  payload: { caption?: string; isCover?: boolean }
): Promise<{ images: OwnerImageRecord[] }> {
  return apiRequest<{ images: OwnerImageRecord[] }>(
    `/api/owner/properties/${propertyId}/images/${imageId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function reorderOwnerPropertyImagesApi(
  propertyId: string,
  imageIds: string[]
): Promise<{ images: OwnerImageRecord[] }> {
  return apiRequest<{ images: OwnerImageRecord[] }>(
    `/api/owner/properties/${propertyId}/images/reorder`,
    {
      method: 'PATCH',
      body: JSON.stringify({ imageIds }),
    }
  );
}

export function deleteOwnerPropertyImageApi(
  propertyId: string,
  imageId: string
): Promise<{ images: OwnerImageRecord[] }> {
  return apiRequest<{ images: OwnerImageRecord[] }>(
    `/api/owner/properties/${propertyId}/images/${imageId}`,
    {
      method: 'DELETE',
    }
  );
}

// --- Room Images (Supabase Storage) ---
export async function uploadOwnerRoomImageFile(
  roomId: string,
  file: File,
  options?: { caption?: string; isCover?: boolean; onProgress?: (pct: number) => void }
): Promise<{ image: OwnerImageRecord }> {
  const { fileBase64, mimeType } = await fileToBase64WithProgress(file, options?.onProgress);
  const res = await apiRequest<{ image: OwnerImageRecord }>(`/api/owner/rooms/${roomId}/images`, {
    method: 'POST',
    body: JSON.stringify({
      fileBase64,
      mimeType,
      caption: options?.caption,
      isCover: options?.isCover,
    }),
  });
  if (options?.onProgress) options.onProgress(100);
  return res;
}

export function updateOwnerRoomImageApi(
  roomId: string,
  imageId: string,
  payload: { caption?: string; isCover?: boolean }
): Promise<{ images: OwnerImageRecord[] }> {
  return apiRequest<{ images: OwnerImageRecord[] }>(
    `/api/owner/rooms/${roomId}/images/${imageId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function reorderOwnerRoomImagesApi(
  roomId: string,
  imageIds: string[]
): Promise<{ images: OwnerImageRecord[] }> {
  return apiRequest<{ images: OwnerImageRecord[] }>(`/api/owner/rooms/${roomId}/images/reorder`, {
    method: 'PATCH',
    body: JSON.stringify({ imageIds }),
  });
}

export function deleteOwnerRoomImageApi(
  roomId: string,
  imageId: string
): Promise<{ images: OwnerImageRecord[] }> {
  return apiRequest<{ images: OwnerImageRecord[] }>(`/api/owner/rooms/${roomId}/images/${imageId}`, {
    method: 'DELETE',
  });
}

// --- Bookings ---
export function fetchOwnerBookingsApi(status = 'all'): Promise<{ bookings: BookingRecord[] }> {
  return apiRequest<{ bookings: BookingRecord[] }>(
    `/api/owner/bookings?status=${encodeURIComponent(status)}`
  );
}

export function decideOwnerBookingApi(
  bookingId: string,
  decision: 'accept' | 'reject',
  reason?: string
): Promise<{ booking: BookingRecord }> {
  return apiRequest<{ booking: BookingRecord }>(`/api/owner/bookings/${bookingId}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision, reason }),
  });
}

export function cancelOwnerBookingApi(
  bookingId: string,
  reason?: string
): Promise<{ booking: BookingRecord }> {
  return apiRequest<{ booking: BookingRecord }>(`/api/owner/bookings/${bookingId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

// --- Messages & Notifications ---
export function fetchOwnerMessagesApi(threadId?: string): Promise<{
  conversations: OwnerConversationSummary[];
  messages: MessageItem[];
}> {
  const qs = threadId ? `?threadId=${encodeURIComponent(threadId)}` : '';
  return apiRequest<{
    conversations: OwnerConversationSummary[];
    messages: MessageItem[];
  }>(`/api/owner/messages${qs}`);
}

export function sendOwnerMessageApi(payload: {
  propertyId: string;
  bookingId?: string;
  threadId?: string;
  customerId?: string;
  text: string;
}): Promise<{ message: MessageItem }> {
  return apiRequest<{ message: MessageItem }>('/api/owner/messages', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function markOwnerThreadReadApi(threadId: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/owner/messages/read', {
    method: 'POST',
    body: JSON.stringify({ threadId }),
  });
}

export function fetchOwnerNotificationsApi(): Promise<{
  notifications: AppNotification[];
  unreadCount: number;
}> {
  return apiRequest<{ notifications: AppNotification[]; unreadCount: number }>(
    '/api/owner/notifications'
  );
}

export function markOwnerNotificationReadApi(id: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(`/api/owner/notifications/${id}/read`, {
    method: 'POST',
  });
}

export function markAllOwnerNotificationsReadApi(): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/owner/notifications/read', {
    method: 'POST',
  });
}

// --- Owner Profile & Avatar ---
export function updateOwnerProfileApi(payload: {
  name?: string;
  phone?: string;
  avatarUrl?: string | null;
}): Promise<{ user: UserProfile }> {
  return apiRequest<{ user: UserProfile }>('/api/owner/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function uploadOwnerAvatarFile(
  file: File,
  onProgress?: (pct: number) => void
): Promise<{ avatarUrl: string }> {
  const { fileBase64, mimeType } = await fileToBase64WithProgress(file, onProgress);
  const res = await apiRequest<{ avatarUrl: string }>('/api/owner/profile/avatar', {
    method: 'POST',
    body: JSON.stringify({ fileBase64, mimeType }),
  });
  if (onProgress) onProgress(100);
  return res;
}
