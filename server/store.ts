import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  AppNotification,
  BookingRecord,
  MessageItem,
  Property,
  PropertyReview,
  SavedSearch,
  UserProfile,
} from '../src/types/stayfinder.ts';

export interface StoredUser extends UserProfile {
  passwordHash: string;
}

export interface DatabaseState {
  users: StoredUser[];
  properties: Property[];
  reviews: PropertyReview[];
  bookings: BookingRecord[];
  favorites: Record<string, string[]>;
  savedSearches: SavedSearch[];
  notifications: AppNotification[];
  messages: MessageItem[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'stayfinder-db.json');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const keyBuffer = Buffer.from(key, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derived);
}

const INITIAL_USERS: StoredUser[] = [
  {
    id: 'usr_cust_1',
    name: 'Ananya Rao',
    email: 'ananya.rao@stayfinder.in',
    phone: '+91 98480 22104',
    role: 'customer',
    authProvider: 'google',
    avatarInitials: 'AR',
    city: 'Visakhapatnam',
    createdAt: '2026-08-12T09:00:00.000Z',
    passwordHash: hashPassword('vizag123'),
  },
  {
    id: 'usr_owner_1',
    name: 'Srinivas Naidu',
    email: 'owner@coastalstays.in',
    phone: '+91 98491 77412',
    role: 'owner',
    authProvider: 'google',
    avatarInitials: 'SN',
    city: 'Visakhapatnam',
    createdAt: '2026-07-04T11:30:00.000Z',
    passwordHash: hashPassword('owner123'),
  },
];

const INITIAL_PROPERTIES: Property[] = [
  {
    id: 'prop_bayview_horizon',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'Bayview Horizon Residences',
    area: 'Beach Road',
    city: 'Visakhapatnam',
    address: 'Plot 14, Pandurangapuram, RK Beach Road, Visakhapatnam 530003',
    coordinates: { lat: 17.7145, lng: 83.3238 },
    category: 'Apartments',
    status: 'published',
    verified: true,
    bookingMode: 'instant',
    price: 28500,
    billingUnit: 'month',
    securityDeposit: 25000,
    maxGuests: 4,
    description:
      'Panoramic Bay of Bengal sea-facing 2BHK serviced apartments steps from RK Beach promenade. Engineered with acoustic glazing, dedicated high-speed fiber, and twilight ocean balconies.',
    amenities: ['Sea View Balcony', '200 Mbps Fiber Wi-Fi', '24/7 Power Backup', 'Covered Parking', 'Air Conditioning', 'Modular Kitchen'],
    rules: ['Valid government ID required at check-in', 'Quiet hours after 11:00 PM', 'No smoking inside bedrooms'],
    policies: ['Instant hold valid for 15 minutes during payment', 'Free cancellation up to 72 hours before move-in'],
    images: [
      '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
      '/src/assets/images/owner_modern_villa_1795456434263.jpg',
      '/src/assets/images/vizag_aerial_beach_1795456434057.jpg',
    ],
    rooms: [
      {
        id: 'room_bh_2bhk',
        title: '2BHK Oceanfront Suite',
        occupancyLabel: 'Up to 4 Guests',
        maxGuests: 4,
        price: 28500,
        billingUnit: 'month',
        availableUnits: 3,
        totalUnits: 6,
        highlights: ['Private sea-view deck', 'Dual AC bedrooms', 'Washing machine'],
      },
      {
        id: 'room_bh_1bhk',
        title: '1BHK Executive Balcony Flat',
        occupancyLabel: 'Up to 2 Guests',
        maxGuests: 2,
        price: 21000,
        billingUnit: 'month',
        availableUnits: 2,
        totalUnits: 4,
        highlights: ['Ergonomic work desk', 'Equipped pantry', 'Smart lock entry'],
      },
    ],
    rating: 4.9,
    reviewCount: 2,
    createdAt: '2026-09-01T10:00:00.000Z',
  },
  {
    id: 'prop_rushikonda_wave',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'Rushikonda Wave Studio Lofts',
    area: 'Rushikonda',
    city: 'Visakhapatnam',
    address: 'Hill View Enclave, Near Rushikonda Beach, Visakhapatnam 530045',
    coordinates: { lat: 17.7824, lng: 83.3852 },
    category: 'Studio Apartments',
    status: 'published',
    verified: true,
    bookingMode: 'instant',
    price: 3600,
    billingUnit: 'night',
    securityDeposit: 0,
    maxGuests: 2,
    description:
      'Architect-designed coastal studios 400 meters from Rushikonda Blue Flag beach and GITAM University. Ideal for remote professionals and weekend coastal escapes.',
    amenities: ['Ocean Horizon Window', 'Kitchenette', 'Smart TV', 'AC', 'High-Speed Wi-Fi', 'Housekeeping'],
    rules: ['Check-in from 1:00 PM, check-out by 11:00 AM', 'Pets not permitted'],
    policies: ['Instant confirmation upon payment verification', '100% refund if cancelled 48 hours prior'],
    images: [
      '/src/assets/images/stay_studio_loft_1795456433821.jpg',
      '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
    ],
    rooms: [
      {
        id: 'room_rw_king',
        title: 'Coastal King Studio',
        occupancyLabel: '2 Guests',
        maxGuests: 2,
        price: 3600,
        billingUnit: 'night',
        availableUnits: 4,
        totalUnits: 6,
        highlights: ['Queen plush bed', 'Espresso bar', 'Rain shower'],
      },
    ],
    rating: 4.8,
    reviewCount: 2,
    createdAt: '2026-09-05T10:00:00.000Z',
  },
  {
    id: 'prop_mvp_scholar',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'MVP Scholar Residences & PG',
    area: 'MVP Colony',
    city: 'Visakhapatnam',
    address: 'Sector 4, MVP Double Road, Visakhapatnam 530017',
    coordinates: { lat: 17.7418, lng: 83.3346 },
    category: 'PGs',
    status: 'published',
    verified: true,
    bookingMode: 'owner_approval',
    price: 9800,
    billingUnit: 'month',
    securityDeposit: 8000,
    maxGuests: 2,
    description:
      'Premium managed PG in the heart of MVP Colony with homely Andhra meals, biometric entry, study workstations, and direct connectivity to Beach Road.',
    amenities: ['Home-Style Meals Included', 'Biometric Access', 'Study Desk', 'Laundry Service', 'RO Drinking Water', 'Wi-Fi'],
    rules: ['Gate biometric active 24/7', 'Visitors allowed in lounge until 8:00 PM'],
    policies: ['Owner reviews booking request within 4 hours', '30-day notice period for monthly stays'],
    images: [
      '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
      '/src/assets/images/stay_hostel_lounge_1795456434884.jpg',
    ],
    rooms: [
      {
        id: 'room_mvp_single',
        title: 'Private AC Study Room',
        occupancyLabel: '1 Guest',
        maxGuests: 1,
        price: 13500,
        billingUnit: 'month',
        availableUnits: 3,
        totalUnits: 8,
        highlights: ['Attached bath', 'Dedicated study desk', '3 meals daily'],
      },
      {
        id: 'room_mvp_twin',
        title: 'Twin Sharing Comfort Room',
        occupancyLabel: '2 Guests (Per Bed)',
        maxGuests: 2,
        price: 9800,
        billingUnit: 'month',
        availableUnits: 5,
        totalUnits: 12,
        highlights: ['Individual wardrobe', 'Balcony ventilation', '3 meals daily'],
      },
    ],
    rating: 4.7,
    reviewCount: 1,
    createdAt: '2026-09-10T10:00:00.000Z',
  },
  {
    id: 'prop_kailasa_crest_hostel',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'Kailasa Crest Boutique Hostel',
    area: 'Seethammadhara',
    city: 'Visakhapatnam',
    address: 'Hillside Avenue, Seethammadhara, Visakhapatnam 530013',
    coordinates: { lat: 17.7401, lng: 83.3106 },
    category: 'Hostels',
    status: 'published',
    verified: true,
    bookingMode: 'instant',
    price: 950,
    billingUnit: 'night',
    securityDeposit: 0,
    maxGuests: 4,
    description:
      'Design-forward coastal backpacker & student hostel with privacy-curtained oak bunk pods, co-working terrace, and panoramic views of Kailasagiri hills.',
    amenities: ['Privacy Pod Curtains', 'Co-Working Lounge', 'Personal Lockers', 'AC Dorms', 'Cafe Pantry', 'High-Speed Wi-Fi'],
    rules: ['Quiet hours in dorm rooms 11:00 PM – 6:30 AM', 'Original ID required'],
    policies: ['Instant booking confirmation', 'Free cancellation up to 24 hours before arrival'],
    images: [
      '/src/assets/images/stay_hostel_lounge_1795456434884.jpg',
      '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
    ],
    rooms: [
      {
        id: 'room_kh_pod',
        title: '4-Bed Coastal Pod Bed',
        occupancyLabel: '1 Guest per Pod',
        maxGuests: 4,
        price: 950,
        billingUnit: 'night',
        availableUnits: 7,
        totalUnits: 12,
        highlights: ['Reading lamp & USB-C', 'Privacy blackout curtain', 'Under-bed locker'],
      },
    ],
    rating: 4.8,
    reviewCount: 1,
    createdAt: '2026-09-12T10:00:00.000Z',
  },
  {
    id: 'prop_madhurawada_it_flats',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'IT Hill Horizon Flats',
    area: 'Madhurawada',
    city: 'Visakhapatnam',
    address: 'IT SEZ Road, Rushikonda–Madhurawada Corridor, Visakhapatnam 530048',
    coordinates: { lat: 17.7955, lng: 83.3567 },
    category: 'Flats',
    status: 'published',
    verified: true,
    bookingMode: 'owner_approval',
    price: 22000,
    billingUnit: 'month',
    securityDeposit: 20000,
    maxGuests: 4,
    description:
      'Spacious fully furnished 2BHK and 3BHK flats minutes from Millennium Towers IT Park and Rushikonda tech corridor. Ideal for IT teams and families.',
    amenities: ['Gated Security', 'Elevator', 'Gym Access', 'EV Charging', 'Power Backup', 'Car Parking'],
    rules: ['Family & working professionals preferred', 'Society maintenance included'],
    policies: ['Owner verification within 6 hours', 'Refundable security deposit'],
    images: [
      '/src/assets/images/owner_modern_villa_1795456434263.jpg',
      '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
    ],
    rooms: [
      {
        id: 'room_mf_2bhk',
        title: 'Furnished 2BHK Tech Corridor Flat',
        occupancyLabel: 'Up to 4 Guests',
        maxGuests: 4,
        price: 22000,
        billingUnit: 'month',
        availableUnits: 2,
        totalUnits: 5,
        highlights: ['Dual balconies', 'Dedicated workstation', 'Clubhouse gym'],
      },
    ],
    rating: 4.7,
    reviewCount: 1,
    createdAt: '2026-09-15T10:00:00.000Z',
  },
  {
    id: 'prop_dwaraka_central_rooms',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'Dwaraka Central Executive Rooms',
    area: 'Dwaraka Nagar',
    city: 'Visakhapatnam',
    address: '3rd Lane, Dwaraka Nagar Main Road, Visakhapatnam 530016',
    coordinates: { lat: 17.7289, lng: 83.3065 },
    category: 'Rooms',
    status: 'published',
    verified: true,
    bookingMode: 'instant',
    price: 1650,
    billingUnit: 'night',
    securityDeposit: 0,
    maxGuests: 2,
    description:
      'Crisp, soundproof private rooms 5 minutes from RTC Complex and Visakhapatnam Railway Station. Tailored for business travelers and short-term visitors.',
    amenities: ['24h Front Desk', 'High-Speed Wi-Fi', 'Work Desk', 'Smart TV', 'Air Conditioning', 'Elevator'],
    rules: ['Valid photo ID for all adults', 'Early check-in subject to availability'],
    policies: ['Instant confirmation', 'Free cancellation 24 hours prior'],
    images: [
      '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
      '/src/assets/images/stay_studio_loft_1795456433821.jpg',
    ],
    rooms: [
      {
        id: 'room_dc_deluxe',
        title: 'Executive Private Room',
        occupancyLabel: 'Up to 2 Guests',
        maxGuests: 2,
        price: 1650,
        billingUnit: 'night',
        availableUnits: 6,
        totalUnits: 10,
        highlights: ['Orthopedic queen mattress', 'Tea/coffee kettle', 'Rain shower'],
      },
    ],
    rating: 4.6,
    reviewCount: 1,
    createdAt: '2026-09-18T10:00:00.000Z',
  },
  {
    id: 'prop_akkayyapalem_shared',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'Akkayyapalem Urban Shared Living',
    area: 'Akkayyapalem',
    city: 'Visakhapatnam',
    address: 'NH-16 Service Lane, Akkayyapalem, Visakhapatnam 530016',
    coordinates: { lat: 17.7351, lng: 83.2974 },
    category: 'Shared Rooms',
    status: 'published',
    verified: true,
    bookingMode: 'owner_approval',
    price: 7200,
    billingUnit: 'month',
    securityDeposit: 5000,
    maxGuests: 3,
    description:
      'Clean, well-ventilated twin and triple shared rooms near Port Hospital & NH-16 transit hub with weekly housekeeping and high-speed Wi-Fi.',
    amenities: ['Wi-Fi', 'Weekly Housekeeping', 'RO Water', 'Two-Wheeler Parking', 'CCTV Security'],
    rules: ['Monthly rent due by 5th of each month', 'Keep shared areas tidy'],
    policies: ['Owner approves booking before deposit payment'],
    images: [
      '/src/assets/images/stay_hostel_lounge_1795456434884.jpg',
      '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
    ],
    rooms: [
      {
        id: 'room_ak_twin',
        title: 'Twin Sharing Bed',
        occupancyLabel: '1 Guest (Shared Room)',
        maxGuests: 2,
        price: 7200,
        billingUnit: 'month',
        availableUnits: 4,
        totalUnits: 8,
        highlights: ['Personal cupboard', 'Ceiling fan + AC option', 'Attached bath'],
      },
    ],
    rating: 4.5,
    reviewCount: 1,
    createdAt: '2026-09-20T10:00:00.000Z',
  },
  {
    id: 'prop_waltair_coliving',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'Waltair Co-Living Collective',
    area: 'MVP Colony',
    city: 'Visakhapatnam',
    address: 'Waltair Uplands, Near MVP Sector 1, Visakhapatnam 530003',
    coordinates: { lat: 17.7237, lng: 83.3211 },
    category: 'Co-living',
    status: 'published',
    verified: true,
    bookingMode: 'instant',
    price: 15800,
    billingUnit: 'month',
    securityDeposit: 12000,
    maxGuests: 2,
    description:
      'Vibrant co-living community for startup founders, creators, and young professionals in Waltair Uplands featuring shared community kitchen and rooftop terrace.',
    amenities: ['Community Co-Working', 'Rooftop Terrace', '300 Mbps Wi-Fi', 'Housekeeping', 'Community Events', 'AC'],
    rules: ['Respect co-working quiet hours', 'Guests must register at reception'],
    policies: ['Zero brokerage', 'Flexible monthly renewal'],
    images: [
      '/src/assets/images/stay_pg_coliving_1795456433263.jpg',
      '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
    ],
    rooms: [
      {
        id: 'room_wc_studio',
        title: 'Private Co-Living Suite',
        occupancyLabel: '1–2 Guests',
        maxGuests: 2,
        price: 15800,
        billingUnit: 'month',
        availableUnits: 3,
        totalUnits: 10,
        highlights: ['Private en-suite', 'Dual monitor desk', 'Weekly linen refresh'],
      },
    ],
    rating: 4.9,
    reviewCount: 1,
    createdAt: '2026-09-22T10:00:00.000Z',
  },
  {
    id: 'prop_gajuwaka_guesthouse',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'Coastline Breeze Guest House',
    area: 'Gajuwaka',
    city: 'Visakhapatnam',
    address: 'Steel Plant Highway, Kurmannapalem–Gajuwaka, Visakhapatnam 530046',
    coordinates: { lat: 17.6868, lng: 83.2089 },
    category: 'Guest Houses',
    status: 'published',
    verified: true,
    bookingMode: 'owner_approval',
    price: 2400,
    billingUnit: 'night',
    securityDeposit: 0,
    maxGuests: 4,
    description:
      'Serene boutique guest house serving corporate visitors to Visakhapatnam Steel Plant, Pharma City, and Naval Dockyard with warm hospitality and garden dining.',
    amenities: ['Garden Terrace', 'Complimentary Breakfast', 'Parking', 'Wi-Fi', 'AC', '24/7 Caretaker'],
    rules: ['Check-in 12:00 PM', 'Family & corporate stays'],
    policies: ['Owner confirms within 2 hours'],
    images: [
      '/src/assets/images/stay_beach_guesthouse_1795456433614.jpg',
      '/src/assets/images/owner_modern_villa_1795456434263.jpg',
    ],
    rooms: [
      {
        id: 'room_gg_suite',
        title: 'Garden Terrace Suite',
        occupancyLabel: 'Up to 3 Guests',
        maxGuests: 3,
        price: 2400,
        billingUnit: 'night',
        availableUnits: 4,
        totalUnits: 6,
        highlights: ['Patio access', 'Breakfast included', 'Work table'],
      },
    ],
    rating: 4.7,
    reviewCount: 1,
    createdAt: '2026-09-25T10:00:00.000Z',
  },
  {
    id: 'prop_palm_promenade_shortstay',
    ownerId: 'usr_owner_1',
    ownerName: 'Srinivas Naidu',
    name: 'Palm Promenade Coastal Short Stay',
    area: 'Beach Road',
    city: 'Visakhapatnam',
    address: 'Lawsons Bay Colony, Beach Road, Visakhapatnam 530017',
    coordinates: { lat: 17.7346, lng: 83.3372 },
    category: 'Short Stays',
    status: 'published',
    verified: true,
    bookingMode: 'instant',
    price: 4500,
    billingUnit: 'night',
    securityDeposit: 0,
    maxGuests: 4,
    description:
      'Sunlit coastal villa suites steps from Lawsons Bay beach cove. Enjoy evening sea breezes on a private stone terrace with curated Vizag coastal dining tips.',
    amenities: ['Private Terrace', 'Beach Access (150m)', 'Fast Wi-Fi', 'Smart Lock', 'AC', 'Coffee Bar'],
    rules: ['No loud parties after 10:30 PM', 'Beach sand wash area at entrance'],
    policies: ['Instant confirmation', 'Free cancellation up to 48h prior'],
    images: [
      '/src/assets/images/stay_beach_guesthouse_1795456433614.jpg',
      '/src/assets/images/stay_studio_loft_1795456433821.jpg',
    ],
    rooms: [
      {
        id: 'room_pp_villa',
        title: 'Lawsons Bay Terrace Suite',
        occupancyLabel: 'Up to 4 Guests',
        maxGuests: 4,
        price: 4500,
        billingUnit: 'night',
        availableUnits: 2,
        totalUnits: 3,
        highlights: ['Stone courtyard', 'King bed + sofa lounge', 'Ocean breeze deck'],
      },
    ],
    rating: 4.9,
    reviewCount: 1,
    createdAt: '2026-09-28T10:00:00.000Z',
  },
];

const INITIAL_REVIEWS: PropertyReview[] = [
  {
    id: 'rev_1',
    propertyId: 'prop_bayview_horizon',
    userId: 'usr_cust_1',
    authorName: 'Ananya Rao',
    rating: 5,
    comment: 'Waking up to RK Beach sunrise from the balcony and having rock-solid 200 Mbps Wi-Fi made my 2-month Vizag assignment effortless.',
    createdAt: '2026-10-14T14:20:00.000Z',
    verifiedStay: true,
  },
  {
    id: 'rev_2',
    propertyId: 'prop_bayview_horizon',
    userId: 'usr_cust_1',
    authorName: 'Karthik Varma',
    rating: 4.8,
    comment: 'Super clean interiors, transparent deposit terms, and instant check-in via smart lock.',
    createdAt: '2026-10-28T18:00:00.000Z',
    verifiedStay: true,
  },
  {
    id: 'rev_3',
    propertyId: 'prop_rushikonda_wave',
    userId: 'usr_cust_1',
    authorName: 'Meghana P.',
    rating: 4.8,
    comment: 'Walking distance to Rushikonda beach with great evening lighting and spotless kitchenette.',
    createdAt: '2026-11-02T09:15:00.000Z',
    verifiedStay: true,
  },
  {
    id: 'rev_4',
    propertyId: 'prop_mvp_scholar',
    userId: 'usr_cust_1',
    authorName: 'Rohit K.',
    rating: 4.7,
    comment: 'Best managed PG in MVP Colony. Food quality and study desk setup are genuinely thoughtful.',
    createdAt: '2026-11-04T12:10:00.000Z',
    verifiedStay: true,
  },
];

const INITIAL_BOOKINGS: BookingRecord[] = [
  {
    id: 'bkg_sample_confirmed',
    referenceCode: 'SF-VIZ-8492',
    propertyId: 'prop_bayview_horizon',
    propertyName: 'Bayview Horizon Residences',
    propertyImage: '/src/assets/images/stay_coastal_apartment_1795456434049.jpg',
    propertyArea: 'Beach Road',
    roomId: 'room_bh_1bhk',
    roomTitle: '1BHK Executive Balcony Flat',
    customerId: 'usr_cust_1',
    customerName: 'Ananya Rao',
    customerEmail: 'ananya.rao@stayfinder.in',
    customerPhone: '+91 98480 22104',
    ownerId: 'usr_owner_1',
    checkIn: '2026-12-01',
    checkOut: '2027-01-01',
    guests: 1,
    stayUnits: 1,
    billingUnit: 'month',
    baseAmount: 21000,
    serviceFee: 630,
    depositAmount: 25000,
    gstAmount: 113,
    totalAmount: 46743,
    bookingMode: 'instant',
    status: 'confirmed',
    holdExpiresAt: null,
    paymentId: 'PAY-UPI-994102',
    paymentMethod: 'UPI (GPay)',
    paidAt: '2026-11-18T11:20:00.000Z',
    notes: 'High-floor sea-facing unit preferred.',
    createdAt: '2026-11-18T11:15:00.000Z',
    updatedAt: '2026-11-18T11:20:00.000Z',
  },
];

const INITIAL_NOTIFICATIONS: AppNotification[] = [
  {
    id: 'notif_1',
    userId: 'usr_cust_1',
    type: 'booking',
    title: 'Booking Confirmed · SF-VIZ-8492',
    body: 'Your move-in at Bayview Horizon Residences (Beach Road) is confirmed for Dec 1.',
    bookingId: 'bkg_sample_confirmed',
    read: false,
    createdAt: '2026-11-18T11:21:00.000Z',
  },
  {
    id: 'notif_2',
    userId: 'usr_owner_1',
    type: 'owner',
    title: 'Confirmed Guest · Bayview Horizon Residences',
    body: 'Ananya Rao completed payment for 1BHK Executive Balcony Flat (SF-VIZ-8492).',
    bookingId: 'bkg_sample_confirmed',
    read: false,
    createdAt: '2026-11-18T11:21:00.000Z',
  },
];

const INITIAL_MESSAGES: MessageItem[] = [
  {
    id: 'msg_1',
    threadId: 'bkg_sample_confirmed',
    propertyId: 'prop_bayview_horizon',
    bookingId: 'bkg_sample_confirmed',
    customerId: 'usr_cust_1',
    ownerId: 'usr_owner_1',
    senderId: 'usr_owner_1',
    senderName: 'Srinivas Naidu',
    senderRole: 'owner',
    text: 'Welcome to Bayview Horizon! Your smart-lock code will be activated 2 hours before arrival on Dec 1.',
    createdAt: '2026-11-18T12:00:00.000Z',
  },
];

function createDefaultState(): DatabaseState {
  return {
    users: INITIAL_USERS,
    properties: INITIAL_PROPERTIES,
    reviews: INITIAL_REVIEWS,
    bookings: INITIAL_BOOKINGS,
    favorites: {
      usr_cust_1: ['prop_bayview_horizon', 'prop_rushikonda_wave'],
    },
    savedSearches: [
      {
        id: 'srch_1',
        userId: 'usr_cust_1',
        label: 'Beach Road & Rushikonda Stays',
        area: 'Beach Road',
        category: 'All Types',
        maxBudget: 30000,
        guests: 2,
        createdAt: '2026-11-10T09:00:00.000Z',
      },
    ],
    notifications: INITIAL_NOTIFICATIONS,
    messages: INITIAL_MESSAGES,
  };
}

class Store {
  private state: DatabaseState;

  constructor() {
    this.state = this.load();
  }

  private load(): DatabaseState {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(DB_PATH)) {
        const raw = fs.readFileSync(DB_PATH, 'utf-8');
        const parsed = JSON.parse(raw) as DatabaseState;
        if (parsed && Array.isArray(parsed.properties) && Array.isArray(parsed.users)) {
          return parsed;
        }
      }
    } catch (err) {
      console.error('Failed loading StayFinder DB, initializing fresh state:', err);
    }
    const fresh = createDefaultState();
    this.saveState(fresh);
    return fresh;
  }

  private saveState(stateToSave: DatabaseState) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(stateToSave, null, 2), 'utf-8');
    fs.renameSync(tmpPath, DB_PATH);
  }

  public getState(): DatabaseState {
    this.expireStaleHolds();
    return this.state;
  }

  public commit() {
    this.saveState(this.state);
  }

  public expireStaleHolds() {
    const now = Date.now();
    let changed = false;
    for (const bkg of this.state.bookings) {
      if (
        bkg.status === 'payment_pending' &&
        bkg.holdExpiresAt &&
        new Date(bkg.holdExpiresAt).getTime() < now
      ) {
        bkg.status = 'cancelled';
        bkg.holdExpiresAt = null;
        bkg.updatedAt = new Date().toISOString();
        const prop = this.state.properties.find((p) => p.id === bkg.propertyId);
        const room = prop?.rooms.find((r) => r.id === bkg.roomId);
        if (room && room.availableUnits < room.totalUnits) {
          room.availableUnits += 1;
        }
        changed = true;
      }
    }
    if (changed) {
      this.commit();
    }
  }
}

export const store = new Store();
