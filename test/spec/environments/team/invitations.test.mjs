import assert from "node:assert/strict"
import test from "node:test"
import { invitations } from "./invitations.mjs"

test("withdraw a pending invitation", () => {
  const invite = invitations.create("1")
  invitations.withdraw(invite)
  assert.equal(invite.status, "withdrawn")
})
