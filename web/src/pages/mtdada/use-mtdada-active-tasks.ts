import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { listGenerationTasks, subscribeGenerationTasks, type GenerationTask } from "@/services/api/task-center";

export function useMtdadaActiveTasks(projectId: string, enabled: boolean) {
    const queryClient = useQueryClient();
    const query = useQuery<GenerationTask[]>({
        queryKey: ["mtdada-active-tasks", projectId],
        queryFn: ({ signal }) => listGenerationTasks(5, { projectId, activeOnly: true }, undefined, signal),
        enabled: enabled && Boolean(projectId),
        // Shared task observers provide live updates. Lists only discover missed/new tasks.
        refetchInterval: 10_000,
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
    });

    const taskIds = JSON.stringify((query.data || []).map((task) => task.id).sort());
    useEffect(() => {
        if (!enabled || !projectId) return;
        return subscribeGenerationTasks(JSON.parse(taskIds) as string[], (task) => {
            if (task.projectId !== projectId) return;
            queryClient.setQueryData<GenerationTask[]>(["mtdada-active-tasks", projectId], (current) => {
                if (!current) return current;
                const previous = current.find((item) => item.id === task.id);
                if (!previous || previous.updatedAt > task.updatedAt) return current;
                if (task.status !== "queued" && task.status !== "running") return current.filter((item) => item.id !== task.id);
                return current.map((item) => item.id === task.id ? task : item);
            });
        });
    }, [enabled, projectId, queryClient, taskIds]);

    useEffect(() => {
        if (!enabled || !projectId) return;
        const handleTaskChanged = (event: Event) => {
            const task = (event as CustomEvent<{ task?: GenerationTask }>).detail?.task;
            if (task?.projectId === projectId) void query.refetch();
        };
        window.addEventListener("mtdada:task-created", handleTaskChanged);
        window.addEventListener("mtdada:task-cancelled", handleTaskChanged);
        return () => {
            window.removeEventListener("mtdada:task-created", handleTaskChanged);
            window.removeEventListener("mtdada:task-cancelled", handleTaskChanged);
        };
    }, [enabled, projectId, query.refetch]);

    return {
        tasks: query.data || [],
        loading: query.isLoading,
        refreshing: query.isFetching,
        refetch: query.refetch,
    };
}
