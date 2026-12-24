import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { shareBoardTasks } from "@/hooks/queries/task/share-board-tasks";
import { readBoard, watchBoard } from "./board";
import { calqueIsOn } from "./client";

/** Puts each change to the project's rows in the cache the board reads. */
export function useLiveBoard(workspaceId: string, projectId: string) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!calqueIsOn || !workspaceId || !projectId) return;
    let closed = false;
    let reading = false;
    let again = false;
    const refresh = async () => {
      again = true;
      if (reading) return;
      reading = true;
      while (again && !closed) {
        again = false;
        const board = await readBoard(workspaceId, projectId).catch(
          () => undefined,
        );
        // A write in flight shows its own rows; its end reads them again.
        if (board && !closed && queryClient.isMutating() === 0)
          queryClient.setQueryData(["tasks", projectId], (previous: unknown) =>
            shareBoardTasks(previous, board),
          );
      }
      reading = false;
    };
    const stopMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && queryClient.isMutating() === 0)
        void refresh();
    });
    const stopRows = watchBoard(workspaceId, () => void refresh());
    return () => {
      closed = true;
      stopRows();
      stopMutations();
    };
  }, [workspaceId, projectId, queryClient]);
}
