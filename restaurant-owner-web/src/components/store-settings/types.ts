export type StoreNotificationSettings = {
  newOrder: boolean
  cancellation: boolean
}

export type StoreOrderSettings = {
  autoAcceptOrders: boolean
  preparationTimeMinutes: number
}

export type StoreLocationSettings = {
  city: string
  latitude: number | null
  longitude: number | null
}

export type StorePaymentSettings = {
  cashOnDelivery: boolean
  bkashEnabled: boolean
}

export type StoreSettings = {
  name: string
  logoUrl: string
  coverImageUrl: string
  description: string
  cuisineType: string
  tags: string[]
  phone: string
  email: string
  supportContact: string
  address: string
  location: StoreLocationSettings
  orderSettings: StoreOrderSettings
  paymentSettings: StorePaymentSettings
  notifications: StoreNotificationSettings
  offlineReason: string
  updatedAt: string
}

export type StoreSettingsFormErrors = Record<string, string>

export const initialStoreSettings: StoreSettings = {
  name: "Meet Point",
  logoUrl:
    "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=200&q=80",
  coverImageUrl:
    "https://images.unsplash.com/photo-1552566626-52f8b828add9?auto=format&fit=crop&w=1200&q=80",
  description:
    "Fast casual burgers, combos, and late-night bites with quick delivery across Dhaka.",
  cuisineType: "Fast Food",
  tags: ["Burger", "Combo", "Late Night", "Halal"],
  phone: "01712345678",
  email: "owner@meetpoint.com",
  supportContact: "01812345678",
  address: "Station Road, Netrokona Sadar, Netrokona 2400",
  location: {
    city: "Netrokona",
    latitude: 24.8831,
    longitude: 90.7282,
  },
  orderSettings: {
    autoAcceptOrders: false,
    preparationTimeMinutes: 20,
  },
  paymentSettings: {
    cashOnDelivery: true,
    bkashEnabled: true,
  },
  notifications: {
    newOrder: true,
    cancellation: true,
  },
  offlineReason: "",
  updatedAt: "2026-04-11T10:00:00.000Z",
}
