import type { Server as HttpServer } from "node:http"
import { Server } from "socket.io"

import { env } from "./env"
import { logger } from "./logger"

let ioInstance: Server | null = null

export function createSocketServer(server: HttpServer) {
  const io = new Server(server, {
    cors: {
      origin: [env.CLIENT_ORIGIN, env.ADMIN_PANEL_ORIGIN],
      credentials: true
    }
  })

  io.on("connection", (socket) => {
    socket.on("owner:join", (ownerId: string) => {
      if (ownerId) socket.join(`owner:${ownerId}`)
    })

    socket.on("restaurant:join", (restaurantId: string) => {
      if (restaurantId) socket.join(`restaurant:${restaurantId}`)
    })
  })

  ioInstance = io

  return io
}

export function emitSocketEvent(channel: string, eventName: string, payload: unknown) {
  if (!ioInstance) {
    logger.warn(
      {
        channel,
        eventName
      },
      "Socket server not initialized. Event emission skipped."
    )
    return
  }

  ioInstance.to(channel).emit(eventName, payload)
}
