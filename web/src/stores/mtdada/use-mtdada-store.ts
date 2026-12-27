import { create } from "zustand";
import { persist, type PersistStorage, type StorageValue } from "zustand/middleware";

import { nanoid } from "nanoid";
import { migrateMtdadaNodeModel } from "@/lib/mtdada/migrate-mtdada-node-model";
import { sameMtdadaContent } from "@/lib/mtdada/mtdada-content";
import { mtdadaAppearanceForPreset, DEFAULT_MTDADA_BACKGROUND_MODE, NEW_MTDADA_BACKGROUND_MODE, normalizeMtdadaAppearance, readMtdadaAppearanceDefault, type MtdadaAppearance } from "@/lib/mtdada/mtdada-appearance";
import { parseMtdadaStorageDocument, rebaseMtdadaProjects, serializeMtdadaStorageDocument, type MtdadaStorageDocument } from "@/lib/mtdada/mtdada-storage-revision";
import { localForageStorageForScope } from "@/lib/localforage-storage";
import { getActiveUserScope } from "@/lib/user-scope";
import { DEFAULT_MTDADA_COLOR_THEME, type MtdadaBackgroundMode } from "@/lib/mtdada-theme";
import type { MtdadaStarterMode } from "@/lib/mtdada/mtdada-starter";
import type { MtdadaAssistantSession, MtdadaConnection, MtdadaNodeData, ViewportTransform } from "@/types/mtdada";
import type { PrevisScene } from "@/types/previs";
import type { TimelineProject } from "@/types/timeline";
import { useSyncProgressStore, type SyncProjectProgress } from "@/stores/use-sync-progress-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { recordDiagnosticEvent } from "@/services/diagnostics/client-diagnostics";

export type MtdadaProject = {
    id: string;
    revision?: number;
    remoteContentHash?: string;
    projectId?: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    nodes: MtdadaNodeData[];
    connections: MtdadaConnection[];
    chatSessions: MtdadaAssistantSession[];
    activeChatId: string | null;
    starterMode?: MtdadaStarterMode;
    appearance?: MtdadaAppearance;
    backgroundMode: MtdadaBackgroundMode;
    showImageInfo: boolean;
    viewport: ViewportTransform;
    previsScenes: PrevisScene[];
    timeline?: TimelineProject;
};

type MtdadaStore = {
    hydrated: boolean;
    projects: MtdadaProject[];
    drafts: Record<string, { scope: string; project: MtdadaProject }>;
    createDraftProject: (title?: string, id?: string) => string;
    getDraftProject: (id: string) => MtdadaProject | null;
    materializeDraft: (id: string) => void;
    createProject: (title?: string, projectId?: string) => string;
    importProject: (project: Partial<MtdadaProject>) => string;
    openProject: (id: string) => MtdadaProject | null;
    renameProject: (id: string, title: string) => void;
    deleteProjects: (ids: string[]) => void;
    replaceProjects: (projects: MtdadaProject[]) => void;
    updateProject: (
        id: string,
        patch: Partial<Pick<MtdadaProject, "projectId" | "nodes" | "connections" | "chatSessions" | "activeChatId" | "starterMode" | "appearance" | "backgroundMode" | "showImageInfo" | "viewport" | "previsScenes" | "timeline">>,
    ) => void;
};

const initialViewport: ViewportTransform = { x: 0, y: 0, k: 1 };
export const MTDADA_STORE_KEY = "mtdada:board_store";

/** Upload placeholders and empty assistant sessions are UI state, not saved work. */
function hasDraftContent(project: MtdadaProject) {
    return project.nodes.some((node) => !node.metadata?.fileUpload) || project.connections.length > 0 || project.chatSessions.some((session) => session.messages.length > 0) || project.previsScenes.length > 0 || Boolean(project.timeline?.clips.length);
}

function emptyMtdadaProject(id: string, title: string, projectId?: string): MtdadaProject {
    const now = new Date().toISOString();
    const appearanceDefault = readMtdadaAppearanceDefault();
    return {
        id,
        revision: 0,
        projectId,
        title,
        createdAt: now,
        updatedAt: now,
        nodes: [],
        connections: [],
        chatSessions: [],
        activeChatId: null,
        appearance: appearanceDefault?.appearance ?? mtdadaAppearanceForPreset(useThemeStore.getState().theme),
        backgroundMode: appearanceDefault?.backgroundMode || NEW_MTDADA_BACKGROUND_MODE,
        showImageInfo: false,
        viewport: initialViewport,
        previsScenes: [],
    };
}

// Only navigation intent survives a refresh in browser history; mtdada data stays
// out of persistence until content or an explicit save materializes this ID.
export function mtdadaDraftNavigationState(id: string) {
    const project = useMtdadaStore.getState().getDraftProject(id);
    return project ? { mtdadaDraft: { id, title: project.title, scope: getActiveUserScope() } } : undefined;
}
type PersistedMtdadaState = Pick<MtdadaStore, "projects">;
type QueuedMtdadaPersist = {
    name: string;
    scope: string;
    baseProjects: MtdadaProject[];
    baseRevision: number;
    state: PersistedMtdadaState;
    token: number;
    journal?: MtdadaPersistenceJournal;
};

type ObservedMtdadaPersist = {
    projects: MtdadaProject[];
    revision: number;
    savedAt?: string;
};

type MtdadaPersistenceJournal = {
    version: 1;
    name: string;
    scope: string;
    writerId: string;
    token: number;
    savedAt: string;
    baseRevision: number;
    baseProjects: MtdadaProject[];
    projects: MtdadaProject[];
};

const MTDADA_PERSISTENCE_JOURNAL_KEY = "mtdada:board_store_journal";
const MTDADA_JOURNAL_MAX_BYTES = 450_000;
const mtdadaJournalWriterId = `tab-${nanoid(10)}`;

function mtdadaPersistenceJournalKey(scope: string, writerId = mtdadaJournalWriterId) {
    return `${MTDADA_PERSISTENCE_JOURNAL_KEY}:user:${encodeURIComponent(scope)}:${writerId}`;
}

function createMtdadaPersistenceJournal(scope: string, name: string, previous: MtdadaProject[], next: MtdadaProject[], token: number, baseRevision: number): MtdadaPersistenceJournal {
    const before = new Map(previous.map((project) => [project.id, project]));
    const after = new Map(next.map((project) => [project.id, project]));
    const changed = new Set([...before.keys(), ...after.keys()].filter((id) => before.get(id) !== after.get(id)));
    return {
        version: 1,
        name,
        scope,
        writerId: mtdadaJournalWriterId,
        token,
        savedAt: new Date().toISOString(),
        baseRevision,
        baseProjects: previous.filter((project) => changed.has(project.id)),
        projects: next.filter((project) => changed.has(project.id)),
    };
}

function readMtdadaPersistenceJournals(scope: string): MtdadaPersistenceJournal[] {
    try {
        if (typeof window === "undefined") return [];
        const storage = window.localStorage;
        if (!storage) return [];
        const prefix = mtdadaPersistenceJournalKey(scope, "");
        const keys = new Set([mtdadaPersistenceJournalKey(scope)]);
        for (let index = 0; index < storage.length; index += 1) {
            const key = storage.key(index);
            if (key?.startsWith(prefix)) keys.add(key);
        }
        return [...keys].flatMap((key) => {
            const raw = storage.getItem(key);
            if (!raw) return [];
            try {
                const journal = JSON.parse(raw) as MtdadaPersistenceJournal;
                return journal.version === 1 &&
                    journal.scope === scope &&
                    journal.name &&
                    typeof journal.writerId === "string" &&
                    key === mtdadaPersistenceJournalKey(scope, journal.writerId) &&
                    Number.isSafeInteger(journal.token) &&
                    Array.isArray(journal.projects) &&
                    Array.isArray(journal.baseProjects)
                    ? [journal]
                    : [];
            } catch {
                return [];
            }
        });
    } catch {
        return [];
    }
}

function writeMtdadaPersistenceJournal(journal: MtdadaPersistenceJournal) {
    try {
        if (typeof window === "undefined" || !window.localStorage) return false;
        const serialized = JSON.stringify(journal);
        // Large media stays in IndexedDB. Oversized recovery records trigger an
        // immediate full save and remain visibly pending until that write succeeds.
        if (new TextEncoder().encode(serialized).byteLength > MTDADA_JOURNAL_MAX_BYTES) return false;
        window.localStorage.setItem(mtdadaPersistenceJournalKey(journal.scope, journal.writerId), serialized);
        return true;
    } catch {
        return false;
    }
}

function clearMtdadaPersistenceJournal(scope: string, token: number, writerId = mtdadaJournalWriterId) {
    try {
        if (typeof window === "undefined") return;
        const key = mtdadaPersistenceJournalKey(scope, writerId);
        const raw = window.localStorage?.getItem(key);
        // A previous save must never clear edits made while IndexedDB was writing.
        if (raw && (JSON.parse(raw) as MtdadaPersistenceJournal).token <= token) window.localStorage.removeItem(key);
    } catch {
        /* The durable receipt makes a leftover journal safe to replay. */
    }
}

function applyMtdadaPersistenceJournal(document: MtdadaStorageDocument, journal: MtdadaPersistenceJournal) {
    if ((document.journalTokens?.[journal.writerId] ?? -1) >= journal.token) return { document, conflicts: [] };
    return rebaseMtdadaProjects({ document, baseProjects: journal.baseProjects, localProjects: journal.projects, baseRevision: journal.baseRevision });
}

async function preserveLocalRebaseConflicts(scope: string, projects: MtdadaProject[], conflicts: ReturnType<typeof rebaseMtdadaProjects>["conflicts"]) {
    if (!conflicts.length || getActiveUserScope() !== scope) return;
    const ids = new Set(conflicts.map((conflict) => conflict.projectId || conflict.id));
    for (const project of projects.filter((item) => ids.has(item.id))) {
        useSyncProgressStore.getState().setProjectProgress(project.id, {
            phase: "pending",
            pendingChanges: 1,
            errorKind: "conflict",
            message: "其他标签页也修改了此画布，未确认操作会按字段重放",
        });
    }
}

function setMtdadaLocalPersistenceProgress(projects: MtdadaProject[], patch: Partial<SyncProjectProgress>) {
    const progress = useSyncProgressStore.getState();
    for (const project of projects) {
        const current = progress.syncingProjects[project.id];
        progress.setProjectProgress(project.id, { projectId: project.id, ...(current ? {} : { phase: "local" as const }), ...patch });
    }
}

function markMtdadaLocalPersistencePending(projects: MtdadaProject[], error?: string) {
    setMtdadaLocalPersistenceProgress(projects, {
        localPhase: error ? "error" : "pending",
        localError: error,
        errorKind: error ? "local" : undefined,
        pendingWrites: 1,
    });
}

function markMtdadaLocalPersistenceSaved(projects: MtdadaProject[], savedAt: string) {
    setMtdadaLocalPersistenceProgress(projects, { localPhase: "saved", localSavedAt: savedAt, localError: undefined, errorKind: undefined, pendingWrites: 0 });
}

function recordMtdadaNodePersistenceCounts(before: MtdadaProject[], after: MtdadaProject[]) {
    const beforeById = new Map(before.map((project) => [project.id, project]));
    const afterById = new Map(after.map((project) => [project.id, project]));
    for (const id of new Set([...beforeById.keys(), ...afterById.keys()])) {
        const nodesBefore = beforeById.get(id)?.nodes.length || 0;
        const nodesAfter = afterById.get(id)?.nodes.length || 0;
        if (nodesBefore === nodesAfter) continue;
        recordDiagnosticEvent({
            level: nodesAfter < nodesBefore ? "error" : "info",
            category: "action",
            code: nodesAfter < nodesBefore ? "mtdada.persistence.nodes_decreased" : "mtdada.persistence.nodes_changed",
            message: nodesAfter < nodesBefore ? "画布持久化后节点数量减少" : "画布持久化后节点数量变化",
            projectId: id,
            nodes_before: nodesBefore,
            nodes_after: nodesAfter,
        });
    }
}

let suppressMtdadaStorePersistence = 0;
const mtdadaMemoryStates = new Map<string, PersistedMtdadaState>();
const observedMtdadaPersists = new Map<string, ObservedMtdadaPersist>();
const queuedMtdadaPersists = new Map<string, QueuedMtdadaPersist>();
const mtdadaSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const mtdadaPersistTokens = new Map<string, number>();
type MtdadaGenerationPersistenceAttempt = {
    previousNodes?: MtdadaNodeData[];
    nodes?: MtdadaNodeData[];
    previousChatSessions?: MtdadaAssistantSession[];
    chatSessions?: MtdadaAssistantSession[];
};
const pendingMtdadaGenerationAttempts = new Map<string, Map<string, MtdadaGenerationPersistenceAttempt>>();

type AsyncMtdadaStorageLock = {
    request<T>(name: string, callback: () => Promise<T>): Promise<T>;
};

type MtdadaStorageLockOptions = {
    requireCrossRealmLock?: boolean;
};

const MTDADA_STORAGE_LOCK_PREFIX = "mtdada:board-generation-storage-lock:";
const mtdadaStorageTails = new Map<string, Promise<void>>();

let warnedMissingMtdadaStorageLock = false;

function warnMissingCrossRealmMtdadaStorageLock() {
    if (warnedMissingMtdadaStorageLock) return;
    if (typeof window === "undefined" || typeof document === "undefined") return;
    warnedMissingMtdadaStorageLock = true;
    console.warn("当前页面非安全上下文，画布生成持久化已降级为单标签互斥；多标签同时保存可能冲突。建议改用 HTTPS 或 localhost。");
}

function runWithBrowserMtdadaStorageLock<T>(scope: string, operation: () => Promise<T>, options: MtdadaStorageLockOptions) {
    const locks = typeof window !== "undefined" && typeof navigator !== "undefined" ? (navigator.locks as AsyncMtdadaStorageLock | undefined) : undefined;
    const lockName = `${MTDADA_STORAGE_LOCK_PREFIX}${scope}`;
    if (locks) return locks.request(lockName, operation);
    // 外层 withMtdadaStorePersistenceLock 已有进程内串行；无 Web Locks 时允许单标签继续。
    if (options.requireCrossRealmLock && typeof window !== "undefined" && typeof document !== "undefined") {
        warnMissingCrossRealmMtdadaStorageLock();
    }
    return operation();
}

/**
 * 串行化同一用户作用域的画布持久化，并在一次失败后允许队列继续前进。
 *
 * `pending` 必须把当前写入的真实结果返回给调用方；只有前一个 tail 的失败被
 * 转换成已处理的 void，才不会让一次旧失败永久毒化后续保存队列。
 */
export function withMtdadaStorePersistenceLock<T>(scope: string, operation: () => Promise<T>, options: MtdadaStorageLockOptions = {}): Promise<T> {
    const previous = mtdadaStorageTails.get(scope) ?? Promise.resolve();
    const pending = previous
        .then(
            () => undefined,
            () => undefined,
        )
        .then(() => runWithBrowserMtdadaStorageLock(scope, operation, options));
    const tail = pending.then(
        () => undefined,
        () => undefined,
    );
    mtdadaStorageTails.set(scope, tail);
    void tail.finally(() => {
        if (mtdadaStorageTails.get(scope) === tail) mtdadaStorageTails.delete(scope);
    });
    return pending;
}

function clearMtdadaSaveTimer(scope: string) {
    const timer = mtdadaSaveTimers.get(scope);
    if (!timer) return;
    clearTimeout(timer);
    mtdadaSaveTimers.delete(scope);
}

export function mtdadaStoreStorageRevision(scope: string) {
    return observedMtdadaPersists.get(scope)?.revision ?? 0;
}

export function recordMtdadaStorageDocument(scope: string, document: MtdadaStorageDocument) {
    const savedAt = document.savedAt || new Date().toISOString();
    observedMtdadaPersists.set(scope, {
        projects: document.state.projects,
        revision: document.storageRevision,
        savedAt,
    });
    if (getActiveUserScope() !== scope) return;
    const queued = queuedMtdadaPersists.get(scope);
    if (queued || failedMtdadaJournalRecoveries.has(scope)) {
        if (failedMtdadaJournalRecoveries.has(scope)) return;
        markMtdadaLocalPersistencePending(queued!.state.projects);
    } else {
        markMtdadaLocalPersistenceSaved(document.state.projects, savedAt);
    }
}

export async function commitPendingMtdadaStorePersistenceLocked(scope: string) {
    const storage = localForageStorageForScope(scope);
    let committed: MtdadaStorageDocument | null = null;

    while (true) {
        const queued = queuedMtdadaPersists.get(scope);
        if (!queued) return committed;

        const durable = parseMtdadaStorageDocument(await storage.getItem(queued.name), queued.baseProjects);
        const rebased = rebaseMtdadaProjects({
            document: durable,
            baseProjects: queued.baseProjects,
            localProjects: queued.state.projects,
            baseRevision: queued.baseRevision,
        });
        await preserveLocalRebaseConflicts(scope, queued.state.projects, rebased.conflicts);
        const savedAt = new Date().toISOString();
        const savedDocument = { ...rebased.document, savedAt, journalTokens: { ...durable.journalTokens, [mtdadaJournalWriterId]: queued.token } };
        await storage.setItem(queued.name, serializeMtdadaStorageDocument(savedDocument));
        committed = savedDocument;
        clearMtdadaPersistenceJournal(scope, queued.token);
        recordMtdadaNodePersistenceCounts(durable.state.projects, savedDocument.state.projects);
        recordMtdadaNodePersistenceCounts(queued.state.projects, savedDocument.state.projects);

        const latest = queuedMtdadaPersists.get(scope);
        if (!latest || latest.token === queued.token) {
            if (latest?.token === queued.token) queuedMtdadaPersists.delete(scope);
            recordMtdadaStorageDocument(scope, savedDocument);
            return committed;
        }

        latest.baseProjects = queued.state.projects;
        latest.baseRevision = savedDocument.storageRevision;
        recordMtdadaStorageDocument(scope, savedDocument);
    }
}

async function writeQueuedMtdadaPersist(scope: string, _token: number) {
    try {
        await withMtdadaStorePersistenceLock(scope, () => commitPendingMtdadaStorePersistenceLocked(scope));
    } catch (error) {
        const queued = queuedMtdadaPersists.get(scope);
        if (queued) markMtdadaLocalPersistencePending(queued.state.projects, error instanceof Error ? error.message : "本地画布保存失败");
        throw error;
    }
}

export function pendingMtdadaStorePersistence(scope: string) {
    const queued = queuedMtdadaPersists.get(scope);
    return queued ? { projects: queued.state.projects, token: queued.token } : null;
}

export function rebasePendingMtdadaStorePersistenceAfterGenerationCommitLocked(scope: string, committed: MtdadaStorageDocument) {
    const queued = queuedMtdadaPersists.get(scope);
    if (!queued) return;
    const latestMemory = mtdadaMemoryStates.get(scope)?.projects ?? queued.state.projects;
    // Dedicated commit 已确认 generation stamp；用同 scope 最新内存重新投影队列，避免同节点普通编辑被旧 durable 快照替换。
    queued.baseProjects = committed.state.projects;
    queued.baseRevision = committed.storageRevision;
    queued.state = ordinaryMtdadaPersistenceState(scope, { projects: latestMemory }, committed.state.projects);
}

export function withMtdadaStorePersistenceSuppressed<T>(operation: () => T) {
    suppressMtdadaStorePersistence += 1;
    try {
        return operation();
    } finally {
        suppressMtdadaStorePersistence -= 1;
    }
}

export function registerMtdadaGenerationPersistenceAttempt(scope: string, projectId: string, effectKey: string, attempt: MtdadaGenerationPersistenceAttempt) {
    const projectKey = `${scope}\0${projectId}`;
    const attempts = pendingMtdadaGenerationAttempts.get(projectKey) ?? new Map<string, MtdadaGenerationPersistenceAttempt>();
    attempts.set(effectKey, attempt);
    pendingMtdadaGenerationAttempts.set(projectKey, attempts);
    const queued = queuedMtdadaPersists.get(scope);
    if (queued) {
        const latestMemory = mtdadaMemoryStates.get(scope)?.projects ?? queued.state.projects;
        const durableProjects = observedMtdadaPersists.get(scope)?.projects ?? queued.baseProjects;
        queued.state = ordinaryMtdadaPersistenceState(scope, { projects: latestMemory }, durableProjects);
    }
    return () => {
        if (attempts.get(effectKey) !== attempt) return;
        attempts.delete(effectKey);
        if (!attempts.size) pendingMtdadaGenerationAttempts.delete(projectKey);
    };
}

function hasUnconfirmedGenerationKey(localKeys?: string[], durableKeys?: string[]) {
    return Boolean(localKeys?.some((key) => !durableKeys?.includes(key)));
}

function samePersistenceValue(left: unknown, right: unknown) {
    return left === right || JSON.stringify(left) === JSON.stringify(right);
}

function rollbackGenerationValue(previous: unknown, attempted: unknown, live: unknown, durable: unknown): unknown {
    if (samePersistenceValue(previous, attempted)) return live;
    if (samePersistenceValue(live, attempted)) return durable;
    if (
        !previous ||
        !attempted ||
        !live ||
        !durable ||
        Array.isArray(previous) ||
        Array.isArray(attempted) ||
        Array.isArray(live) ||
        Array.isArray(durable) ||
        typeof previous !== "object" ||
        typeof attempted !== "object" ||
        typeof live !== "object" ||
        typeof durable !== "object"
    )
        return live;

    const previousRecord = previous as Record<string, unknown>;
    const attemptedRecord = attempted as Record<string, unknown>;
    const liveRecord = live as Record<string, unknown>;
    const durableRecord = durable as Record<string, unknown>;
    const result: Record<string, unknown> = { ...durableRecord };
    for (const key of new Set([...Object.keys(previousRecord), ...Object.keys(attemptedRecord), ...Object.keys(liveRecord)])) {
        const previousHasKey = Object.hasOwn(previousRecord, key);
        const attemptedHasKey = Object.hasOwn(attemptedRecord, key);
        const liveHasKey = Object.hasOwn(liveRecord, key);
        if (!previousHasKey && !attemptedHasKey) {
            if (liveHasKey) result[key] = liveRecord[key];
            continue;
        }
        if (!previousHasKey && attemptedHasKey) {
            if (!liveHasKey || samePersistenceValue(liveRecord[key], attemptedRecord[key])) delete result[key];
            else result[key] = liveRecord[key];
            continue;
        }
        if (previousHasKey && !attemptedHasKey) {
            if (liveHasKey) result[key] = liveRecord[key];
            continue;
        }
        if (!liveHasKey) {
            delete result[key];
            continue;
        }
        const value = rollbackGenerationValue(previousRecord[key], attemptedRecord[key], liveRecord[key], durableRecord[key]);
        if (value === undefined) delete result[key];
        else result[key] = value;
    }
    return result;
}

function pendingGenerationAttempt(scope: string, projectId: string, effectKeys?: string[]) {
    const attempts = pendingMtdadaGenerationAttempts.get(`${scope}\0${projectId}`);
    if (!attempts) return undefined;
    for (const effectKey of effectKeys || []) {
        const attempt = attempts.get(effectKey);
        if (attempt) return attempt;
    }
    return undefined;
}

function ordinaryMtdadaProjectSnapshot(scope: string, project: MtdadaProject, durableProject: MtdadaProject | undefined) {
    if (!hasGenerationEffectKeys(project) && !hasGenerationEffectKeys(durableProject)) return project;
    const durableNodes = new Map((durableProject?.nodes || []).map((node) => [node.id, node]));
    const durableSessions = new Map((durableProject?.chatSessions || []).map((session) => [session.id, session]));
    let changed = false;
    let hasUnconfirmedGeneration = false;
    const nodes: MtdadaNodeData[] = [];
    for (const node of project.nodes) {
        const durableNode = durableNodes.get(node.id);
        const durableKeys = durableNode?.metadata?.generationEffectKeys;
        const localKeys = node.metadata?.generationEffectKeys;
        if (durableProject && hasUnconfirmedGenerationKey(localKeys, durableKeys)) {
            hasUnconfirmedGeneration = true;
            changed = true;
            if (durableNode) {
                const attempt = pendingGenerationAttempt(scope, project.id, localKeys);
                const previousNode = attempt?.previousNodes?.find((candidate) => candidate.id === node.id);
                const attemptedNode = attempt?.nodes?.find((candidate) => candidate.id === node.id);
                // durableNode comes from the observed storage snapshot. Never mutate that snapshot while
                // rebuilding a failed generation, otherwise a later retry observes a partially rolled-back base.
                const rolledBack = previousNode && attemptedNode ? (rollbackGenerationValue(previousNode, attemptedNode, node, durableNode) as MtdadaNodeData) : { ...durableNode, metadata: durableNode.metadata ? { ...durableNode.metadata } : undefined };
                const metadata = { ...(rolledBack.metadata || {}) };
                if (durableKeys?.length) metadata.generationEffectKeys = [...durableKeys];
                else delete metadata.generationEffectKeys;
                nodes.push({ ...rolledBack, metadata });
            } else {
                // There is no durable ancestor for a locally-created result.
                // Preserve it in the recovery snapshot; the effect key makes a
                // later replay idempotent and the user must not lose the node.
                nodes.push(node);
            }
            continue;
        }
        if (sameGenerationEffectKeys(localKeys, durableKeys)) {
            nodes.push(node);
            continue;
        }
        changed = true;
        const metadata = { ...(node.metadata || {}) };
        if (durableKeys?.length) metadata.generationEffectKeys = [...durableKeys];
        else delete metadata.generationEffectKeys;
        nodes.push({ ...node, metadata });
    }
    const chatSessions: MtdadaAssistantSession[] = [];
    for (const session of project.chatSessions) {
        const durableSession = durableSessions.get(session.id);
        const durableKeys = durableSession?.generationEffectKeys;
        if (durableProject && hasUnconfirmedGenerationKey(session.generationEffectKeys, durableKeys)) {
            hasUnconfirmedGeneration = true;
            changed = true;
            if (durableSession) {
                const attempt = pendingGenerationAttempt(scope, project.id, session.generationEffectKeys);
                const previousSession = attempt?.previousChatSessions?.find((candidate) => candidate.id === session.id);
                const attemptedSession = attempt?.chatSessions?.find((candidate) => candidate.id === session.id);
                const rolledBack =
                    previousSession && attemptedSession
                        ? (rollbackGenerationValue(previousSession, attemptedSession, session, durableSession) as MtdadaAssistantSession)
                        : { ...durableSession, generationEffectKeys: durableSession.generationEffectKeys ? [...durableSession.generationEffectKeys] : undefined };
                if (durableKeys?.length) rolledBack.generationEffectKeys = [...durableKeys];
                else delete rolledBack.generationEffectKeys;
                chatSessions.push(rolledBack);
            }
            continue;
        }
        if (sameGenerationEffectKeys(session.generationEffectKeys, durableKeys)) {
            chatSessions.push(session);
            continue;
        }
        changed = true;
        const nextSession = { ...session };
        if (durableKeys?.length) nextSession.generationEffectKeys = [...durableKeys];
        else delete nextSession.generationEffectKeys;
        chatSessions.push(nextSession);
    }
    if (durableProject && hasUnconfirmedGeneration) {
        const localConnectionIds = new Set(project.connections.map((connection) => connection.id));
        return {
            ...project,
            nodes,
            // Connection/active-chat records carry no effect stamp provenance. Keep
            // local connections and append durable-only ones instead of replacing
            // the whole list and dropping edits made during generation.
            connections: [...project.connections, ...durableProject.connections.filter((connection) => !localConnectionIds.has(connection.id))],
            chatSessions,
            activeChatId: durableProject.activeChatId,
        };
    }
    return changed ? { ...project, nodes, chatSessions } : project;
}

function hasGenerationEffectKeys(value: MtdadaProject | undefined) {
    if (!value) return false;
    return value.nodes.some((node) => Boolean(node.metadata?.generationEffectKeys?.length)) || value.chatSessions.some((session) => Boolean(session.generationEffectKeys?.length));
}

function sameGenerationEffectKeys(left?: readonly string[], right?: readonly string[]) {
    if (left === right) return true;
    if (!left?.length && !right?.length) return true;
    if (!left || !right || left.length !== right.length) return false;
    return left.every((value, index) => value === right[index]);
}

function ordinaryMtdadaPersistenceState(scope: string, state: PersistedMtdadaState, durableProjects: MtdadaProject[]) {
    const durableById = new Map(durableProjects.map((project) => [project.id, project]));
    return {
        projects: state.projects.map((project) => ordinaryMtdadaProjectSnapshot(scope, project, durableById.get(project.id))),
    };
}

export function reconcileMtdadaGenerationFailure(scope: string, durableProjects: MtdadaProject[]) {
    if (getActiveUserScope() !== scope) return;
    const projects = ordinaryMtdadaPersistenceState(scope, { projects: useMtdadaStore.getState().projects }, durableProjects).projects;
    withMtdadaStorePersistenceSuppressed(() => {
        useMtdadaStore.setState({ projects });
    });
}

const failedMtdadaJournalRecoveries = new Map<string, string>();

async function recoverMtdadaPersistenceJournalLocked(scope: string, name: string, initial: MtdadaStorageDocument) {
    const journals = readMtdadaPersistenceJournals(scope)
        .filter((journal) => journal.name === name)
        .sort((left, right) => left.savedAt.localeCompare(right.savedAt) || left.writerId.localeCompare(right.writerId) || left.token - right.token);
    const storage = localForageStorageForScope(scope);
    let durable = parseMtdadaStorageDocument(await storage.getItem(name), initial.state.projects);
    for (const journal of journals) {
        const rebased = applyMtdadaPersistenceJournal(durable, journal);
        await preserveLocalRebaseConflicts(scope, journal.projects, rebased.conflicts);
        const saved = { ...rebased.document, savedAt: new Date().toISOString(), journalTokens: { ...rebased.document.journalTokens, [journal.writerId]: Math.max(journal.token, durable.journalTokens?.[journal.writerId] ?? 0) } };
        await storage.setItem(name, serializeMtdadaStorageDocument(saved));
        clearMtdadaPersistenceJournal(scope, journal.token, journal.writerId);
        recordMtdadaNodePersistenceCounts(durable.state.projects, saved.state.projects);
        durable = saved;
    }
    const projects = durable.state.projects.map(migrateMtdadaNodeModel);
    if (projects.some((project, index) => project !== durable.state.projects[index])) {
        durable = { ...durable, state: { projects }, storageRevision: durable.storageRevision + 1, savedAt: new Date().toISOString() };
        await storage.setItem(name, serializeMtdadaStorageDocument(durable));
    }
    failedMtdadaJournalRecoveries.delete(scope);
    return durable;
}

async function recoverMtdadaPersistenceJournal(scope: string, name: string, initial: MtdadaStorageDocument) {
    try {
        return await withMtdadaStorePersistenceLock(scope, () => recoverMtdadaPersistenceJournalLocked(scope, name, initial));
    } catch (error) {
        failedMtdadaJournalRecoveries.set(scope, name);
        const projects = new Map(initial.state.projects.map((project) => [project.id, project]));
        // Keep unsaved branches visible when recovery itself cannot be persisted.
        // Journals stay intact; a later flush retries their original three-way merge.
        for (const journal of readMtdadaPersistenceJournals(scope).filter((item) => item.name === name)) {
            if ((initial.journalTokens?.[journal.writerId] ?? -1) >= journal.token) continue;
            for (const project of journal.projects) projects.set(project.id, project);
        }
        const recoveredProjects = [...projects.values()].map(migrateMtdadaNodeModel);
        if (getActiveUserScope() === scope) markMtdadaLocalPersistencePending(recoveredProjects, error instanceof Error ? error.message : "本地恢复记录写入失败");
        return { ...initial, state: { projects: recoveredProjects } };
    }
}

const mtdadaStorage: PersistStorage<MtdadaStore> = {
    getItem: async (name) => {
        const scope = getActiveUserScope();
        const storage = localForageStorageForScope(scope);
        const value = await storage.getItem(name);
        let document = parseMtdadaStorageDocument(value);
        document = await recoverMtdadaPersistenceJournal(scope, name, document);
        if (!value && !document.state.projects.length) {
            mtdadaMemoryStates.set(scope, { projects: [] });
            observedMtdadaPersists.set(scope, { projects: [], revision: document.storageRevision });
            return null;
        }
        const state = document.state as PersistedMtdadaState;
        mtdadaMemoryStates.set(scope, state);
        recordMtdadaStorageDocument(scope, document);
        return document as unknown as StorageValue<MtdadaStore>;
    },
    setItem: (name, value) => {
        const scope = getActiveUserScope();
        const nextState = value.state as PersistedMtdadaState;
        const previousState = mtdadaMemoryStates.get(scope);
        if (previousState?.projects === nextState.projects) return;
        mtdadaMemoryStates.set(scope, nextState);
        if (suppressMtdadaStorePersistence) return;

        const queued = queuedMtdadaPersists.get(scope);
        const observed = observedMtdadaPersists.get(scope);
        const token = (mtdadaPersistTokens.get(scope) || 0) + 1;
        mtdadaPersistTokens.set(scope, token);
        const baseProjects = queued?.baseProjects ?? observed?.projects ?? previousState?.projects ?? [];
        const baseRevision = queued?.baseRevision ?? observed?.revision ?? 0;
        const queuedState = ordinaryMtdadaPersistenceState(scope, nextState, observed?.projects ?? baseProjects);
        const journalBaseProjects = queued?.baseProjects ?? observed?.projects ?? previousState?.projects ?? [];
        const journal = createMtdadaPersistenceJournal(scope, name, journalBaseProjects, queuedState.projects, token, baseRevision);
        const journalWritten = journal ? writeMtdadaPersistenceJournal(journal) : false;
        queuedMtdadaPersists.set(scope, {
            name,
            scope,
            baseProjects,
            baseRevision,
            state: queuedState,
            token,
            journal: journalWritten ? journal || undefined : undefined,
        });
        markMtdadaLocalPersistencePending(nextState.projects, journal && !journalWritten ? "本地快速恢复记录写入失败，正在等待完整画布保存" : undefined);
        clearMtdadaSaveTimer(scope);
        const timer = setTimeout(
            () => {
                if (mtdadaSaveTimers.get(scope) === timer) mtdadaSaveTimers.delete(scope);
                void writeQueuedMtdadaPersist(scope, token).catch((error) => {
                    // 自动保存无法把异常返回给原始状态更新调用方，但失败队列和 journal 会保留给下一次写入或显式 flush 重试。
                    console.warn("画布本地持久化失败，已保留待写队列", { scope, error });
                });
            },
            journalWritten ? 400 : 0,
        );
        mtdadaSaveTimers.set(scope, timer);
    },
    removeItem: (name) => {
        const scope = getActiveUserScope();
        for (const journal of readMtdadaPersistenceJournals(scope)) clearMtdadaPersistenceJournal(scope, journal.token, journal.writerId);
        return localForageStorageForScope(scope).removeItem(name);
    },
};

export async function flushMtdadaStorePersistence() {
    while (mtdadaStorageTails.size || queuedMtdadaPersists.size || mtdadaSaveTimers.size) {
        for (const scope of [...mtdadaSaveTimers.keys()]) clearMtdadaSaveTimer(scope);
        const writes = [...queuedMtdadaPersists.values()].map(({ scope, token }) => writeQueuedMtdadaPersist(scope, token));
        if (writes.length) await Promise.all(writes);
        else if (mtdadaStorageTails.size) await Promise.all([...mtdadaStorageTails.values()]);
    }
}

export const useMtdadaStore = create<MtdadaStore>()(
    persist(
        (set, get) => ({
            hydrated: false,
            projects: [],
            drafts: {},
            createDraftProject: (title = "未命名画布", id = nanoid()) => {
                if (get().openProject(id)) return id;
                set((state) => ({ drafts: { ...state.drafts, [id]: { scope: getActiveUserScope(), project: emptyMtdadaProject(id, title) } } }));
                return id;
            },
            getDraftProject: (id) => {
                if (get().projects.some((project) => project.id === id)) return null;
                const draft = get().drafts[id];
                return draft?.scope === getActiveUserScope() ? draft.project : null;
            },
            materializeDraft: (id) => {
                const draft = get().getDraftProject(id);
                if (!draft) return;
                set((state) => {
                    const drafts = { ...state.drafts };
                    delete drafts[id];
                    return { drafts, projects: state.projects.some((project) => project.id === id) ? state.projects : [draft, ...state.projects] };
                });
            },
            createProject: (title = "未命名画布", projectId) => {
                const id = nanoid();
                const project = emptyMtdadaProject(id, title, projectId);
                set((state) => ({ projects: [project, ...state.projects] }));
                return id;
            },
            importProject: (source) => {
                source = migrateMtdadaNodeModel({ ...source, nodes: source.nodes || [], connections: source.connections || [] });
                const now = new Date().toISOString();
                const project: MtdadaProject = {
                    id: nanoid(),
                    revision: 0,
                    projectId: source.projectId,
                    title: source.title || "导入画布",
                    createdAt: source.createdAt || now,
                    updatedAt: now,
                    nodes: source.nodes || [],
                    connections: source.connections || [],
                    chatSessions: source.chatSessions || [],
                    activeChatId: source.activeChatId || null,
                    starterMode: source.starterMode,
                    appearance: source.appearance ? normalizeMtdadaAppearance(source.appearance, "dark") : undefined,
                    backgroundMode: source.backgroundMode || DEFAULT_MTDADA_BACKGROUND_MODE,
                    showImageInfo: source.showImageInfo || false,
                    viewport: source.viewport || initialViewport,
                    previsScenes: source.previsScenes || [],
                };
                set((state) => ({ projects: [project, ...state.projects] }));
                return project.id;
            },
            openProject: (id) => {
                return get().projects.find((item) => item.id === id) || get().getDraftProject(id);
            },
            renameProject: (id, title) =>
                set((state) => {
                    const draft = get().getDraftProject(id);
                    if (draft) return { drafts: { ...state.drafts, [id]: { scope: getActiveUserScope(), project: { ...draft, title: title.trim() || draft.title } } } };
                    const current = state.projects.find((project) => project.id === id);
                    const nextTitle = title.trim() || current?.title;
                    if (!current || current.title === nextTitle) return state;
                    return { projects: state.projects.map((project) => (project === current ? { ...project, title: nextTitle!, updatedAt: new Date().toISOString() } : project)) };
                }),
            deleteProjects: (ids) =>
                set((state) => {
                    const drafts = { ...state.drafts };
                    for (const id of ids) delete drafts[id];
                    const projects = state.projects.filter((project) => !ids.includes(project.id));
                    return { drafts, projects: projects.length === state.projects.length ? state.projects : projects };
                }),
            replaceProjects: (projects) => set({ projects }),
            updateProject: (id, patch) =>
                set((state) => {
                    const draft = get().getDraftProject(id);
                    if (draft && !state.projects.some((project) => project.id === id)) {
                        const next = { ...draft, ...patch };
                        if (Object.keys(patch).every((key) => samePersistenceValue(draft[key as keyof MtdadaProject], next[key as keyof MtdadaProject]))) return state;
                        const drafts = { ...state.drafts, [id]: { scope: getActiveUserScope(), project: next } };
                        if (!hasDraftContent(next)) return { drafts };
                        delete drafts[id];
                        return { drafts, projects: [{ ...next, updatedAt: new Date().toISOString() }, ...state.projects] };
                    }
                    const current = state.projects.find((project) => project.id === id);
                    if (!current) return state;
                    const next = { ...current, ...patch };
                    if (Object.keys(patch).every((key) => key === "viewport")) {
                        if (samePersistenceValue(current.viewport, next.viewport)) return state;
                        return { projects: state.projects.map((project) => (project === current ? next : project)) };
                    }
                    const contentChanged = !sameMtdadaContent(current, next);
                    if (!contentChanged && samePersistenceValue(current.viewport, next.viewport)) return state;
                    if (contentChanged) next.updatedAt = new Date().toISOString();
                    return { projects: state.projects.map((project) => (project === current ? next : project)) };
                }),
        }),
        {
            name: MTDADA_STORE_KEY,
            storage: mtdadaStorage,
            partialize: (state) =>
                ({
                    projects: state.projects,
                }) as StorageValue<MtdadaStore>["state"],
            onRehydrateStorage: () => () => {
                useMtdadaStore.setState({ hydrated: true });
            },
        },
    ),
);
