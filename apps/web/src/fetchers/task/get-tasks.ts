import { client } from "@kaneo/libs";
import type { InferResponseType } from "hono/client";
import { readBoard } from "@/calque/board";
import { calqueIsOn, currentWorkspaceId } from "@/calque/client";
import { HttpError } from "@/lib/http-error";
import { loadBoardPages } from "./load-board-pages";

async function getTasks(
  projectId: string,
  signal?: AbortSignal,
  onProgress?: (
    board: InferResponseType<
      (typeof client)["task"]["tasks"][":projectId"]["$get"],
      200
    >["data"],
  ) => void,
) {
  const workspaceId = calqueIsOn ? currentWorkspaceId() : undefined;
  if (workspaceId) {
    const board = await readBoard(workspaceId, projectId);
    if (!board) throw new HttpError(404, "Project not found");
    return board as never;
  }
  return loadBoardPages(
    async (page, relatedPage) => {
      const response = await client.task.tasks[":projectId"].$get(
        {
          param: { projectId },
          query: {
            page: String(page),
            limit: "100",
            ...(relatedPage ? { relatedPage: String(relatedPage) } : {}),
          },
        },
        { init: { signal } },
      );
      if (!response.ok)
        throw new HttpError(response.status, "Failed to fetch tasks");
      return response.json();
    },
    signal,
    onProgress,
  );
}
export default getTasks;
