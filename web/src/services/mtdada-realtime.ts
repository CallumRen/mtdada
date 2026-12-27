import { apiBaseURL } from "@/services/api/request";
import { getActiveUserScope } from "@/lib/user-scope";
import { mtdadaRealtimeURL, createMtdadaRealtimeClient, type MtdadaRealtimeEvent, type MtdadaRealtimeSnapshot, type PresenceNode, type PresencePoint } from "./mtdada-realtime-client";

const clients = new Map<string, { client: ReturnType<typeof createMtdadaRealtimeClient>; consumers: number }>();
const keyFor = (mtdadaId: string) => JSON.stringify([getActiveUserScope(), mtdadaId]);

export function subscribeMtdadaRealtime(mtdadaId: string, listener: (state: MtdadaRealtimeSnapshot, event: MtdadaRealtimeEvent) => void) {
    const key = keyFor(mtdadaId);
    const scope = getActiveUserScope();
    let entry = clients.get(key);
    if (!entry) {
        entry = { client: createMtdadaRealtimeClient({ url: mtdadaRealtimeURL(apiBaseURL, mtdadaId, window.location.href) }), consumers: 0 };
        clients.set(key, entry);
    }
    entry.consumers++;
    const unsubscribe = entry.client.subscribe((state, event) => {
        if (scope === getActiveUserScope()) listener(state, event);
        else {
            entry.client.close();
            clients.delete(key);
        }
    });
    return () => {
        unsubscribe();
        if (--entry.consumers === 0) {
            entry.client.close();
            clients.delete(key);
        }
    };
}

export function updateMtdadaPresence(mtdadaId: string, cursor: PresencePoint | null, drag: PresenceNode[] | null, immediate = false) {
    clients.get(keyFor(mtdadaId))?.client.update(cursor, drag, immediate);
}
