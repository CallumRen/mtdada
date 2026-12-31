import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { packageDirectories } from "./package-directories.mjs";
import { dashscopeHappywanVideoSpec } from "./dashscope-happywan-video/protocol.mjs";
import { klingV4Spec } from "./kling-v4-official/protocol.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const scopes = ["admin.system-channel", "user.custom-channel", "mtdada", "creation", "agent"];
const ref = (path) => ({ $ref: path });
const omit = (value) => ({ $omitEmpty: value });
const coalesce = (...values) => ({ $coalesce: values });
const addNumbers = (...values) => ({ $add: values });
const multiply = (...values) => ({ $multiply: values });
const map = (from, as, body) => ({ $map: { from, as, in: body } });
const filter = (from, as, where) => ({ $filter: { from, as, where } });
const eq = (left, right) => ({ $eq: [left, right] });
const ne = (left, right) => ({ $ne: [left, right] });
const gt = (left, right) => ({ $gt: [left, right] });
const gte = (left, right) => ({ $gte: [left, right] });
const lte = (left, right) => ({ $lte: [left, right] });
const and = (...values) => ({ $and: values });
const len = (value) => ({ $len: value });
const lower = (value) => ({ $lower: value });
const trim = (value) => ({ $trim: value });
const at = (value, index) => ({ $at: [value, index] });
const conditional = (condition, thenValue, elseValue = null) => ({ $if: { condition, then: thenValue, else: elseValue } });
const first = (value) => ({ $first: value });
const sorted = (value) => ({ $sortByOrder: value });
const parameters = (items) => items.map(([name, type, required, mapping, description]) => ({ name, type, required, mapping, description }));
const config = (extra = []) => ({
  fields: [
    { name: "apiKey", type: "secret", label: "API Key", required: true },
    ...extra
  ]
});
const bearer = { type: "bearer", field: "apiKey" };
const jsonCreate = (path, body, extra = {}) => ({ method: "POST", path, contentType: "application/json", body, ...extra });
const asyncResponse = (kind, overrides = {}) => ({
  taskId: coalesce(ref("response.id"), ref("response.task_id"), ref("response.taskId"), ref("response.data.id"), ref("taskId")),
  status: coalesce(ref("response.status"), ref("response.state"), ref("response.data.status"), "pending"),
  message: coalesce(ref("response.error.message"), ref("response.message"), ref("response.fail_reason")),
  [kind + "s"]: coalesce(ref(`response.${kind}_url`), ref(`response.${kind}Url`), ref("response.result_url"), ref("response.url"), ref(`response.data.${kind}_url`), ref("response.output.url")),
  errorPaths: ["error.code"],
  resultEphemeral: true,
  ...overrides
});

const specs = [];

function add(spec) {
  specs.push(spec);
}

add(klingV4Spec({ ref, omit, coalesce, addNumbers, multiply, map, filter, eq, ne, gt, gte, lte, and, len, trim, at, conditional, first, sorted }));
add(dashscopeHappywanVideoSpec({ ref, omit, coalesce, map, filter, eq, ne, gt, gte, lte, and, len, trim, lower, at, conditional, sorted, bearer, jsonCreate, asyncResponse }));
function manifestFor(spec) {
  return {
    apiVersion: "mtdada.plugin/v2",
    id: spec.id,
    name: spec.name,
    version: spec.version || "2.0.0",
    author: `${spec.vendor} / 马蹄哒哒`,
    description: spec.description || `${spec.name} 独立请求协议插件。`,
    documentation: `# ${spec.name}\n\n完整字段、映射、响应、鉴权和兼容边界见包内 README.md 与 docs/interface.md。\n\n## 马蹄哒哒运行时合同\n\n用户只操作统一的文本、图片或视频能力；插件负责把统一请求转换为 ${spec.name} 上游协议。`,
    permissions: ["generation.run", "media.read"],
    configuration: spec.configuration || config(),
    contributes: {
      providers: (spec.providers || [spec]).map((provider) => ({
        id: provider.providerId,
        label: provider.name,
        capabilities: [provider.capability],
        scopes,
        baseUrl: provider.baseUrl,
        requiresPublicMediaUrls: provider.requiresPublicMediaUrls === true,
        ...(provider.detachedPolling ? { detachedPolling: true } : {}),
        ...(provider.idempotentCreate ? { idempotentCreate: true } : {}),
        auth: provider.auth,
        ...(provider.imageParameters ? { imageParameters: provider.imageParameters } : {}),
        ...(provider.videoReferences ? { videoReferences: provider.videoReferences } : {}),
        ...(provider.videoModes ? { videoModes: provider.videoModes } : {}),
        ...(provider.videoOutputs ? { videoOutputs: provider.videoOutputs } : {}),
        parameters: parameters(provider.params),
        ...(provider.requestBindings ? { requestBindings: provider.requestBindings } : {}),
        ...(provider.validations ? { validations: provider.validations } : {}),
        create: provider.create,
        ...(provider.agent ? { agent: provider.agent } : {}),
        ...(provider.upload ? { upload: provider.upload } : {}),
        ...(provider.receipt ? { receipt: provider.receipt } : {}),
        ...(provider.poll ? { poll: provider.poll } : {}),
        ...(provider.cancel ? { cancel: provider.cancel } : {}),
        ...(provider.result ? { result: provider.result } : {}),
        response: provider.response,
        ...(provider.agentResponse ? { agentResponse: provider.agentResponse } : {})
      }))
    }
  };
}

function collectTemplateFields(value, prefix, rows) {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    if (value.length === 0) rows.push([prefix, "[]"]);
    value.forEach((item, index) => collectTemplateFields(item, `${prefix}[${index}]`, rows));
    return;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0].startsWith("$")) {
      rows.push([prefix, JSON.stringify(value)]);
      return;
    }
    if (keys.length === 0) rows.push([prefix, "{}"]);
    for (const key of keys) collectTemplateFields(value[key], prefix ? `${prefix}.${key}` : key, rows);
    return;
  }
  rows.push([prefix, JSON.stringify(value)]);
}

function operationFieldRows(operation, label) {
  if (!operation) return [];
  const rows = [];
  collectTemplateFields(operation, label, rows);
  return rows;
}

function docsFor(spec) {
  if (spec.providers) return spec.providers.map((provider) => docsFor({ ...provider, id: spec.id })).join("\n---\n\n");
  const rows = spec.params.map(([name, type, required, mapping, description]) => `| \`${name}\` | ${type} | ${required ? "是" : "否"} | \`${mapping}\` | ${description} |`).join("\n");
  const operationRows = [
    ...operationFieldRows(spec.create, "create"),
    ...operationFieldRows(spec.agent, "agent"),
    ...operationFieldRows(spec.receipt, "receipt"),
    ...operationFieldRows(spec.poll, "poll"),
    ...operationFieldRows(spec.cancel, "cancel"),
    ...operationFieldRows(spec.result, "result")
  ].map(([path, expression]) => `| \`${path}\` | \`${String(expression).replaceAll("|", "\\|")}\` |`).join("\n");
  const responseRows = [];
  collectTemplateFields(spec.response, "response", responseRows);
  collectTemplateFields(spec.agentResponse, "agentResponse", responseRows);
  const mappedResponseRows = responseRows.map(([path, expression]) => `| \`${path}\` | \`${String(expression).replaceAll("|", "\\|")}\` |`).join("\n");
  const manifestJSON = JSON.stringify({ create: spec.create, agent: spec.agent, receipt: spec.receipt, poll: spec.poll, cancel: spec.cancel, result: spec.result, response: spec.response, agentResponse: spec.agentResponse });
  const optionRefs = [...new Set([...manifestJSON.matchAll(new RegExp(`request\\.providerOptions\\.${spec.providerId.replaceAll("-", "\\-")}\\.([A-Za-z0-9_.-]+)`, "g"))].map((match) => match[1]))].sort();
  const optionRows = optionRefs.length ? optionRefs.map((name) => `- \`providerOptions.${spec.providerId}.${name}\``).join("\n") : "- 无额外扩展键。";
  const configRows = (spec.configuration || config()).fields.map((field) => `| \`${field.name}\` | ${field.type} | ${field.required ? "是" : "否"} | ${field.label || ""} |`).join("\n");
  const baseUrlLine = spec.baseUrl === undefined ? "服务地址由渠道连接指定。" : `默认 Base URL：\`${spec.baseUrl}\`。`;
  const receiptLine = spec.receipt ? `- 查回执：\`${spec.receipt.method} ${spec.receipt.path}\`。\n` : "";
  return `# ${spec.name} 接口字段\n\n## 协议身份\n\n- 插件 ID：\`${spec.id}\`。\n- Provider ID：\`${spec.providerId}\`。\n- 能力：\`${spec.capability}\`。\n- ${baseUrlLine}\n- 鉴权驱动：\`${spec.auth?.type || "默认"}\`。\n- 创建：\`${spec.create.method} ${spec.create.path || "动态路径"}\`。\n${spec.agent ? `- Agent：\`${spec.agent.method} ${spec.agent.path || "动态路径"}\`。\n` : ""}${receiptLine}${spec.poll ? `- 查询：\`${spec.poll.method} ${spec.poll.path}\`。\n` : "- 生命周期：同步响应。\n"}${spec.cancel ? `- 取消：\`${spec.cancel.method} ${spec.cancel.path}\`。\n` : ""}\n## 配置字段\n\n| 字段 | 类型 | 必填 | 含义 |\n| --- | --- | --- | --- |\n${configRows}\n\n## 统一字段映射\n\n| 统一字段 | 类型 | 必填 | 上游映射 | 说明 |\n| --- | --- | --- | --- | --- |\n${rows}\n\n## 上游请求模板逐字段清单\n\n下表由插件请求模板生成，覆盖 body、query、headers 和 multipart 文件声明中的每个字段。\n\n| 上游位置 | 值或转换表达式 |\n| --- | --- |\n${operationRows || "| `create` | 无请求字段 |"}\n\n## Provider 扩展键\n\n${optionRows}\n\n动态模型或工作流允许使用文档声明的完整 \`parameters/input/extra_body\` 对象；该对象是协议本身的开放 schema，不会被宿主裁剪。\n\n## 响应映射逐字段清单\n\n| 映射位置 | 上游路径或转换表达式 |\n| --- | --- |\n${mappedResponseRows || "| `response` | 无显式映射 |"}\n\n## 响应与错误\n\n插件把上游 task/status/text/media/usage 映射为统一结果。临时媒体 URL 标记为 ephemeral，由宿主立即下载持久化。HTTP 错误、业务 code 和 error object 保持失败语义，不包装成成功。\n\n## 兼容边界\n\n${spec.notes || "该包只代表上述线协议 profile；同一品牌的其他 endpoint、云区域或网关包装必须使用独立插件，不能根据模型名猜测。"}\n`;
}

for (const id of await packageDirectories(root)) {
  const manifest = JSON.parse(await readFile(join(root, id, "manifest.json"), "utf8"));
  const providers = manifest.contributes?.providers || [];
  if (specs.some((spec) => spec.id === id)) continue;
  if (manifest.id !== id) {
    throw new Error(`protocol package ${id} must use its canonical directory`);
  }
  const [provider] = providers;
  if (!provider) throw new Error("missing provider in " + id);
  add({
    ...provider,
    id,
    providerId: provider.id,
    name: manifest.name,
    capability: provider.capabilities.join(", "),
    configuration: manifest.configuration,
    params: (provider.parameters || []).map(({ name, type, required, mapping, description }) => [name, type, required, mapping, description]),
    sourceManifest: manifest
  });
}

function refreshTextDocumentation(source, spec) {
  const generated = docsFor(spec);
  // Only inventories are generated. Keep custom sections and surrounding prose.
  for (const heading of ["协议身份", "配置字段", "统一字段映射", "上游请求模板逐字段清单", "Provider 扩展键", "响应映射逐字段清单"]) {
    const section = new RegExp(`(^## ${heading}\\n)([\\s\\S]*?)(?=^## |^<!-- MTDADA_MANIFEST_CONTRACT_START -->|(?![\\s\\S]))`, "m");
    const fresh = generated.match(section);
    if (!fresh) throw new Error(`missing generated section ${heading}`);
    const block = heading === "协议身份" || heading === "Provider 扩展键" ? /(?:^- .*\n)+/m : /(?:^\|.*\n)+/m;
    const inventory = fresh[2].match(block)?.[0];
    if (!inventory) throw new Error(`missing generated inventory ${heading}`);
    if (section.test(source)) {
      source = source.replace(section, (_, title, body) => title + (block.test(body) ? body.replace(block, () => inventory) : `\n${inventory}\n${body}`));
    } else {
      const inventorySection = `\n## ${heading}\n\n${inventory}\n`;
      const contractStart = source.indexOf("<!-- MTDADA_MANIFEST_CONTRACT_START -->");
      source = contractStart < 0 ? source + inventorySection : source.slice(0, contractStart) + inventorySection + source.slice(contractStart);
    }
  }
  return source;
}

const requestedPackageIDs = new Set(process.argv.slice(2).map((value) => value.trim()).filter(Boolean));
const selectedSpecs = requestedPackageIDs.size > 0 ? specs.filter((spec) => requestedPackageIDs.has(spec.id)) : specs;
if (requestedPackageIDs.size > 0 && selectedSpecs.length !== requestedPackageIDs.size) {
  const found = new Set(selectedSpecs.map((spec) => spec.id));
  const missing = [...requestedPackageIDs].filter((id) => !found.has(id));
  throw new Error(`unknown protocol package id(s): ${missing.join(", ")}`);
}

for (const spec of selectedSpecs) {
  const dir = join(root, spec.id);
  if (spec.sourceManifest) {
    if (!spec.capabilities.includes("text")) continue;
    const interfacePath = join(dir, "docs", "interface.md");
    const source = (await readFile(interfacePath, "utf8")).replace(/\r\n?/g, "\n");
    await writeFile(interfacePath, refreshTextDocumentation(source, spec));
    continue;
  }
  await mkdir(join(dir, "docs"), { recursive: true });
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifestFor(spec), null, 2) + "\n");
  const readmeIntro = spec.readmeIntro || "该目录是独立官方协议插件源码。";
  await writeFile(join(dir, "README.md"), `# ${spec.name}\n\n${readmeIntro}\n\n后端从生成的 \`${spec.id}.mtdada-plugin\` 包加载，不依赖系统内置 \`host:\` 适配器。\n\n完整接口见 [docs/interface.md](docs/interface.md)。\n`);
  await writeFile(join(dir, "docs", "interface.md"), docsFor({ baseUrl: "由渠道配置", ...spec }));
}

console.log(`generated ${selectedSpecs.length} protocol packages`);
await import("./embed-documentation.mjs");
