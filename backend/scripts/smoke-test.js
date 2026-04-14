const assert = require("node:assert/strict")
const request = require("supertest")

const { createApp } = require("../dist/app.js")

async function run() {
  const app = createApp()
  const response = await request(app).get("/api/v1/health")

  assert.equal(response.status, 200)
  assert.equal(response.body.success, true)

  console.log("health smoke test passed")
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})
