import axios from "axios";
function record(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
    return typeof value === "string" ? value : "";
}
export function readStatusError(status: number | undefined, fallback: string) {
    const known: Record<number, string> = {
        401: "鉴权失败，请检查 API Key、套餐权限或模型权限",
        403: "鉴权失败，请检查 API Key、套餐权限或模型权限",
        429: "请求被限流或额度不足，请稍后重试",
    };
    return status ? known[status] || `${fallback}：${status}` : fallback;
}

export function readAxiosError(error: unknown, fallback: string) {
    if (axios.isCancel(error) || (error instanceof DOMException && error.name === "AbortError")) return "请求已取消";
    if (!axios.isAxiosError(error)) return error instanceof Error ? error.message : fallback;
    const payload = record(error.response?.data);
    return text(payload.msg) || text(record(payload.error).message) || readStatusError(error.response?.status, fallback);
}
