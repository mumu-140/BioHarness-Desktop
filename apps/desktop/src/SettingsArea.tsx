import { useEffect, useState, type ReactElement } from "react";

import { Panel } from "@bioharness/shared-ui";

import { localModelConfig, toBridgeError, type AppInfo, type LocalModelConfig } from "./ipc.js";

export interface SettingsAreaProps {
  readonly info: AppInfo | null;
  readonly tauri: boolean;
}

/**
 * "Which build is this, and where does it keep things" — the question a signed-off installer
 * has to answer without a terminal. Every path here is a location, never a secret: the route
 * file is named, its key is not read.
 */
export function SettingsArea({ info, tauri }: SettingsAreaProps): ReactElement {
  const [model, setModel] = useState<LocalModelConfig | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  useEffect(() => {
    if (!tauri) return;
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await localModelConfig();
        if (!cancelled) setModel(loaded);
      } catch (error) {
        if (!cancelled) setModelError(toBridgeError(error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tauri]);

  return (
    <>
      <Panel title="关于本构建" state={info === null ? "idle" : "ready"}>
        {info === null ? (
          <p className="text-xs text-slate-500">
            当前在浏览器里预览：版本与路径信息由桌面壳提供。
          </p>
        ) : (
          <dl className="bh-kv" data-testid="app-info">
            <dt>版本</dt>
            <dd>
              v{info.version}（Tauri {info.tauriVersion}）
            </dd>
            <dt>平台</dt>
            <dd>
              {info.platform} / {info.arch}
            </dd>
            <dt>引擎目录</dt>
            <dd>
              {info.engineDir === null ? (
                <span className="bh-kv-muted">未内置，按 PATH 查找 bh-project</span>
              ) : (
                <code className="bh-mono">{info.engineDir}</code>
              )}
            </dd>
            <dt>配置目录</dt>
            <dd>
              {info.configDir === null ? (
                <span className="bh-kv-muted">不可用</span>
              ) : (
                <code className="bh-mono">{info.configDir}</code>
              )}
            </dd>
            <dt>模型路由文件</dt>
            <dd>
              {model !== null ? (
                <code className="bh-mono">{model.routesFile}</code>
              ) : info.modelRoutesFile === null ? (
                <span className="bh-kv-muted">尚未生成</span>
              ) : (
                <code className="bh-mono">{info.modelRoutesFile}</code>
              )}
            </dd>
            <dt>模型</dt>
            <dd>
              {model === null
                ? (modelError ?? "读取中")
                : model.configured
                  ? `${model.model} · ${model.protocol ?? "openai"} · ${model.baseUrl}`
                  : "未配置"}
            </dd>
            <dt>支持协议</dt>
            <dd>{model === null ? "—" : (model.protocols?.join(" / ") ?? "—")}</dd>
          </dl>
        )}
      </Panel>

      <Panel title="运行时与安全策略" state="ready">
        <ul className="bh-bullets">
          <li>WebView 直连外网已由 CSP 阻断，仅允许 IPC。</li>
          <li>远端命令只走白名单程序与参数校验，不拼接 shell 字符串。</li>
          <li>不持久化任何密钥或 token，只记录私钥路径。</li>
          <li>本机构建只读 owner：不写入、不执行任务，写操作一律拒绝。</li>
        </ul>
      </Panel>
    </>
  );
}
