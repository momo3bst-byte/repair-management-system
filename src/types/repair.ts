export type UserRole = 'owner' | 'admin' | 'employee'
export type DeviceType = 'screen' | 'receiver'

export interface Profile {
  id: string
  full_name: string
  role: UserRole
  is_active: boolean
  can_view_financials: boolean
  can_manage_payments: boolean
  can_change_employee_rates: boolean
}

export interface DeviceRecord {
  id: string
  operation_number: string
  employee_profile_id: string
  employee_name: string
  device_type: DeviceType
  customer_name: string
  model_name: string
  screen_size: string | null
  fault_description: string
  registered_at: string
  cost: number | null
  is_written_off: boolean
  financials_visible: boolean
}

export interface DeviceSummary {
  device_count: number
  screen_count: number
  receiver_count: number
  total_cost: number | null
  written_off_count: number
  awaiting_cost_count: number
}

export interface EmployeeSummary {
  employee_profile_id: string
  full_name: string
  commission_rate: number
  device_count: number
  screen_count: number
  receiver_count: number
  total_cost: number
  employee_entitlement: number
  shop_share: number
  paid: number
  outstanding: number
}

export interface OwnerSummary {
  device_count: number
  screen_count: number
  receiver_count: number
  total_cost: number
  total_entitlement: number
  shop_share: number
  total_paid: number
  outstanding: number
  employee_count: number
  admin_count: number
  written_off_count: number
}

export interface EmployeeAccount extends Pick<Profile, 'id' | 'full_name' | 'role' | 'is_active'> {
  commission_rate: number
}

export interface EmployeePayment {
  id: string
  employee_profile_id: string
  amount: number
  paid_at: string
  notes: string
  created_by: string
}

export interface ActivityEntry {
  id: number
  actor_name: string
  action: string
  entity_type: string
  entity_id: string | null
  details: Record<string, unknown>
  occurred_at: string
}
