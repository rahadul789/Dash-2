import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { getOwnerAuthSession } from "@/lib/auth-session"
import { connectOwnerSocket, disconnectOwnerSocket, getOwnerSocket } from "@/lib/socket-client"
import {
  mapOwnerNotification,
  mapOwnerOrder,
  type OwnerNotificationResponse,
  type OwnerOrderResponse,
} from "@/lib/backend-mappers"
import { useAppStore } from "@/store/app-store"

function decodeJwtPayload(token: string) {
  try {
    const payload = token.split(".")[1]
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/")
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=")
    const decoded = atob(padded)
    return JSON.parse(decoded) as { sub?: string }
  } catch {
    return null
  }
}

function resolveOwnerId() {
  const session = getOwnerAuthSession()
  if (!session?.accessToken) return null
  const payload = decodeJwtPayload(session.accessToken)
  return payload?.sub ?? null
}

function playOrderAlertSound() {
  if (typeof window === "undefined") return
  try {
    const audioContext = new window.AudioContext()
    const oscillator = audioContext.createOscillator()
    const gainNode = audioContext.createGain()
    oscillator.type = "sine"
    oscillator.frequency.value = 880
    gainNode.gain.value = 0.03
    oscillator.connect(gainNode)
    gainNode.connect(audioContext.destination)
    oscillator.start()
    oscillator.stop(audioContext.currentTime + 0.15)
  } catch {
    // Ignore sound failures quietly.
  }
}

function shouldToastForNotification(eventType: string, type: string) {
  if (type === "order-update") return true
  if (type === "payout") return true
  if (type === "support") return true
  if (type === "review") return true
  if (eventType.includes("order.created")) return true
  return false
}

function buildToastAction(actionPath?: string) {
  if (!actionPath) return undefined
  return {
    label: "View details",
    onClick: () => window.location.assign(actionPath),
  }
}

type ToastPayload = {
  title: string
  description: string
  action?: {
    label: string
    onClick: () => void
  }
}

function showPriorityToast(
  type: string,
  payload: ToastPayload
): "high" | "medium" | "low" {
  if (type === "order-update") {
    toast.success(payload.title, payload)
    return "high"
  }

  if (type === "payout") {
    toast.info(payload.title, payload)
    return "medium"
  }

  if (type === "support" || type === "review") {
    toast.success(payload.title, payload)
    return "medium"
  }

  toast.success(payload.title, payload)
  return "low"
}

function getBatchLabel(type: string, count: number) {
  const plural = count > 1
  switch (type) {
    case "order-update":
      return plural ? "new order updates" : "new order update"
    case "payout":
      return plural ? "payout updates" : "payout update"
    case "support":
      return plural ? "support updates" : "support update"
    case "review":
      return plural ? "review updates" : "review update"
    case "promotion":
      return plural ? "promotion updates" : "promotion update"
    case "system":
      return plural ? "system updates" : "system update"
    default:
      return plural ? "updates" : "update"
  }
}

export function useOwnerSocketBridge() {
  const ownerAccount = useAppStore((state) => state.ownerAccount)
  const setNotifications = useAppStore((state) => state.setNotifications)
  const setOrders = useAppStore((state) => state.setOrders)
  const queryClient = useQueryClient()
  const joinedRef = React.useRef<string | null>(null)
  const toastGuardRef = React.useRef(new Map<string, number>())
  const typeGuardRef = React.useRef(new Map<string, number>())
  const batchCountsRef = React.useRef(new Map<string, number>())
  const batchTimersRef = React.useRef(new Map<string, number>())

  React.useEffect(() => {
    if (!ownerAccount.isAuthenticated) {
      joinedRef.current = null
      disconnectOwnerSocket()
      return
    }

    const ownerId = resolveOwnerId()
    if (!ownerId) return

    if (joinedRef.current !== ownerId) {
      connectOwnerSocket(ownerId)
      joinedRef.current = ownerId
    }

    const socket = getOwnerSocket()
    const ensureJoined = () => socket.emit("owner:join", ownerId)
    socket.on("connect", ensureJoined)

    const handleNotification = (payload: OwnerNotificationResponse) => {
      const mapped = mapOwnerNotification(payload)
      setNotifications((current) => {
        if (current.some((item) => item.id === mapped.id)) return current
        return [mapped, ...current]
      })
      queryClient.invalidateQueries({ queryKey: ["owner", "notifications"] })

      if (mapped.type === "payout") {
        queryClient.invalidateQueries({ queryKey: ["owner", "payouts", "summary"] })
        queryClient.invalidateQueries({ queryKey: ["owner", "payouts", "history"] })
        queryClient.invalidateQueries({ queryKey: ["owner", "payouts", "transactions"] })
        queryClient.invalidateQueries({ queryKey: ["owner", "dashboard", "summary"] })
      }

      if (mapped.type === "review") {
        queryClient.invalidateQueries({ queryKey: ["owner", "reviews"] })
      }

      if (mapped.type === "promotion") {
        queryClient.invalidateQueries({ queryKey: ["owner", "vouchers"] })
      }

      if (mapped.type === "support") {
        queryClient.invalidateQueries({ queryKey: ["owner", "support-cases"] })
      }

      if (!shouldToastForNotification(mapped.eventType ?? "", mapped.type)) return

      const toastKey = `notification:${mapped.id}`
      const now = Date.now()
      const lastToastAt = toastGuardRef.current.get(toastKey) ?? 0
      if (now - lastToastAt <= 5000) return

      toastGuardRef.current.set(toastKey, now)

      const action = buildToastAction(mapped.actionPath)
      const typeCooldownMs =
        mapped.type === "order-update"
          ? 3000
          : mapped.type === "payout"
            ? 6000
            : mapped.type === "support" || mapped.type === "review"
              ? 6000
              : 8000

      const lastTypeToastAt = typeGuardRef.current.get(mapped.type) ?? 0
      if (now - lastTypeToastAt < typeCooldownMs) {
        const nextCount = (batchCountsRef.current.get(mapped.type) ?? 0) + 1
        batchCountsRef.current.set(mapped.type, nextCount)

        if (!batchTimersRef.current.has(mapped.type)) {
          const timer = window.setTimeout(() => {
            const count = batchCountsRef.current.get(mapped.type) ?? 0
            batchCountsRef.current.delete(mapped.type)
            batchTimersRef.current.delete(mapped.type)
            if (count <= 0) return

            const label = getBatchLabel(mapped.type, count)
            toast.message(`${count} ${label}`, {
              description: "Open notifications to review them.",
              action: buildToastAction("/notifications"),
            })
          }, 1500)

          batchTimersRef.current.set(mapped.type, timer)
        }
        return
      }

      typeGuardRef.current.set(mapped.type, now)

      const priority = showPriorityToast(mapped.type, {
        title: mapped.title,
        description: mapped.description,
        action,
      })

      if (priority === "high" && (mapped.eventType ?? "").includes("order.created")) {
        playOrderAlertSound()
      }
    }

    const handleOrderUpdated = (payload: OwnerOrderResponse) => {
      const mapped = mapOwnerOrder(payload)
      setOrders((current) => {
        const exists = current.some((order) => order.id === mapped.id)
        return exists
          ? current.map((order) => (order.id === mapped.id ? mapped : order))
          : [mapped, ...current]
      })
      queryClient.invalidateQueries({ queryKey: ["owner", "orders"] })
      queryClient.invalidateQueries({ queryKey: ["owner", "analytics", "orders"] })
      queryClient.invalidateQueries({ queryKey: ["owner", "dashboard", "summary"] })
      queryClient.invalidateQueries({ queryKey: ["owner", "payouts", "summary"] })
      queryClient.invalidateQueries({ queryKey: ["owner", "payouts", "transactions"] })
    }

    socket.on("notification.created", handleNotification)
    socket.on("order.updated", handleOrderUpdated)

    return () => {
      socket.off("notification.created", handleNotification)
      socket.off("order.updated", handleOrderUpdated)
      socket.off("connect", ensureJoined)
    }
  }, [ownerAccount.isAuthenticated, queryClient, setNotifications, setOrders])
}
