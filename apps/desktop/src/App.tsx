import { useCallback, useEffect, useState, type ReactElement } from "react";

import {
  CAPABILITY_AREAS,
  checkProfile,
  parseCellViews,
  parseDiscoveryView,
  parseLocalProbe,
  parseRunStream,
  toBridgeJson,
  type CellView,
  type DiscoveryView,
  type LocalProbeView,
  type RunStreamView,
} from "@bioharness/owner-contracts";
import { Panel, StatusBanner, type LayerReading } from "@bioharness/shared-ui";

import { BindingsPanel } from "./BindingsPanel.js";
import { CanvasArea, EvidenceArea, type CellSelection } from "./CellAreas.js";
import { CapabilitiesArea, TraceArea, WorkflowArea } from "./ScienceAreas.js";
import { SessionResume } from "./SessionResume.js";

import {
  bundledEngineDir,
  discoverProjects,
  isTauriRuntime,
  layerBadge,
  listCells,
  localProbe,
  readRunEvents,
  toBridgeError,
  validateProfile,
} from "./ipc.js";

type AreaId = (typeof CAPABILITY_AREAS)[number]["id"];

interface FormState {
  id: string;
  displayName: string;
  transport: "local" | "ssh";
  host: string;
  sshPort: number;
  user: string;
  identityFile: string;
  localBinDir: string;
}

const INITIAL_FORM: FormState = {
  id: "local",
  displayName: "本机",
  transport: "local",
  host: "",
  sshPort: 22,
  user: "",
  identityFile: "",
  localBinDir: "",
};

export function App(): ReactElement {
  const [area, setArea] = useState<AreaId>("console");
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [notice, setNotice] = useState<string | null>(null);
  const [badge, setBadge] = useState<string | null>(null);
  const [root, setRoot] = useState("");
  const [selection, setSelection] = useState<CellSelection | null>(null);
  const [localCheck, setLocalCheck] = useState<LocalProbeView | null>(null);
  const [localCheckError, setLocalCheckError] = useState<string | null>(null);

  const tauri = isTauriRuntime();

  const checkLocal = useCallback(async () => {
    setLocalCheckError(null);
    setLocalCheck(null);
    try {
      setLocalCheck(parseLocalProbe(await localProbe(toBridgeJson(form))));
    } catch (error) {
      setLocalCheckError(toBridgeError(error).message);
    }
  }, [form]);

  // A build that ships an engine payload should not make the user hunt for its path: seed the
  // local profile once, and say so, instead of silently running against PATH.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const dir = await bundledEngineDir();
      if (cancelled || !dir) {
        return;
      }
      setForm((current) =>
        current.localBinDir ? current : { ...current, localBinDir: dir },
      );
      setNotice(`已使用安装包内置引擎：${dir}`);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
          <p className="text-xs text-slate-500">桌面科研工作台 · D1</p>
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
            尚无链路记录：工作台只读取 owner，不写入、不执行任务。
          </p>
        ) : (
          <div className="mb-5">
            <StatusBanner reading={DEFAULT_READING} detail={`桥接返回：${badge}`} />
          </div>
        )}

        {area === "console" && (
          <ConsoleArea
            rawProfile={toBridgeJson(form)}
            root={root}
            onRootChange={setRoot}
            selection={selection}
            onSelect={setSelection}
          />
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
              {form.transport === "local" && (
                <label className="text-xs text-slate-500 sm:col-span-2">
                  本机 CLI 目录（绝对路径，可留空走 PATH）
                  <input
                    className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                    value={form.localBinDir}
                    onChange={(event) => setForm({ ...form, localBinDir: event.target.value })}
                  />
                </label>
              )}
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

            {form.transport === "local" && (
              <div className="mt-5 border-t border-slate-200 pt-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void checkLocal()}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    本机 CLI 探活（三个 CLI --help）
                  </button>
                  <span className="text-[11px] text-slate-500">
                    只有 ok 才说明这个程序能在本机启动；失败原样显示。
                  </span>
                </div>
                {localCheckError !== null && (
                  <p className="mt-3 text-xs text-amber-700">{localCheckError}</p>
                )}
                {localCheck !== null && (
                  <ul className="mt-3 space-y-1" data-testid="local-probe">
                    {localCheck.programs.map((entry) => (
                      <li key={entry.program} className="text-xs">
                        <span className="font-mono text-slate-700">{entry.program}</span>
                        <span
                          className={`ml-2 rounded px-1.5 py-0.5 ${
                            entry.ok
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {entry.ok ? "可启动" : "不可用"}
                        </span>
                        {entry.detail.length > 0 && (
                          <span className="ml-2 break-all text-[11px] text-slate-500">
                            {entry.detail}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Panel>
        )}

        {area === "host" && <BindingsPanel rawProfile={toBridgeJson(form)} />}

        {area === "settings" && (
          <Panel title="运行时与安全策略" state="ready">
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
              <li>WebView 直连外网已由 CSP 阻断，仅允许 IPC。</li>
              <li>远端命令只走白名单程序与参数校验，不拼接 shell 字符串。</li>
              <li>不持久化任何密钥或 token，只记录私钥路径。</li>
            </ul>
          </Panel>
        )}

        {area === "canvas" && (
          <CanvasArea
            rawProfile={toBridgeJson(form)}
            transport={form.transport}
            selection={selection}
            onSelect={setSelection}
          />
        )}

        {area === "workflow" && (
          <WorkflowArea
            rawProfile={toBridgeJson(form)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {area === "trace" && (
          <TraceArea
            rawProfile={toBridgeJson(form)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {area === "capabilities" && (
          <CapabilitiesArea
            rawProfile={toBridgeJson(form)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {area === "evidence" && (
          <EvidenceArea
            rawProfile={toBridgeJson(form)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {area === "dialogue" && (
          <DialogueArea
            rawProfile={toBridgeJson(form)}
            transport={form.transport}
            selection={selection}
          />
        )}

        {!WIRED_AREAS.has(area) && (
          <Panel title="尚未接入" state="pending">
            这一块等 Track A 的下一步：先只读 owner 契约，再接 Receptor 轮次。
          </Panel>
        )}
      </main>
    </div>
  );
}

interface ConsoleProps {
  readonly rawProfile: string;
  readonly root: string;
  readonly onRootChange: (value: string) => void;
  readonly selection: CellSelection | null;
  readonly onSelect: (value: CellSelection) => void;
}

type Phase = "idle" | "discovering" | "cells" | "failed";

function ConsoleArea({
  rawProfile,
  root,
  onRootChange,
  selection,
  onSelect,
}: ConsoleProps): ReactElement {
  const [phase, setPhase] = useState<Phase>("idle");
  const [discovery, setDiscovery] = useState<DiscoveryView | null>(null);
  const [cells, setCells] = useState<readonly CellView[] | null>(null);
  const [activeRoot, setActiveRoot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    setPhase("discovering");
    setError(null);
    setCells(null);
    setActiveRoot(null);
    try {
      const view = parseDiscoveryView(await discoverProjects(rawProfile, root));
      setDiscovery(view);
      setPhase("idle");
      if (view.projects.length === 0) {
        setError("owner 没有发现任何 Project：检查 --root 是否指向工作区");
      }
    } catch (caught) {
      setDiscovery(null);
      setPhase("failed");
      setError(toBridgeError(caught).message);
    }
  }, [rawProfile, root]);

  const loadCells = useCallback(
    async (projectRoot: string) => {
      setPhase("cells");
      setError(null);
      setCells(null);
      setActiveRoot(projectRoot);
      try {
        const views = parseCellViews(await listCells(rawProfile, projectRoot));
        setCells(views);
        setPhase("idle");
      } catch (caught) {
        setPhase("failed");
        setError(toBridgeError(caught).message);
      }
    },
    [rawProfile],
  );

  return (
    <Panel title="工作台 · 只读读取 owner" state="ready">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-slate-500">
          owner 工作区根目录（绝对路径）
          <input
            className="mt-1 w-96 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            placeholder="/srv/owner/workspace"
            value={root}
            onChange={(event) => onRootChange(event.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={() => void loadProjects()}
          disabled={phase === "discovering"}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
        >
          {phase === "discovering" ? "读取中…" : "读取项目"}
        </button>
      </div>

      {error !== null && (
        <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {error}
        </p>
      )}

      {discovery !== null && (
        <div className="mt-5">
          <p className="text-xs font-medium text-slate-500">
            发现 {discovery.projects.length} 个 Project
            {discovery.scanErrors.length > 0
              ? `，另有 ${discovery.scanErrors.length} 处扫描告警`
              : ""}
          </p>
          <ul className="mt-2 divide-y divide-slate-100">
            {discovery.projects.map((project) => (
              <li key={project.root} className="flex items-center justify-between py-2">
                <div>
                  <p className="text-sm text-slate-800">{project.root}</p>
                  <p className="text-[11px] text-slate-400">store={project.store}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadCells(project.root)}
                  className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700"
                >
                  {activeRoot === project.root && phase === "cells" ? "读取中…" : "读取 Cell"}
                </button>
              </li>
            ))}
          </ul>
          {discovery.scanErrors.map(([where, reason]) => (
            <p key={where} className="mt-1 text-[11px] text-amber-700">
              扫描告警 {where}：{reason}
            </p>
          ))}
        </div>
      )}

      {cells !== null && (
        <div className="mt-5">
          <p className="text-xs font-medium text-slate-500">
            {activeRoot} 下 {cells.length} 个 Cell
            {cells.length === 0 ? "（空的 Project，需要甲方先建入口分支）" : ""}
          </p>
          <ul className="mt-2 space-y-1">
            {cells.map((cell) => {
              const active = selection?.cellId === cell.cellId;
              return (
                <li
                  key={cell.cellId}
                  className={`rounded-md border px-3 py-2 ${
                    active ? "border-slate-900 bg-slate-50" : "border-slate-200"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm text-slate-800">{cell.name}</p>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[11px] text-slate-400">记录 {cell.recordCount} 条</span>
                      <button
                        type="button"
                        onClick={() =>
                          onSelect({
                            root: activeRoot ?? root,
                            cellId: cell.cellId,
                            name: cell.name,
                          })
                        }
                        className={`rounded-md border px-2 py-0.5 text-[11px] ${
                          active
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-300 text-slate-700"
                        }`}
                      >
                        {active ? "已选中" : "选中"}
                      </button>
                    </div>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {cell.question ?? "尚未填写科学问题"}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}

interface DialogueProps {
  readonly rawProfile: string;
  readonly transport: "local" | "ssh";
  readonly selection: CellSelection | null;
}

function DialogueArea({ rawProfile, transport, selection }: DialogueProps): ReactElement {
  const [url, setUrl] = useState("http://127.0.0.1:8197");
  const [tokenFile, setTokenFile] = useState("");
  const [runId, setRunId] = useState("");
  const [stream, setStream] = useState<RunStreamView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (cursor: number | null) => {
      setBusy(true);
      setError(null);
      try {
        const view = parseRunStream(
          await readRunEvents(rawProfile, url, tokenFile, runId, cursor, 8000),
        );
        setStream(view);
      } catch (caught) {
        setError(toBridgeError(caught).message);
      } finally {
        setBusy(false);
      }
    },
    [rawProfile, url, tokenFile, runId],
  );

  const resumePanel = (
    <div className="mb-6 rounded-md border border-slate-200 p-3">
      <p className="text-xs font-medium text-slate-700">会话恢复 · 硬 kill 之后从这里接回</p>
      <div className="mt-2">
        <SessionResume
          rawProfile={rawProfile}
          url={url}
          tokenFile={tokenFile}
          projectRoot={selection?.root ?? null}
          cellId={selection?.cellId ?? null}
        />
      </div>
    </div>
  );

  if (transport !== "ssh") {
    return (
      <Panel title="对话 · Receptor 事件流" state="pending">
        <p className="text-xs text-slate-600">
          事件流走宿主上的 loopback Receptor，需要先在「宿主与通道」切成 SSH。本机模式的会话恢复不受影响：
        </p>
        <div className="mt-3">{resumePanel}</div>
      </Panel>
    );
  }

  return (
    <Panel title="对话 · Receptor 事件流（只读，可续传）" state="ready">
      {resumePanel}
      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate-500">
          Receptor 地址（仅 loopback）
          <input
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        <label className="text-xs text-slate-500">
          token 文件绝对路径（不读取内容）
          <input
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            value={tokenFile}
            onChange={(event) => setTokenFile(event.target.value)}
          />
        </label>
        <label className="text-xs text-slate-500 sm:col-span-2">
          run id
          <input
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            value={runId}
            onChange={(event) => setRunId(event.target.value)}
          />
        </label>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => void load(null)}
          disabled={busy}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
        >
          {busy ? "读取中…" : "读取事件流"}
        </button>
        {stream !== null && !stream.cleanEnd && (
          <button
            type="button"
            onClick={() => void load(stream.lastEventId)}
            disabled={busy || stream.lastEventId === null}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 disabled:opacity-50"
          >
            从 #{stream.lastEventId ?? "?"} 续传
          </button>
        )}
        {error !== null && <span className="text-xs text-amber-700">{error}</span>}
      </div>

      {stream !== null && (
        <div className="mt-4">
          <p
            className={`rounded-md border px-3 py-2 text-xs ${
              stream.cleanEnd
                ? "border-slate-300 bg-slate-50 text-slate-700"
                : "border-amber-300 bg-amber-50 text-amber-900"
            }`}
          >
            {stream.verdict}
            {stream.timedOut ? "（本次读取到时限即停，宿主上的运行不受影响）" : ""}
          </p>
          <ul className="mt-3 space-y-1">
            {stream.frames.map((frame, index) => (
              <li
                key={`${frame.id ?? "x"}-${index}`}
                className="flex items-baseline gap-2 overflow-hidden rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
              >
                <span className="shrink-0 text-slate-400">#{frame.id ?? "-"}</span>
                <span className="shrink-0 font-medium text-slate-800">{frame.event}</span>
                <span className="truncate text-slate-500">{frame.data.slice(0, 160)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/** Every area that has a real surface wired. Anything else must stay explicitly 待接入. */
const WIRED_AREAS = new Set<AreaId>([
  "console",
  "canvas",
  "workflow",
  "dialogue",
  "trace",
  "evidence",
  "capabilities",
  "host",
  "settings",
]);

const DEFAULT_READING: LayerReading = {
  transport: "OK",
  execution: "SUCCEEDED",
  scientific: "OPEN",
};
