import { App, Button, Grid, Input } from "antd";
import { Switch } from "@/pages/admin/ui/controls";
import type { ColumnsType } from "antd/es/table";
import { PlugZap, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { PaginationBar } from "@/pages/admin/components/admin-ui";
import { fetchAdminPlugins, setPluginPlatformAvailability, type PluginState, type BackendPlugin } from "@/services/api/plugins";
import { ProtocolUpstreamTag } from "@/components/protocol-upstream-tag";

import { AdminPageFrame } from "../components/admin-shell";
import { AdminDataTable, AdminStatusBadge, AdminTableEmpty } from "../components/admin-ui";
import { Select } from "@/components/ui/base/select";
import { AdminFieldTag, AdminRecordCell } from "../ui/record";
import { AdminPluginDetailDrawer, type AdminPluginDetail } from "./plugin-detail-drawer";

type AdminPluginItem = AdminPluginDetail;

export default function AdminPluginsPage() {
    const navigate = useNavigate();
    const { message } = App.useApp();
    const screens = Grid.useBreakpoint();
    const [plugins, setPlugins] = useState<BackendPlugin[]>([]);
    const [states, setStates] = useState<Record<string, PluginState>>({});
    const [loading, setLoading] = useState(true);
    const [savingId, setSavingId] = useState("");
    const [search, setSearch] = useState("");
    const [availability, setAvailability] = useState<"all" | "available" | "unavailable">("all");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(20);
    const [detailId, setDetailId] = useState("");

    const reload = async () => {
        setLoading(true);
        try {
            const result = await fetchAdminPlugins();
            setPlugins(Array.isArray(result.plugins) ? result.plugins : []);
            setStates(result.states || {});
        } catch (error) {
            message.error(error instanceof Error ? error.message : "读取插件管理数据失败");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void reload();
    }, []);

    const items = useMemo(() => plugins.filter((plugin) => plugin.management.kind === "protocol").sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "zh-CN")), [plugins]);
    const detailItem = useMemo(() => items.find((item) => item.manifest.id === detailId) || null, [detailId, items]);
    const filtered = useMemo(() => {
        const keyword = search.trim().toLocaleLowerCase();
        return items.filter((item) => {
            const available = states[item.manifest.id]?.platformAvailable ?? item.status === "enabled";
            if (availability === "available" && !available) return false;
            if (availability === "unavailable" && available) return false;
            if (!keyword) return true;
            return [item.manifest.name, item.manifest.id, item.manifest.description, item.manifest.author].filter(Boolean).join(" ").toLocaleLowerCase().includes(keyword);
        });
    }, [availability, items, search, states]);

    useEffect(() => {
        setPage((current) => Math.min(current, Math.max(1, Math.ceil(filtered.length / pageSize))));
    }, [filtered.length, pageSize]);

    const changeAvailability = async (item: AdminPluginItem, available: boolean) => {
        setSavingId(item.manifest.id);
        try {
            const state = await setPluginPlatformAvailability(item.manifest.id, available);
            setStates((current) => ({ ...current, [item.manifest.id]: state }));
            message.success(`${item.manifest.name}${available ? "已开放" : "已停用"}`);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "更新插件可用状态失败");
        } finally {
            setSavingId("");
        }
    };

    const unavailableCount = items.filter((item) => !(states[item.manifest.id]?.platformAvailable ?? item.status === "enabled")).length;
    const hasFilters = Boolean(search.trim() || availability !== "all");
    const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

    const columns: ColumnsType<AdminPluginItem> = [
        {
            title: "插件",
            key: "plugin",
            width: 280,
            render: (_, item) => (
                <div className="flex min-w-0 items-center gap-2">
                    <AdminRecordCell
                        primary={
                            <span className="flex min-w-0 items-baseline gap-2">
                                <button type="button" className="admin-table-primary-link min-w-0 truncate" title={`查看 ${item.manifest.name} 详情`} onClick={() => setDetailId(item.manifest.id)}>
                                    {item.manifest.name}
                                </button>
                                <AdminFieldTag>v{item.manifest.version}</AdminFieldTag>
                            </span>
                        }
                        secondary={
                            <span className="font-mono" title={item.manifest.id}>
                                {item.manifest.id}
                            </span>
                        }
                    />
                </div>
            ),
        },
        {
            title: "类型",
            key: "type",
            width: 124,
            render: (_, item) => (
                <div className="flex flex-wrap items-center gap-1">
                    <AdminFieldTag>官方协议</AdminFieldTag>
                    {Boolean(item.manifest.contributes?.providers?.length) && <ProtocolUpstreamTag kind={item.manifest.upstreamKind} />}
                    {!item.manifest.trusted && <AdminStatusBadge label="来源未验证" tone="warning" />}
                </div>
            ),
        },
        {
            title: "平台状态",
            key: "status",
            width: 133,
            render: (_, item) => {
                const available = states[item.manifest.id]?.platformAvailable ?? item.status === "enabled";
                return (
                    <div className="flex items-center gap-2">
                        <AdminStatusBadge label={available ? "已开放" : "已停用"} tone={available ? "success" : "neutral"} />
                        <Switch
                            className="plugin-state-switch"
                            loading={savingId === item.manifest.id}
                            checked={available}
                            aria-label={`${item.manifest.name}，当前${available ? "平台开放，点击停用" : "平台停用，点击开放"}`}
                            onChange={(checked) => void changeAvailability(item, checked)}
                        />
                    </div>
                );
            },
        },
        {
            title: "说明",
            key: "description",
            width: 210,
            ellipsis: true,
            render: (_, item) => (
                <span className={item.error ? "text-[var(--admin-status-error)]" : "text-[var(--admin-text-secondary)]"} title={item.error || item.manifest.description}>
                    {item.error || item.manifest.description || "—"}
                </span>
            ),
        },
        {
            title: "操作",
            key: "actions",
            width: 110,
            align: "right",
            fixed: screens.md ? "right" : undefined,
            render: (_, item) => (
                <div className="flex items-center justify-end gap-1">
                    <Button size="small" aria-label={`查看 ${item.manifest.name} 详情`} onClick={() => setDetailId(item.manifest.id)}>
                        查看
                    </Button>
                </div>
            ),
        },
    ];

    return (
        <AdminPageFrame
            title="插件管理"
            description={loading ? "正在读取插件…" : "官方协议 " + items.length + " 个 · 已停用 " + unavailableCount + " 个"}
            actions={
                <>
                    <Button icon={<SlidersHorizontal className="size-4" />} onClick={() => navigate("/admin/request-protocols")}>
                        请求协议工作台
                    </Button>
                    <Button icon={<RefreshCw className="size-4" />} loading={loading} onClick={() => void reload()}>
                        刷新
                    </Button>
                </>
            }
        >
            <AdminDataTable
                toolbarFiltersAlwaysVisible={false}
                toolbar={
                    <Input
                        className="app-list-search"
                        allowClear
                        prefix={<Search className="size-4 text-foreground/40" />}
                        value={search}
                        aria-label="搜索插件"
                        placeholder="搜索插件名称、ID 或作者"
                        onChange={(event) => {
                            setSearch(event.target.value);
                            setPage(1);
                        }}
                    />
                }
                toolbarFilters={
                    <>
                        <Select
                            aria-label="筛选插件状态"
                            className="w-32"
                            value={availability}
                            onChange={(value) => {
                                setAvailability(value);
                                setPage(1);
                            }}
                            options={[
                                { value: "all", label: "全部状态" },
                                { value: "available", label: "平台开放" },
                                { value: "unavailable", label: "平台停用" },
                            ]}
                        />
                    </>
                }
                toolbarActive={hasFilters}
                onReset={() => {
                    setSearch("");
                    setAvailability("all");
                    setPage(1);
                }}
                skeletonColumns={columns.length}
                table={{ className: "app-data-table", size: "small", sticky: true, rowKey: (item) => item.manifest.id, loading, columns, dataSource: paginated, pagination: false, tableLayout: "fixed", scroll: { x: 997 } }}
                empty={<AdminTableEmpty filtered={hasFilters} title={hasFilters ? undefined : "还没有可管理的插件"} />}
                footer={
                    <PaginationBar
                        alwaysShow
                        current={page}
                        pageSize={pageSize}
                        total={filtered.length}
                        onChange={(nextPage, nextPageSize) => {
                            setPage(nextPageSize !== pageSize ? 1 : nextPage);
                            setPageSize(nextPageSize);
                        }}
                    />
                }
            />
            <AdminPluginDetailDrawer
                plugin={detailItem}
                state={detailItem ? states[detailItem.manifest.id] : undefined}
                typeLabel="官方协议"
                icon={<PlugZap className="size-4" />}
                onClose={() => setDetailId("")}
            />
        </AdminPageFrame>
    );
}