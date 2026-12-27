import { describe, expect, test } from "bun:test";

import { filterMtdadaDisplayConnections } from "@/lib/mtdada/mtdada-connection-visibility";
import { MtdadaNodeType, type MtdadaDisplayConnection } from "@/types/mtdada";

function connection(id: string, fromNodeId: string, toNodeId: string): MtdadaDisplayConnection {
    const node = (nodeId: string) => ({ id: nodeId, type: MtdadaNodeType.Text, title: nodeId, position: { x: 0, y: 0 }, width: 100, height: 80, metadata: {} });
    return { connection: { id, fromNodeId, toNodeId }, from: node(fromNodeId), to: node(toNodeId) };
}

describe("mtdada connection visibility", () => {
    const connections = [connection("a", "one", "two"), connection("b", "two", "three"), connection("c", "four", "five")];

    test("keeps all connections when disabled", () => {
        expect(filterMtdadaDisplayConnections(connections, { enabled: false })).toEqual(connections);
    });

    test("shows only direct connections for hovered and selected nodes", () => {
        expect(filterMtdadaDisplayConnections(connections, { enabled: true, hoveredNodeId: "three", selectedNodeIds: new Set(["one"]) }).map((item) => item.connection.id)).toEqual(["a", "b"]);
    });

    test("keeps an explicitly selected connection visible", () => {
        expect(filterMtdadaDisplayConnections(connections, { enabled: true, selectedConnectionId: "c" }).map((item) => item.connection.id)).toEqual(["c"]);
    });
});
