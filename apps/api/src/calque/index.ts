import { mintGrant } from "@calque/grant";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import { subscribeToEvent } from "../events";
import { apiRouter, type BaseVariables } from "../openapi";
import { listAccessibleProjectIds } from "../project-access/list-accessible-project-ids";
import { requireWorkspacePermission } from "../utils/require-workspace-permission";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import { key, revokeGrants, signed } from "./grants";

subscribeToEvent<{ userId: string }>(
  "project_access.updated",
  async ({ userId }) => revokeGrants(userId),
);

const calque = apiRouter<
  BaseVariables & { workspaceId: string; claims: ReturnType<typeof signed> }
>();

// What the board may hold: the workspace's shared rows and each project the
// member can open, decided by the same rule as every other route.
calque.get(
  "/grant/:workspaceId",
  // Dated before any access is read, the membership included, so a revocation
  // covers a grant that was being made while the access changed.
  async (c, next) => {
    c.set("claims", signed());
    await next();
  },
  workspaceAccess.fromParam("workspaceId"),
  requireWorkspacePermission({ project: ["read"], task: ["read"] }),
  async (c) => {
    if (!key) throw new HTTPException(404, { message: "Calque is off" });
    const workspaceId = c.get("workspaceId");
    const userId = c.get("userId");
    if (!userId) throw new HTTPException(401, { message: "Unauthorized" });
    const claims = c.get("claims");
    const projectIds = await listAccessibleProjectIds(db, workspaceId, userId);
    const bearerToken = mintGrant(
      {
        ...claims,
        subject: userId,
        attributes: { scope: { text: [workspaceId, ...projectIds] } },
        authorizationGeneration: 1,
        expiresAtUnixSeconds: claims.issuedAtUnixSeconds + 900,
      },
      key,
    );
    c.header("Cache-Control", "no-store");
    return c.json({ bearerToken });
  },
);

export default calque;
