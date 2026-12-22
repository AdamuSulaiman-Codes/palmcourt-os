export type Role = "admin" | "manager" | "staff";

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  employee_id: number | null;
  active: number;
}

export interface Room {
  id: number;
  number: string;
  type: string;
  floor: number;
  capacity: number;
  rate: number;
  status: string;
  amenities: string | null;
  created_at: string;
}

export interface Reservation {
  id: number;
  code: string;
  room_id: number;
  customer_id: number | null;
  guest_name: string;
  phone: string | null;
  check_in: string;
  check_out: string;
  guests: number;
  status: string;
  source: string;
  total: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  tags: string | null;
  created_at: string;
}

export interface MenuItem {
  id: number;
  category_id: number;
  name: string;
  description: string | null;
  price: number;
  available: number;
  tags: string | null;
  prep_minutes: number;
  created_at: string;
}

export interface Order {
  id: number;
  code: string;
  customer_id: number | null;
  table_id: number | null;
  room_id: number | null;
  type: string;
  status: string;
  total: number;
  notes: string | null;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface TableReservation {
  id: number;
  code: string;
  customer_id: number | null;
  name: string;
  phone: string | null;
  table_id: number | null;
  date: string;
  time: string;
  party_size: number;
  status: string;
  notes: string | null;
  source: string;
  created_at: string;
}
