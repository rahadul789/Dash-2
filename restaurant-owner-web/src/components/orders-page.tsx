import * as React from "react"

import {
  format,
  formatDistanceToNowStrict,
} from "date-fns"
import {
  Banknote,
  BadgeDollarSign,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Eye,
  Flame,
  Filter,
  PackageCheck,
  RotateCcw,
  Search,
  ShoppingBag,
  TriangleAlert,
  XCircle,
} from "lucide-react"

import {
  defaultOrderDateFilter,
  OrderDateFilter,
  type OrderDateFilterValue,
} from "@/components/orders/order-date-filter"
import { OrderDetailsDialog } from "@/components/orders/order-details-dialog"
import { useOrders } from "@/components/orders/orders-context"
import {
  mapOwnerOrder,
  type OwnerListResponse,
  type OwnerOrderResponse,
} from "@/lib/backend-mappers"
import { useOwnerOrderTransitionMutation, useOwnerOrdersQuery } from "@/hooks/use-owner-api"
import {
  allowedTransitions,
  canActorTransitionOrder,
  type Order,
  type OrderPaymentMethod,
  type OrderStatus,
  formatOrderMoney,
  getOrderItemsCount,
  historyOrderStatuses,
  liveOrderStatuses,
  orderStatusLabels,
  orderStatusTimestampKey,
} from "@/components/orders/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { useAppStore } from "@/store/app-store"
import { useQueryClient } from "@tanstack/react-query"

type OrderTab = "live" | "history"
type SortKey = "latest" | "oldest" | "highestValue"
type PaymentFilter = "all" | OrderPaymentMethod
const pageSizeOptions = [5, 10, 20, 30]

function getDelayState(order: Order) {
  const placed = new Date(order.timestamps.placedAt).getTime()
  const now = Date.now()
  const minutes = Math.floor((now - placed) / 60000)

  if (order.currentStatus === "New") {
    if (minutes >= 10) return { label: "Urgent", minutes, tone: "critical" as const }
    if (minutes >= 5) return { label: "Delayed", minutes, tone: "warning" as const }
  }

  if (order.currentStatus === "Preparing") {
    if (minutes >= 30) return { label: "Urgent", minutes, tone: "critical" as const }
    if (minutes >= 20) return { label: "Delayed", minutes, tone: "warning" as const }
  }

  return null
}

function OrdersSkeleton() {
  return (
    <div className="space-y-4 px-4 lg:px-6">
      <div className="grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} className="h-28 rounded-2xl" />
        ))}
      </div>
      <div className="rounded-2xl border bg-card p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row">
          <Skeleton className="h-10 w-full lg:max-w-xs" />
          <Skeleton className="h-10 w-full lg:w-44" />
          <Skeleton className="h-10 w-full lg:w-40" />
        </div>
      </div>
      <div className="rounded-2xl border bg-card p-4 shadow-sm">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="mb-3 h-14 w-full last:mb-0" />
        ))}
      </div>
    </div>
  )
}

function getStatusBadgeClass(status: OrderStatus) {
  if (status === "New") return "border-amber-200 bg-amber-50 text-amber-700"
  if (status === "Accepted" || status === "Preparing") {
    return "border-sky-200 bg-sky-50 text-sky-700"
  }
  if (status === "ReadyForPickup" || status === "PickedUp") {
    return "border-violet-200 bg-violet-50 text-violet-700"
  }
  if (status === "Delivered") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700"
  }
  return "border-rose-200 bg-rose-50 text-rose-700"
}

function getPaymentMethodLabel(paymentMethod: OrderPaymentMethod) {
  return paymentMethod === "Bkash" ? "Bkash" : "Cash"
}

function getSummaryCardTone(
  tone: "warning" | "info" | "success" | "violet" | "rose"
) {
  if (tone === "warning") {
    return {
      card: "border-amber-200/80 bg-amber-50/60",
      iconWrap: "bg-amber-100 text-amber-700",
      value: "text-amber-900",
    }
  }
  if (tone === "info") {
    return {
      card: "border-sky-200/80 bg-sky-50/60",
      iconWrap: "bg-sky-100 text-sky-700",
      value: "text-sky-900",
    }
  }
  if (tone === "success") {
    return {
      card: "border-emerald-200/80 bg-emerald-50/60",
      iconWrap: "bg-emerald-100 text-emerald-700",
      value: "text-emerald-900",
    }
  }
  if (tone === "violet") {
    return {
      card: "border-violet-200/80 bg-violet-50/60",
      iconWrap: "bg-violet-100 text-violet-700",
      value: "text-violet-900",
    }
  }

  return {
    card: "border-rose-200/80 bg-rose-50/60",
    iconWrap: "bg-rose-100 text-rose-700",
    value: "text-rose-900",
  }
}

function getNextPrimaryAction(status: OrderStatus) {
  if (status === "New") {
    return { label: "Accept", status: "Accepted" as const, icon: CheckCircle2 }
  }
  if (status === "Accepted") {
    return { label: "Mark Preparing", status: "Preparing" as const, icon: Clock3 }
  }
  if (status === "Preparing") {
    return {
      label: "Ready for Pickup",
      status: "ReadyForPickup" as const,
      icon: PackageCheck,
    }
  }
  return null
}

function OrdersTable({
  orders,
  emptyTitle,
  emptyDescription,
  onView,
  onUpdateStatus,
  onReject,
}: {
  orders: Order[]
  emptyTitle: string
  emptyDescription: string
  onView: (order: Order) => void
  onUpdateStatus: (orderId: string, nextStatus: OrderStatus) => void
  onReject: (order: Order) => void
}) {
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="overflow-x-auto">
        <Table className="min-w-[980px]">
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow className="hover:bg-transparent">
              <TableHead>Order</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Placed</TableHead>
              <TableHead>Elapsed</TableHead>
              <TableHead className="pr-4 text-right lg:pr-6">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.length > 0 ? (
              orders.map((order) => {
                const primaryAction = getNextPrimaryAction(order.currentStatus)
                const delayState = getDelayState(order)

                return (
                  <TableRow
                    key={order.id}
                    className={
                      delayState?.tone === "critical"
                        ? "bg-rose-50/60 hover:bg-rose-50/70"
                        : order.currentStatus === "ReadyForPickup"
                          ? "bg-violet-50/50 hover:bg-violet-50/70"
                        : undefined
                    }
                  >
                    <TableCell>
                      <div className="space-y-1">
                        <div className="font-medium">{order.orderNumber}</div>
                        <div className="text-xs text-muted-foreground">
                          {getPaymentMethodLabel(order.paymentMethod)}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        <div className="font-medium">{order.customer.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {order.customer.phone}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">
                        {getOrderItemsCount(order)} items
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {order.items[0]?.name}
                        {order.items.length > 1
                          ? ` +${order.items.length - 1} more`
                          : ""}
                      </div>
                    </TableCell>
                    <TableCell className="font-medium">
                      {formatOrderMoney(order.total)}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={getStatusBadgeClass(order.currentStatus)}
                        >
                          {orderStatusLabels[order.currentStatus]}
                        </Badge>
                        {delayState ? (
                          <Badge
                            variant="outline"
                            className={
                              delayState.tone === "critical"
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-amber-200 bg-amber-50 text-amber-700"
                            }
                          >
                            <TriangleAlert className="mr-1 size-3" />
                            {delayState.label}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        <div>{format(new Date(order.timestamps.placedAt), "hh:mm a")}</div>
                        <div className="text-xs text-muted-foreground">
                          {format(new Date(order.timestamps.placedAt), "dd MMM")}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      <div
                        className={
                          delayState
                            ? delayState.tone === "critical"
                              ? "font-medium text-rose-700"
                              : "font-medium text-amber-700"
                            : undefined
                        }
                      >
                        {formatDistanceToNowStrict(new Date(order.timestamps.placedAt))}
                      </div>
                    </TableCell>
                    <TableCell className="pr-4 text-right lg:pr-6">
                      <div className="flex justify-end gap-2">
                        {order.currentStatus === "New" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onReject(order)}
                          >
                            <XCircle className="size-4" />
                            Reject
                          </Button>
                        ) : null}
                        {primaryAction ? (
                          <Button
                            size="sm"
                            onClick={() =>
                              onUpdateStatus(order.id, primaryAction.status)
                            }
                          >
                            <primaryAction.icon className="size-4" />
                            {primaryAction.label}
                          </Button>
                        ) : null}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onView(order)}
                        >
                          <Eye className="size-4" />
                          View
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            ) : (
              <TableRow>
                <TableCell colSpan={8} className="p-10 text-center">
                  <div className="mx-auto max-w-sm space-y-2">
                    <div className="inline-flex size-12 items-center justify-center rounded-full bg-muted">
                      <ShoppingBag className="size-5 text-muted-foreground" />
                    </div>
                    <div className="font-medium">{emptyTitle}</div>
                    <div className="text-sm text-muted-foreground">
                      {emptyDescription}
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

export function OrdersPage() {
  const { orders, setOrders, isLoading } = useOrders()
  const ownerAccount = useAppStore((state) => state.ownerAccount)
  const [searchParams, setSearchParams] = useSearchParams()
  const [activeTab, setActiveTab] = React.useState<OrderTab>("live")
  const [search, setSearch] = React.useState("")
  const [sortBy, setSortBy] = React.useState<SortKey>("latest")
  const [selectedStatus, setSelectedStatus] = React.useState<"all" | OrderStatus>("all")
  const [viewingOrder, setViewingOrder] = React.useState<Order | null>(null)
  const [rejectingOrder, setRejectingOrder] = React.useState<Order | null>(null)
  const [rejectionReason, setRejectionReason] = React.useState("Kitchen busy")
  const [rejectionNote, setRejectionNote] = React.useState("")
  const [pageSize, setPageSize] = React.useState(10)
  const [pageIndex, setPageIndex] = React.useState(0)
  const [historyDateFilter, setHistoryDateFilter] =
    React.useState<OrderDateFilterValue>(defaultOrderDateFilter)
  const [paymentFilter, setPaymentFilter] = React.useState<PaymentFilter>("all")
  const [showUrgentOnly, setShowUrgentOnly] = React.useState(false)
  const orderTransitionMutation = useOwnerOrderTransitionMutation()
  const queryClient = useQueryClient()

  const backendQueryParams = React.useMemo(() => {
    return {
      tab: activeTab,
      status: selectedStatus === "all" ? undefined : selectedStatus,
      search: search.trim() ? search.trim() : undefined,
      paymentMethod: paymentFilter === "all" ? undefined : paymentFilter,
      sortBy,
      preset: activeTab === "history" ? historyDateFilter.preset : undefined,
      from:
        activeTab === "history" && historyDateFilter.preset === "custom"
          ? historyDateFilter.range?.from?.toISOString()
          : undefined,
      to:
        activeTab === "history" && historyDateFilter.preset === "custom"
          ? historyDateFilter.range?.to?.toISOString()
          : undefined,
      page: 1,
      pageSize: 500,
    }
  }, [activeTab, historyDateFilter, paymentFilter, search, selectedStatus, sortBy])

  const ordersQuery = useOwnerOrdersQuery(ownerAccount.isAuthenticated, backendQueryParams)
  const combinedLoading = isLoading || ordersQuery.isPending

  const ordersSource = React.useMemo<Order[]>(() => {
    if (!ordersQuery.data) return orders
    return (
      ordersQuery.data as OwnerListResponse<OwnerOrderResponse>
    ).items.map(mapOwnerOrder)
  }, [orders, ordersQuery.data])

  React.useEffect(() => {
    const queryTab = searchParams.get("tab")
    if (queryTab === "live" || queryTab === "history") {
      setActiveTab(queryTab)
    }
  }, [searchParams])

  React.useEffect(() => {
    const queryStatus = searchParams.get("status")
    if (!queryStatus) return

    const validStatuses = [...liveOrderStatuses, ...historyOrderStatuses]
    if (validStatuses.includes(queryStatus as OrderStatus)) {
      setSelectedStatus(queryStatus as OrderStatus)
      setActiveTab(historyOrderStatuses.includes(queryStatus as OrderStatus) ? "history" : "live")
    }
  }, [searchParams])

  React.useEffect(() => {
    const orderId = searchParams.get("order") ?? searchParams.get("orderId")
    if (!orderId) return

    const matchedOrder = ordersSource.find((order) => order.id === orderId)
    if (matchedOrder) {
      setViewingOrder(matchedOrder)
    }
  }, [ordersSource, searchParams])

  React.useEffect(() => {
    setSelectedStatus("all")
    setShowUrgentOnly(false)
  }, [activeTab])

  React.useEffect(() => {
    setPageIndex(0)
  }, [activeTab, search, selectedStatus, sortBy, pageSize, historyDateFilter, paymentFilter, showUrgentOnly])

  const liveCount = React.useMemo(
    () =>
      ordersSource.filter((order) => liveOrderStatuses.includes(order.currentStatus)).length,
    [ordersSource]
  )

  const historyCount = React.useMemo(
    () =>
      ordersSource.filter((order) => historyOrderStatuses.includes(order.currentStatus)).length,
    [ordersSource]
  )

  const visibleStatuses = activeTab === "live" ? liveOrderStatuses : historyOrderStatuses
  const liveResetDisabled =
    !search &&
    selectedStatus === "all" &&
    paymentFilter === "all" &&
    sortBy === "latest" &&
    !showUrgentOnly
  const historyResetDisabled =
    !search &&
    selectedStatus === "all" &&
    paymentFilter === "all" &&
    sortBy === "latest" &&
    historyDateFilter.preset === defaultOrderDateFilter.preset &&
    !historyDateFilter.range
  function resetLiveFilters() {
    setSearch("")
    setSelectedStatus("all")
    setPaymentFilter("all")
    setSortBy("latest")
    setShowUrgentOnly(false)
  }

  function resetHistoryFilters() {
    setSearch("")
    setSelectedStatus("all")
    setPaymentFilter("all")
    setSortBy("latest")
    setHistoryDateFilter(defaultOrderDateFilter)
  }

  const filteredOrders = React.useMemo(() => {
    const query = search.trim().toLowerCase()

    return ordersSource.filter((order) => {
      const matchesTab = visibleStatuses.includes(order.currentStatus)
      const matchesStatus =
        selectedStatus === "all" || order.currentStatus === selectedStatus
      const matchesSearch =
        query.length === 0 ||
        order.orderNumber.toLowerCase().includes(query) ||
        order.customer.name.toLowerCase().includes(query) ||
        order.customer.phone.toLowerCase().includes(query)
      const matchesPayment =
        paymentFilter === "all" || order.paymentMethod === paymentFilter
      const matchesUrgent =
        activeTab !== "live" || !showUrgentOnly ? true : !!getDelayState(order)

      return (
        matchesTab &&
        matchesStatus &&
        matchesSearch &&
        matchesPayment &&
        matchesUrgent
      )
    })
  }, [
    activeTab,
    ordersSource,
    paymentFilter,
    search,
    selectedStatus,
    showUrgentOnly,
    visibleStatuses,
  ])

  const pageCount = Math.max(1, Math.ceil(filteredOrders.length / pageSize))
  const safePageIndex = Math.min(pageIndex, pageCount - 1)

  const paginatedOrders = React.useMemo(() => {
    const start = safePageIndex * pageSize
    return filteredOrders.slice(start, start + pageSize)
  }, [filteredOrders, pageSize, safePageIndex])

  const liveSummaryCards = React.useMemo(
    () => [
      {
        title: "New",
        value: orders.filter((order) => order.currentStatus === "New").length,
        hint: "Waiting for action",
        icon: Flame,
        tone: "warning" as const,
      },
      {
        title: "Accepted",
        value: orders.filter((order) => order.currentStatus === "Accepted").length,
        hint: "Confirmed by restaurant",
        icon: CheckCircle2,
        tone: "info" as const,
      },
      {
        title: "Preparing",
        value: orders.filter((order) => order.currentStatus === "Preparing").length,
        hint: "Being prepared now",
        icon: Clock3,
        tone: "info" as const,
      },
      {
        title: "Ready for Pickup",
        value: orders.filter((order) => order.currentStatus === "ReadyForPickup").length,
        hint: "Ready for rider handoff",
        icon: PackageCheck,
        tone: "violet" as const,
      },
      {
        title: "Picked Up",
        value: orders.filter((order) => order.currentStatus === "PickedUp").length,
        hint: "Out for delivery",
        icon: ShoppingBag,
        tone: "success" as const,
      },
    ],
    [orders]
  )

  const historySummaryCards = React.useMemo(() => {
    const deliveredTotal = filteredOrders
      .filter((order) => order.currentStatus === "Delivered")
      .reduce((sum, order) => sum + order.total, 0)
    const cancelledTotal = filteredOrders
      .filter((order) => order.currentStatus === "Cancelled")
      .reduce((sum, order) => sum + order.total, 0)
    const averageOrderValue = filteredOrders.length
      ? Math.round(
          filteredOrders.reduce((sum, order) => sum + order.total, 0) /
            filteredOrders.length
        )
      : 0
    const rejectedCount = filteredOrders.filter(
      (order) => order.currentStatus === "Rejected"
    ).length

    return [
      {
        title: "Delivered Amount",
        value: formatOrderMoney(deliveredTotal),
        hint: "Total delivered value",
        icon: BadgeDollarSign,
        tone: "success" as const,
      },
      {
        title: "Cancelled Amount",
        value: formatOrderMoney(cancelledTotal),
        hint: "Total cancelled value",
        icon: Ban,
        tone: "rose" as const,
      },
      {
        title: "Average Value",
        value: formatOrderMoney(averageOrderValue),
        hint: "Across filtered history",
        icon: Banknote,
        tone: "info" as const,
      },
      {
        title: "Rejected Orders",
        value: rejectedCount,
        hint: "Rejected within current filter",
        icon: XCircle,
        tone: "warning" as const,
      },
    ]
  }, [filteredOrders])

  const handleUpdateStatus = React.useCallback(
    async (
      orderId: string,
      nextStatus: OrderStatus,
      meta?: { updatedBy?: "owner" | "rider" | "system"; note?: string }
    ) => {
      const actor = meta?.updatedBy ?? "owner"

      const applyLocalTransition = () => {
        setOrders((current) =>
          current.map((order) => {
            if (order.id !== orderId) return order
            if (
              !allowedTransitions[order.currentStatus].includes(nextStatus) ||
              !canActorTransitionOrder(actor, order.currentStatus, nextStatus)
            ) {
              return order
            }

            const nextTimestamp = new Date().toISOString()
            const timestampKey = orderStatusTimestampKey[nextStatus]

            return {
              ...order,
              currentStatus: nextStatus,
              timestamps: {
                ...order.timestamps,
                [timestampKey]: nextTimestamp,
              },
              history: [
                ...order.history,
                {
                  id: `hist-${order.id}-${nextStatus}-${Date.now()}`,
                  status: nextStatus,
                  updatedAt: nextTimestamp,
                  updatedBy: actor,
                  note: meta?.note,
                },
              ],
            }
          })
        )
      }

      if (actor !== "owner") {
        if (!import.meta.env.DEV) return
        applyLocalTransition()
        return
      }

      try {
        const updated = await orderTransitionMutation.mutateAsync({
          orderId,
          nextStatus: nextStatus as "Accepted" | "Rejected" | "Preparing" | "ReadyForPickup",
          actor: "owner",
          note: meta?.note,
        })
        const mapped = mapOwnerOrder(updated)
        setOrders((current) =>
          current.map((order) => (order.id === orderId ? mapped : order))
        )
        queryClient.invalidateQueries({ queryKey: ["owner", "orders"] })
        toast.success(`Order marked as ${orderStatusLabels[nextStatus]}.`)
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unable to update the order."
        toast.error("Update failed", { description: message })
      }
    },
    [orderTransitionMutation, setOrders]
  )

  const handleSaveKitchenNote = React.useCallback(
    (orderId: string, note: string) => {
      setOrders((current) =>
        current.map((order) =>
          order.id === orderId
            ? {
                ...order,
                kitchenNote: note,
              }
            : order
        )
      )
      toast.success("Kitchen note saved", {
        description: "The updated instruction is now attached to the order.",
      })
    },
    [setOrders]
  )

  const handleConfirmReject = React.useCallback(() => {
    if (!rejectingOrder) return
    handleUpdateStatus(rejectingOrder.id, "Rejected", {
      updatedBy: "owner",
      note: `${rejectionReason}${rejectionNote ? ` - ${rejectionNote.trim()}` : ""}`,
    })
    setRejectingOrder(null)
    setRejectionReason("Kitchen busy")
    setRejectionNote("")
  }, [handleUpdateStatus, rejectingOrder, rejectionNote, rejectionReason])

  const handleExportHistory = React.useCallback(() => {
    const csvRows = [
      ["Order Number", "Customer", "Status", "Payment", "Total", "Placed At"].join(","),
      ...filteredOrders.map((order) =>
        [
          order.orderNumber,
          `"${order.customer.name}"`,
          orderStatusLabels[order.currentStatus],
          getPaymentMethodLabel(order.paymentMethod),
          order.total,
          order.timestamps.placedAt,
        ].join(",")
      ),
    ]

    const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `foodbela-order-history-${Date.now()}.csv`
    link.click()
    window.URL.revokeObjectURL(url)
  }, [filteredOrders])

  if (combinedLoading) {
    return <OrdersSkeleton />
  }

  return (
    <div className="space-y-4 px-4 lg:px-6">
      <OrderDetailsDialog
        order={viewingOrder}
        open={!!viewingOrder}
        onOpenChange={(open) => {
          if (!open) {
            setViewingOrder(null)
            if (searchParams.get("order") || searchParams.get("orderId")) {
              setSearchParams((current) => {
                const next = new URLSearchParams(current)
                next.delete("order")
                next.delete("orderId")
                return next
              })
            }
          }
        }}
        onUpdateStatus={handleUpdateStatus}
        onReject={setRejectingOrder}
        onSaveKitchenNote={handleSaveKitchenNote}
      />

      <Dialog
        open={!!rejectingOrder}
        onOpenChange={(open) => {
          if (!open) {
            setRejectingOrder(null)
            setRejectionReason("Kitchen busy")
            setRejectionNote("")
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Reject Order</DialogTitle>
            <DialogDescription>
              Select a reason before rejecting {rejectingOrder?.orderNumber}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Select value={rejectionReason} onValueChange={setRejectionReason}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select a reason" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Kitchen busy">Kitchen busy</SelectItem>
                <SelectItem value="Item unavailable">Item unavailable</SelectItem>
                <SelectItem value="Closing soon">Closing soon</SelectItem>
                <SelectItem value="Capacity issue">Capacity issue</SelectItem>
              </SelectContent>
            </Select>
            <Textarea
              value={rejectionNote}
              onChange={(event) => setRejectionNote(event.target.value)}
              placeholder="Optional internal note"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectingOrder(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleConfirmReject}>
              <XCircle className="size-4" />
              Reject Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as OrderTab)}>
        <div className="rounded-2xl border bg-card p-4 shadow-sm">
          <TabsList className="w-full justify-start lg:w-fit">
            <TabsTrigger value="live">
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500">
                <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500 opacity-75" />
              </span>
              Live Orders
              <span className="ml-1 text-xs text-muted-foreground">{liveCount}</span>
            </TabsTrigger>
            <TabsTrigger value="history">
              Order History
              <span className="ml-1 text-xs text-muted-foreground">{historyCount}</span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="live" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            {liveSummaryCards.map((card) => {
              const tone = getSummaryCardTone(card.tone)
              return (
                <Card
                  key={card.title}
                  className={`rounded-2xl shadow-sm ${tone.card}`}
                >
                  <CardHeader className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        {card.title}
                      </CardTitle>
                      <div
                        className={`inline-flex size-10 items-center justify-center rounded-xl ${tone.iconWrap}`}
                      >
                        <card.icon className="size-5" />
                      </div>
                    </div>
                    <CardContent className="p-0">
                      <div
                        className={`text-3xl font-semibold tracking-tight ${tone.value}`}
                      >
                        {card.value}
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground">
                        {card.hint}
                      </div>
                    </CardContent>
                  </CardHeader>
                </Card>
              )
            })}
          </div>

          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="flex flex-col gap-4">
              <div className="flex flex-1 flex-col gap-3 2xl:flex-row 2xl:flex-wrap">
                <div className="relative w-full lg:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search by order ID or customer"
                    className="pl-9"
                  />
                </div>

                <Select
                  value={selectedStatus}
                  onValueChange={(value) => setSelectedStatus(value as "all" | OrderStatus)}
                >
                  <SelectTrigger className="w-full lg:w-48">
                    <SelectValue placeholder="Filter status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    {visibleStatuses.map((status) => (
                      <SelectItem key={status} value={status}>
                        {orderStatusLabels[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={paymentFilter}
                  onValueChange={(value) => setPaymentFilter(value as PaymentFilter)}
                >
                  <SelectTrigger className="w-full lg:w-44">
                    <SelectValue placeholder="Payment" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Payments</SelectItem>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Bkash">Bkash</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={sortBy}
                  onValueChange={(value) => setSortBy(value as SortKey)}
                >
                  <SelectTrigger className="w-full lg:w-44">
                    <SelectValue placeholder="Sort orders" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="latest">Latest First</SelectItem>
                    <SelectItem value="oldest">Oldest First</SelectItem>
                    <SelectItem value="highestValue">Highest Value</SelectItem>
                  </SelectContent>
                </Select>

                <Button
                  variant={showUrgentOnly ? "default" : "outline"}
                  onClick={() => setShowUrgentOnly((current) => !current)}
                >
                  <Filter className="size-4" />
                  Urgent Only
                </Button>

                <Button
                  variant="outline"
                  onClick={resetLiveFilters}
                  disabled={liveResetDisabled}
                >
                  <RotateCcw className="size-4" />
                  Reset
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <div className="text-sm text-muted-foreground">
                  {filteredOrders.length} active orders
                </div>
              </div>
            </div>
          </div>

          <OrdersTable
            orders={paginatedOrders}
            emptyTitle="No live orders right now"
            emptyDescription="New, accepted, and in-progress orders will appear here."
            onView={setViewingOrder}
            onUpdateStatus={handleUpdateStatus}
            onReject={setRejectingOrder}
          />
        </TabsContent>

        <TabsContent value="history" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {historySummaryCards.map((card) => {
              const tone = getSummaryCardTone(card.tone)
              return (
                <Card
                  key={card.title}
                  className={`rounded-2xl shadow-sm ${tone.card}`}
                >
                  <CardHeader className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        {card.title}
                      </CardTitle>
                      <div
                        className={`inline-flex size-10 items-center justify-center rounded-xl ${tone.iconWrap}`}
                      >
                        <card.icon className="size-5" />
                      </div>
                    </div>
                    <CardContent className="p-0">
                      <div
                        className={`text-3xl font-semibold tracking-tight ${tone.value}`}
                      >
                        {card.value}
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground">
                        {card.hint}
                      </div>
                    </CardContent>
                  </CardHeader>
                </Card>
              )
            })}
          </div>

          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="flex flex-col gap-4">
              <div className="flex flex-1 flex-col gap-3 lg:flex-row lg:flex-wrap">
                <div className="relative w-full lg:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search by order ID or customer"
                    className="pl-9"
                  />
                </div>

                <Select
                  value={selectedStatus}
                  onValueChange={(value) => setSelectedStatus(value as "all" | OrderStatus)}
                >
                  <SelectTrigger className="w-full lg:w-48">
                    <SelectValue placeholder="Filter status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    {visibleStatuses.map((status) => (
                      <SelectItem key={status} value={status}>
                        {orderStatusLabels[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={paymentFilter}
                  onValueChange={(value) => setPaymentFilter(value as PaymentFilter)}
                >
                  <SelectTrigger className="w-full lg:w-44">
                    <SelectValue placeholder="Payment" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Payments</SelectItem>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Bkash">Bkash</SelectItem>
                  </SelectContent>
                </Select>

                <OrderDateFilter
                  value={historyDateFilter}
                  onChange={setHistoryDateFilter}
                />

                <Select
                  value={sortBy}
                  onValueChange={(value) => setSortBy(value as SortKey)}
                >
                  <SelectTrigger className="w-full lg:w-44">
                    <SelectValue placeholder="Sort orders" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="latest">Latest First</SelectItem>
                    <SelectItem value="oldest">Oldest First</SelectItem>
                    <SelectItem value="highestValue">Highest Value</SelectItem>
                  </SelectContent>
                </Select>

                <Button
                  variant="outline"
                  onClick={resetHistoryFilters}
                  disabled={historyResetDisabled}
                >
                  <RotateCcw className="size-4" />
                  Reset
                </Button>
              </div>

              <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-muted-foreground">
                  {filteredOrders.length} history orders
                </div>
                <Button
                  variant="outline"
                  onClick={handleExportHistory}
                  className="w-full sm:w-auto"
                >
                  <Download className="size-4" />
                  Export CSV
                </Button>
              </div>
            </div>
          </div>

          <OrdersTable
            orders={paginatedOrders}
            emptyTitle="No order history yet"
            emptyDescription="Delivered, rejected, and cancelled orders will appear here."
            onView={setViewingOrder}
            onUpdateStatus={handleUpdateStatus}
            onReject={setRejectingOrder}
          />
        </TabsContent>
      </Tabs>

      <div className="flex flex-col gap-4 rounded-2xl border bg-card px-4 py-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="text-sm text-muted-foreground">
          Showing {paginatedOrders.length} of {filteredOrders.length} order(s)
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Select
            value={`${pageSize}`}
            onValueChange={(value) => setPageSize(Number(value))}
          >
            <SelectTrigger className="w-full sm:w-32">
              <SelectValue placeholder="Rows" />
            </SelectTrigger>
            <SelectContent side="top">
              {pageSizeOptions.map((size) => (
                <SelectItem key={size} value={`${size}`}>
                  {size} / page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="text-sm font-medium">
            Page {safePageIndex + 1} of {pageCount}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => setPageIndex((current) => Math.max(0, current - 1))}
              disabled={safePageIndex === 0}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() =>
                setPageIndex((current) => Math.min(pageCount - 1, current + 1))
              }
              disabled={safePageIndex >= pageCount - 1}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
