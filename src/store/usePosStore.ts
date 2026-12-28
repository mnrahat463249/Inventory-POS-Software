import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface PosCartItem {
  productId: string
  quantity: number
  discountType?: 'fixed' | 'percent'
  discountValue?: number
}

interface PosState {
  cart: PosCartItem[]
  selectedCounterId: string
  selectedCustomerId: string
  selectedPatientId: string | null
  selectedPrescriptionId: string | null
  selectedDoctorId: string | null
  prescriptionRef: string
  doctorName: string
  discountType: 'fixed' | 'percent'
  discountValue: number
  insuranceProvider: string
  insuranceAmount: number
  deliveryCharge: number
  addItem: (productId: string, maxStock?: number) => { ok: boolean; reason?: string }
  setQuantity: (productId: string, quantity: number, maxStock?: number) => { ok: boolean; reason?: string }
  incrementItem: (productId: string, maxStock?: number) => { ok: boolean; reason?: string }
  decrementItem: (productId: string) => void
  removeItem: (productId: string) => void
  setItemDiscount: (productId: string, discountType: 'fixed' | 'percent', discountValue: number) => void
  clearAllDiscounts: () => void
  clearCart: () => void
  setSelectedCounterId: (counterId: string) => void
  setSelectedCustomerId: (id: string) => void
  setSelectedPatientId: (id: string | null) => void
  setSelectedPrescription: (params: {
    prescriptionId: string | null
    prescriptionRef?: string
    doctorId?: string | null
    doctorName?: string
  }) => void
  setPrescriptionRef: (val: string) => void
  setDoctorName: (val: string) => void
  setSelectedDoctor: (doctorId: string | null, doctorName: string) => void
  setDiscount: (type: 'fixed' | 'percent', value: number) => void
  setInsurance: (provider: string, amount: number) => void
  setDeliveryCharge: (amount: number) => void
  loadDraft: (draft: {
    customerId: string
    patientId?: string
    prescriptionId?: string
    prescriptionRef?: string
    doctorId?: string
    doctorName?: string
    items: PosCartItem[]
    discountType: 'fixed' | 'percent'
    discountValue: number
    insuranceProvider?: string
    insuranceAmount: number
    deliveryCharge: number
  }) => void
}

export const usePosStore = create<PosState>()(
  persist(
    (set, get) => ({
      cart: [],
      selectedCounterId: 'counter-1',
      selectedCustomerId: 'cust-walkin',
      selectedPatientId: null,
      selectedPrescriptionId: null,
      selectedDoctorId: null,
      prescriptionRef: '',
      doctorName: '',
      discountType: 'fixed',
      discountValue: 0,
      insuranceProvider: '',
      insuranceAmount: 0,
      deliveryCharge: 0,

      addItem: (productId, maxStock) => {
        const existing = get().cart.find((i) => i.productId === productId)
        const nextQty = (existing?.quantity ?? 0) + 1
        if (maxStock !== undefined && nextQty > maxStock) {
          return { ok: false, reason: `Only ${maxStock} units available in non-expired stock.` }
        }
        set((state) => {
          if (existing) {
            return {
              cart: state.cart.map((i) =>
                i.productId === productId ? { ...i, quantity: nextQty } : i
              ),
            }
          }
          return { cart: [...state.cart, { productId, quantity: 1 }] }
        })
        return { ok: true }
      },

      setQuantity: (productId, quantity, maxStock) => {
        if (quantity <= 0) {
          get().removeItem(productId)
          return { ok: true }
        }
        if (maxStock !== undefined && quantity > maxStock) {
          return { ok: false, reason: `Maximum available stock is ${maxStock}.` }
        }
        set((state) => ({
          cart: state.cart.map((i) =>
            i.productId === productId ? { ...i, quantity } : i
          ),
        }))
        return { ok: true }
      },

      incrementItem: (productId, maxStock) => {
        const item = get().cart.find((i) => i.productId === productId)
        if (!item) return get().addItem(productId, maxStock)
        return get().setQuantity(productId, item.quantity + 1, maxStock)
      },

      decrementItem: (productId) => {
        const item = get().cart.find((i) => i.productId === productId)
        if (!item) return
        if (item.quantity <= 1) {
          get().removeItem(productId)
        } else {
          set((state) => ({
            cart: state.cart.map((i) =>
              i.productId === productId ? { ...i, quantity: i.quantity - 1 } : i
            ),
          }))
        }
      },

      removeItem: (productId) =>
        set((state) => ({
          cart: state.cart.filter((i) => i.productId !== productId),
        })),

      setItemDiscount: (productId, discountType, discountValue) =>
        set((state) => {
          const safeVal = Number.isFinite(discountValue) ? Math.max(0, discountValue) : 0
          const normalizedVal = discountType === 'percent' ? Math.min(100, safeVal) : safeVal
          return {
            cart: state.cart.map((i) =>
              i.productId === productId
                ? { ...i, discountType, discountValue: normalizedVal }
                : i
            ),
          }
        }),

      setSelectedCounterId: (counterId) => set({ selectedCounterId: counterId }),

      clearAllDiscounts: () =>
        set((state) => ({
          discountType: 'fixed',
          discountValue: 0,
          cart: state.cart.map((i) => ({ ...i, discountType: 'fixed', discountValue: 0 })),
        })),

      clearCart: () =>
        set({
          cart: [],
          selectedPatientId: null,
          selectedPrescriptionId: null,
          selectedDoctorId: null,
          prescriptionRef: '',
          doctorName: '',
          discountType: 'fixed',
          discountValue: 0,
          insuranceProvider: '',
          insuranceAmount: 0,
          deliveryCharge: 0,
        }),

      // Changing customer clears patient only when switching away to Walk-in; otherwise keeps explicit choice clear
      setSelectedCustomerId: (id) =>
        set((state) => ({
          selectedCustomerId: id,
          selectedPatientId: id === 'cust-walkin' ? null : state.selectedCustomerId === id ? state.selectedPatientId : null,
        })),

      // IMPORTANT: Selecting a patient NEVER changes the selected customer
      setSelectedPatientId: (id) => set({ selectedPatientId: id }),

      setSelectedPrescription: ({ prescriptionId, prescriptionRef, doctorId, doctorName }) =>
        set((state) => ({
          selectedPrescriptionId: prescriptionId,
          prescriptionRef: prescriptionRef ?? state.prescriptionRef,
          selectedDoctorId: doctorId !== undefined ? doctorId : state.selectedDoctorId,
          doctorName: doctorName !== undefined ? doctorName : state.doctorName,
        })),

      setPrescriptionRef: (val) => set({ prescriptionRef: val }),
      setDoctorName: (val) => set({ doctorName: val }),
      setSelectedDoctor: (doctorId, doctorName) =>
        set({ selectedDoctorId: doctorId, doctorName }),
      setDiscount: (type, value) =>
        set({ discountType: type, discountValue: Math.max(0, value) }),
      setInsurance: (provider, amount) =>
        set({ insuranceProvider: provider, insuranceAmount: Math.max(0, amount) }),
      setDeliveryCharge: (amount) => set({ deliveryCharge: Math.max(0, amount) }),
      loadDraft: (draft) =>
        set({
          cart: draft.items,
          selectedCustomerId: draft.customerId || 'cust-walkin',
          selectedPatientId: draft.patientId || null,
          selectedPrescriptionId: draft.prescriptionId || null,
          selectedDoctorId: draft.doctorId || null,
          prescriptionRef: draft.prescriptionRef || '',
          doctorName: draft.doctorName || '',
          discountType: draft.discountType,
          discountValue: draft.discountValue,
          insuranceProvider: draft.insuranceProvider || '',
          insuranceAmount: draft.insuranceAmount,
          deliveryCharge: draft.deliveryCharge,
        }),
    }),
    {
      name: 'demo-pharmacy-pos-cart-v2',
    }
  )
)
