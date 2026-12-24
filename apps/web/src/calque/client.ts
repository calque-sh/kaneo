import { createSyncClient, type SyncClient } from "@calque/client";
import { afterWrite } from "@kaneo/libs";
import { type CalqueCollections, schema } from "./calque.generated";

const endpoint = import.meta.env.VITE_CALQUE_URL as string | undefined;
const api = import.meta.env.VITE_API_URL as string;

export const calqueIsOn = Boolean(endpoint);

let open:
  | { workspaceId: string; client: SyncClient<CalqueCollections> }
  | undefined;

// Kaneo re-reads after each write, and the rows it reads must hold that write.
if (calqueIsOn)
  afterWrite.wait = async () => {
    await open?.client
      .catchUp({ signal: AbortSignal.timeout(3_000) })
      .catch(() => undefined);
  };

/** The client that holds this workspace. A tab holds one workspace. */
export function workspaceClient(workspaceId: string) {
  if (open?.workspaceId === workspaceId) return open.client;
  void open?.client.close();
  const client = createSyncClient({
    endpoint: endpoint as string,
    schema,
    auth: async () => {
      const response = await fetch(`${api}/api/calque/grant/${workspaceId}`, {
        credentials: "include",
      });
      if (!response.ok) throw new Error(`grant: ${response.status}`);
      return (await response.json()) as { bearerToken: string };
    },
  });
  open = { workspaceId, client };
  return client;
}

/** The workspace in the page's address, which every board lives under. */
export function currentWorkspaceId() {
  return /\/workspace\/([^/]+)/.exec(window.location.pathname)?.[1];
}
