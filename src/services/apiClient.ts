/**
 * API-ready HTTP client interface for future Node.js + Express + MongoDB integration.
 * Currently unused while Dexie (IndexedDB) repositories power Phase 1.
 * Switching to the Express REST API only requires swapping repository implementations.
 */

export interface ApiClientConfig {
  baseUrl: string
  getAuthToken?: () => string | null
}

export interface ApiResponse<T> {
  success: boolean
  data: T
  message?: string
  meta?: {
    total?: number
    page?: number
    limit?: number
  }
}

export class ExpressApiClient {
  private config: ApiClientConfig

  constructor(config: ApiClientConfig) {
    this.config = config
  }

  async request<T>(endpoint: string, init?: RequestInit): Promise<ApiResponse<T>> {
    const token = this.config.getAuthToken?.()
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string>),
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    const res = await fetch(`${this.config.baseUrl}${endpoint}`, {
      ...init,
      headers,
    })

    if (!res.ok) {
      const errorText = await res.text()
      throw new Error(`API Error (${res.status}): ${errorText}`)
    }
    return (await res.json()) as ApiResponse<T>
  }
}

export const apiClient = new ExpressApiClient({
  baseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1',
  getAuthToken: () => localStorage.getItem('demo_pharmacy_jwt'),
})

export const API_ENDPOINTS = {
  products: '/products',
  categories: '/categories',
  brands: '/brands',
  batches: '/batches',
  stockMovements: '/inventory/movements',
  sales: '/sales',
  purchases: '/purchases',
  customers: '/customers',
  patients: '/patients',
  doctors: '/doctors',
  prescriptions: '/prescriptions',
  suppliers: '/suppliers',
  payments: '/payments',
  expenses: '/expenses',
  returns: '/returns',
  reports: '/reports',
  staff: '/staff',
  settings: '/settings',
  uploads: '/uploads/images',
} as const
