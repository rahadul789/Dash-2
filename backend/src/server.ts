import http from "node:http"

import { createApp } from "./app"
import { connectDatabase } from "./config/db"
import { env } from "./config/env"
import { logger } from "./config/logger"
import { createSocketServer } from "./config/socket"

async function bootstrap() {
  await connectDatabase()

  const app = createApp()
  const server = http.createServer(app)

  createSocketServer(server)

  server.listen(env.PORT, () => {
    logger.info(`Backend running on port ${env.PORT}`)
  })
}

bootstrap().catch((error) => {
  logger.error(error)
  process.exit(1)
})
