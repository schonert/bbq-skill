export const invitations = {
  create(id) {
    return { id, status: "pending" }
  },
  withdraw(invitation) {
    invitation.status = "withdrawn"
  }
}
