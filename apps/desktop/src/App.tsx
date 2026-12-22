import { useCallback, useState, type ReactElement } from "react";

import { CAPABILITY_AREAS, checkProfile, toBridgeJson } from "@bioharness/owner-contracts";
import { Panel, StatusBanner, type LayerReading } from "@bioharness/shared-ui";

import { isTauriRuntime, layerBadge, toBridgeError, validateProfile } from "./ipc.js";

type AreaId = (typeof CAPABILITY_AREAS)[number]["id"];

interface FormState {
  id: string;
  displayName: string;
  transport: "local" | "ssh";
  host: string;
  sshPort: number;
  user: string;
  identityFile: string;
}

const INITIAL_FORM: FormState = {
  id: "local",
  displayName: "本机",
  transport: "local",
  host: "",
  sshPort: 22,
  user: "",
  identityFile: "",
};

export function App(): ReactElement {
  const [area, setArea] = useState<AreaId>("console");
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [notice, setNotice] = useState<string | null>(null);
  const [badge, setBadge] = useState<string | null>(null);

  const tauri = isTauriRuntime();

  const probe = useCallback(async () => {
    setNotice(null);
    setBadge(null);
    const check = checkProfile(form);
    if (!check.ok) {
      setNotice(`${check.field}：${check.message}`);
      return;
    }
    try {
      const [validated, label] = await Promise.all([
        validateProfile(toBridgeJson(form)),
        layerBadge("OK", "SUCCEEDED", "OPEN"),
      ]);
      setNotice(`桥接已接受配置：${validated}`);
      setBadge(label);
    } catch (error) {
      const bridgeError = toBridgeError(error);
      setNotice(`${bridgeError.code}：${bridgeError.message}`);
    }
  }, [form]);

  return (
    <div className="flex h-full">
      <nav className="w-52 shrink-0 border-r border-slate-200 bg-white px-3 py-5">
        <div className="mb-6 px-2">
          <p className="text-base font-semibold text-slate-900">BioHarness</p>
          <p className="text-xs text-slate-500">桌面科研工作台 · D0</p>
        </div>
        <ul className="space-y-1">
          {CAPABILITY_AREAS.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setArea(item.id)}
                aria-current={area === item.id ? "page" : undefined}
                className={`w-full rounded-md px-3 py-2 text-left text-sm ${
                  area === item.id
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-6 px-2 text-[11px] leading-5 text-slate-400">
          {tauri ? "桌面壳已就绪" : "浏览器预览模式：桥接不可用"}
        </p>
      </nav>

      <main className="flex-1 overflow-auto px-8 py-6">
        <header className="mb-5 flex items-baseline justify-between">
          <h1 className="text-lg font-semibold text-slate-900">
            {CAPABILITY_AREAS.find((item) => item.id === area)?.label}
          </h1>
          <span className="text-xs text-slate-400">三层状态分开显示，不合并</span>
        </header>

        {badge === null ? (
          <p className="mb-5 rounded-lg border border-dashed border-slate-300 px-4 py-3 text-xs text-slate-500">
            尚无链路记录：D0 只验证壳与桥，未连接任何宿主。
          </p>
        ) : (
          <div className="mb-5">
            <StatusBanner reading={DEFAULT_READING} detail={`桥接返回：${badge}`} />
          </div>
        )}

        {area === "host" && (
          <Panel title="连接配置（本机 / SSH）" state="ready">
            <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-500">
                标识
                <input
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                  value={form.id}
                  onChange={(event) => setForm({ ...form, id: event.target.value })}
                />
              </label>
              <label className="text-xs text-slate-500">
                名称
                <input
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                  value={form.displayName}
                  onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                />
              </label>
              <label className="text-xs text-slate-500">
                通道
                <select
                  className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                  value={form.transport}
                  onChange={(event) =>
                    setForm({ ...form, transport: event.target.value as "local" | "ssh" })
                  }
                >
                  <option value="local">本机</option>
                  <option value="ssh">SSH</option>
                </select>
              </label>
              {form.transport === "ssh" && (
                <>
                  <label className="text-xs text-slate-500">
                    主机
                    <input
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                      value={form.host}
                      onChange={(event) => setForm({ ...form, host: event.target.value })}
                    />
                  </label>
                  <label className="text-xs text-slate-500">
                    端口
                    <input
                      type="number"
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                      value={form.sshPort}
                      onChange={(event) =>
                        setForm({ ...form, sshPort: Number(event.target.value) })
                      }
                    />
                  </label>
                  <label className="text-xs text-slate-500">
                    登录用户
                    <input
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                      value={form.user}
                      onChange={(event) => setForm({ ...form, user: event.target.value })}
                    />
                  </label>
                  <label className="text-xs text-slate-500 sm:col-span-2">
                    私钥绝对路径（不保存密钥本体）
                    <input
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                      value={form.identityFile}
                      onChange={(event) => setForm({ ...form, identityFile: event.target.value })}
                    />
                  </label>
                </>
              )}
            </div>
            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => void probe()}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                交给桥接校验
              </button>
              {notice !== null && <span className="text-xs text-slate-500">{notice}</span>}
            </div>
          </Panel>
        )}

        {area === "settings" && (
          <Panel title="运行时与安全策略" state="ready">
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
              <li>WebView 直连外网已由 CSP 阻断，仅允许 IPC。</li>
              <li>远端命令只走白名单程序与参数校验，不拼接 shell 字符串。</li>
              <li>不持久化任何密钥或 token，只记录私钥路径。</li>
            </ul>
          </Panel>
        )}

        {area !== "host" && area !== "settings" && (
          <Panel title="尚未接入" state="pending">
            D0 只搭壳。这一块等 Track A 的下一步接入 owner 契约后再打开。
          </Panel>
        )}
      </main>
    </div>
  );
}

const DEFAULT_READING: LayerReading = {
  transport: "OK",
  execution: "SUCCEEDED",
  scientific: "OPEN",
};
