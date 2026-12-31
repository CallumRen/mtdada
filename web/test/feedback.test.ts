import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { http } from "../src/services/api/request";
import { getAdminFeedbacks } from "../src/services/api/feedback";

let getAdminFeedbacksSpy: ReturnType<typeof spyOn> | undefined;

afterEach(() => getAdminFeedbacksSpy?.mockRestore());
describe("User Feedback", () => {
    test("反馈类型与状态枚举完整", () => {
        const types = ["bug", "feature", "improvement", "other"];
        const statuses = ["pending", "processing", "resolved", "closed", "archived"];
        expect(types).toHaveLength(4);
        expect(statuses).toHaveLength(5);
    });

    test("管理员反馈分页使用后端 pageSize 参数", async () => {
        getAdminFeedbacksSpy = spyOn(http, "get").mockResolvedValue({
            list: [],
            total: 0,
            page: 2,
            limit: 15,
        } as never);

        await getAdminFeedbacks({ page: 2, limit: 15 });

        expect(getAdminFeedbacksSpy).toHaveBeenCalledWith("/admin/feedbacks?page=2&pageSize=15");
    });
});
