import { eq, inList } from "@calque/client";
import type { ProjectWithTasks } from "@/types/project";
import type Task from "@/types/task";
import type { ColumnRow, TaskRow } from "./calque.generated";
import { workspaceClient } from "./client";

const all = { maxRows: 10_000, maxBytes: 16 * 1024 * 1024 };

function queries(workspaceId: string, projectId: string) {
  const { db } = workspaceClient(workspaceId);
  return {
    project: db.project.query().where(eq("id", projectId)),
    columns: db.column
      .query()
      .where(eq("project_id", projectId))
      .orderBy("position")
      .orderBy("id"),
    tasks: db.task
      .query()
      .where(eq("project_id", projectId))
      .orderBy("position")
      .orderBy("id"),
    labels: db.label.query().where(eq("scope_id", projectId)).orderBy("id"),
    links: db.external_link
      .query()
      .where(eq("scope_id", projectId))
      .orderBy("id"),
    // One row per end in this project. The other end may be in another.
    subtasks: db.task_link
      .query()
      .where(eq("scope_id", projectId))
      .where(eq("relation_type", "subtask"))
      .select("task_is", "task_id", "other_task_id"),
    members: db.member_profile
      .query()
      .where(eq("workspace_id", workspaceId))
      .select("user_id", "name", "image"),
  };
}

type Queries = ReturnType<typeof queries>;
type Rows = {
  [Name in keyof Queries]: Awaited<ReturnType<Queries[Name]["run"]>>;
};

/** The board, from the rows this tab holds. */
export async function readBoard(workspaceId: string, projectId: string) {
  const asked = queries(workspaceId, projectId);
  // One read, so a change never shows in the tasks and not in their labels.
  const [project, columns, tasks, labels, links, subtasks, members] =
    await workspaceClient(workspaceId).runTogether(
      [
        asked.project,
        asked.columns,
        asked.tasks,
        asked.labels,
        asked.links,
        asked.subtasks,
        asked.members,
      ],
      all,
    );
  const rows = { project, columns, tasks, labels, links, subtasks, members };
  return assemble(workspaceId, rows, await linkedTasks(workspaceId, rows));
}

/** The tasks at the other end of this project's subtask links. */
async function linkedTasks(workspaceId: string, rows: Rows) {
  const { db } = workspaceClient(workspaceId);
  const here = new Set(rows.tasks.map((task) => task.id));
  const ids = new Set(
    rows.subtasks
      .map((link) => link.other_task_id)
      .filter((id) => !here.has(id)),
  );
  const tasks = ids.size
    ? await db.task
        .query()
        .where(inList("id", [...ids]))
        .run(all)
    : [];
  const projects = [...new Set(tasks.map((task) => task.project_id))];
  const columns = projects.length
    ? await db.column.query().where(inList("project_id", projects)).run(all)
    : [];
  return { tasks, columns };
}

const instant = (value: string | null) =>
  value === null ? null : new Date(value).toISOString();

function completed(task: TaskRow, columns: readonly ColumnRow[]) {
  if (task.status === "archived") return task.completed_before_archive;
  const matching = columns.filter(
    (column) =>
      column.project_id === task.project_id &&
      column.slug === task.status &&
      (task.column_id === null || column.id === task.column_id),
  );
  return matching.length > 0 && matching.every((column) => column.is_final);
}

function metadata(raw: string | null) {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? value
      : null;
  } catch {
    return null;
  }
}

function group<T, K>(rows: readonly T[], key: (row: T) => K) {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

function assemble(
  workspaceId: string,
  rows: Rows,
  linked: Awaited<ReturnType<typeof linkedTasks>>,
): ProjectWithTasks | undefined {
  const [project] = rows.project;
  if (!project) return undefined;
  const members = new Map(
    rows.members.map((member) => [member.user_id, member]),
  );
  const labels = group(rows.labels, (label) => label.task_id);
  const links = group(rows.links, (link) => link.task_id);
  const byId = new Map(
    [...rows.tasks, ...linked.tasks].map((task) => [task.id, task]),
  );
  const columnsOf = [...rows.columns, ...linked.columns];
  const ends = group(rows.subtasks, (link) => link.task_is);
  const children = group(ends.get("source") ?? [], (link) => link.task_id);
  const parents = group(ends.get("target") ?? [], (link) => link.task_id);
  const byColumn = new Map<string, Task[]>();
  const archivedTasks: Task[] = [];
  const plannedTasks: Task[] = [];

  for (const row of rows.tasks) {
    const assignee = row.assignee_id ? members.get(row.assignee_id) : undefined;
    const own = (children.get(row.id) ?? []).flatMap(
      (link) => byId.get(link.other_task_id) ?? [],
    );
    const task = {
      id: row.id,
      isSubtask: parents.has(row.id),
      title: row.title,
      number: row.number,
      description: row.description,
      descriptionDeferred: false,
      status: row.status,
      priority: row.priority,
      startDate: instant(row.start_date),
      dueDate: instant(row.due_date),
      recurrence: row.recurrence,
      position: row.position,
      createdAt: instant(row.created_at),
      userId: row.assignee_id,
      assigneeName: assignee?.name ?? null,
      assigneeId: assignee?.user_id ?? null,
      assigneeImage: assignee?.image ?? null,
      projectId: row.project_id,
      subtaskCounts: {
        completed: own.filter((child) => completed(child, columnsOf)).length,
        total: own.length,
      },
      subtaskParents: (parents.get(row.id) ?? [])
        .flatMap((link) => byId.get(link.other_task_id) ?? [])
        .map(({ id, title, project_id }) => ({
          id,
          title,
          projectId: project_id,
        }))
        .sort((left, right) => (left.id < right.id ? -1 : 1)),
      labels: (labels.get(row.id) ?? []).map(({ id, name, color }) => ({
        id,
        name,
        color,
      })),
      externalLinks: (links.get(row.id) ?? []).map((link) => ({
        id: link.id,
        taskId: link.task_id,
        integrationId: link.integration_id,
        resourceType: link.resource_type,
        externalId: link.external_id,
        url: link.url,
        title: link.title,
        metadata: metadata(link.metadata),
        createdAt: instant(link.created_at),
        updatedAt: instant(link.updated_at),
      })),
    } as unknown as Task;
    if (row.status === "archived") archivedTasks.push(task);
    else if (row.status === "planned") plannedTasks.push(task);
    else {
      const column = columnOf(row, rows.columns);
      if (!column) continue;
      const tasks = byColumn.get(column.id);
      if (tasks) tasks.push(task);
      else byColumn.set(column.id, [task]);
    }
  }

  return {
    id: project.id,
    name: project.name,
    slug: project.slug,
    icon: project.icon,
    description: project.description,
    descriptionDeferred: false,
    isPublic: project.is_public,
    includeSubtasks: project.include_subtasks,
    workspaceId,
    backgroundVersion: project.background_version,
    columns: rows.columns.map((column) => ({
      id: column.slug,
      columnId: column.id,
      slug: column.slug,
      name: column.name,
      position: column.position,
      icon: column.icon,
      isFinal: column.is_final,
      tasks: byColumn.get(column.id) ?? [],
    })),
    archivedTasks,
    plannedTasks,
  } as ProjectWithTasks;
}

/** The saved column when its slug is still the status, else the first open one. */
function columnOf(task: TaskRow, columns: readonly ColumnRow[]) {
  const matching = columns.filter((column) => column.slug === task.status);
  return (
    matching.find((column) => column.id === task.column_id) ??
    matching.find((column) => !column.is_final) ??
    matching[0]
  );
}

/** Calls `changed` once the board's rows moved. */
export function watchBoard(workspaceId: string, changed: () => void) {
  return workspaceClient(workspaceId).subscribePublications((publication) => {
    if (publication.changedCollections.length > 0) changed();
  });
}
