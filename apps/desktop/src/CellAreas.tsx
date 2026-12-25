//! Cell-first surfaces: 研究画布 / 证据与交付 for one selected Cell.
//!
//! Both areas are read-only and share one `cell show` read. Honesty rules they obey:
//! a field the owner left empty is rendered as「未声明」by the panel, and an evidence record
//! is only ever green after the owner itself accepted the registered digest.

import { useCallback, useEffect, useState, type ReactElement } from "react";

import {
  parseCellDetail,
  parseCellViews,
  parseRecordDocument,
  type CellDetailView,
  type CellView,
} from "@bioharness/owner-contracts";
import {
  CapabilityPanel,
  CellCanvasPanel,
  EvidencePanel,
  Panel,
  ProjectCanvasPanel,
  type EvidenceReading,
} from "@bioharness/shared-ui";

import { cellDetail, listCells, readRecord, toBridgeError } from "./ipc.js";

export interface CellSelection {
  readonly root: string;
  readonly cellId: string;
  readonly name: string;
}

export interface AreaProps {
  readonly rawProfile: string;
  readonly transport: "local" | "ssh";
  readonly selection: CellSelection | null;
}

export function useCellDetail(rawProfile: string, selection: CellSelection | null): {
  detail: CellDetailView | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
} {
  const [detail, setDetail] = useState<CellDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (selection === null) {
      setDetail(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void cellDetail(rawProfile, selection.root, selection.cellId)
      .then((raw) => {
        if (cancelled) {
          return;
        }
        setDetail(parseCellDetail(raw));
      })
      .catch((caught: unknown) => {
        if (cancelled) {
          return;
        }
        setDetail(null);
        setError(toBridgeError(caught).message);
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [rawProfile, selection, nonce]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  return { detail, error, loading, reload };
}

export function NoSelection(): ReactElement {
  return (
    <Panel title="先选一个 Cell" state="pending">
      <p className="text-xs text-slate-600">
        这一面按 Cell 取数：请到「工作台」读一次 Project，再点某个 Cell 的「选中」。
        没有选中任何 Cell 时，这里不展示任何内容，也不做推断。
      </p>
    </Panel>
  );
}

export function LocalTransport(): ReactElement {
  return (
    <Panel title="需要 SSH 通道" state="pending">
      <p className="text-xs text-slate-600">
        读取 owner 目前只走 SSH；本机通道要等 Track C 把宿主原生跨平台化之后才可用。
      </p>
    </Panel>
  );
}

interface CanvasProps extends AreaProps {
  readonly onSelect: (selection: CellSelection) => void;
}

export function CanvasArea({
  rawProfile,
  transport,
  selection,
  onSelect,
}: CanvasProps): ReactElement {
  const { detail, error, loading, reload } = useCellDetail(rawProfile, selection);
  const [cells, setCells] = useState<readonly CellView[]>([]);
  const [cellsError, setCellsError] = useState<string | null>(null);
  const root = selection?.root ?? null;

  useEffect(() => {
    if (root === null) {
      setCells([]);
      return;
    }
    let cancelled = false;
    void listCells(rawProfile, root)
      .then((raw) => {
        if (!cancelled) {
          setCells(parseCellViews(raw));
          setCellsError(null);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setCells([]);
          setCellsError(toBridgeError(caught).message);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [rawProfile, root]);
  if (transport !== "ssh") {
    return <LocalTransport />;
  }
  if (selection === null) {
    return <NoSelection />;
  }
  return (
    <div className="space-y-4">
      <Panel title={`Project 画布 · ${selection.root}`} state={cells.length === 0 ? "pending" : "ready"}>
        {cellsError !== null && (
          <p className="mb-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {cellsError}
          </p>
        )}
        <ProjectCanvasPanel
          nodes={cells.map((cell) => ({
            cellId: cell.cellId,
            name: cell.name,
            parentCellId: cell.parentCellId,
          }))}
          selectedCellId={selection.cellId}
          gaps={["G42"]}
          onSelect={(cellId) => {
            const cell = cells.find((item) => item.cellId === cellId);
            onSelect({
              root: selection.root,
              cellId,
              name: cell?.name ?? cellId,
            });
          }}
        />
      </Panel>

      <Panel title={`研究画布 · ${selection.name}`} state={detail === null ? "pending" : "ready"}>
        {loading && <p className="text-xs text-slate-500">读取 cell show…</p>}
        {error !== null && (
          <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <p>{error}</p>
            <button
              type="button"
              onClick={reload}
              className="mt-2 rounded-md border border-amber-400 px-2 py-0.5 text-[11px]"
            >
              重试
            </button>
          </div>
        )}
        {detail !== null && <CellCanvasPanel cell={detail} />}
      </Panel>

      {detail !== null && (
        <Panel title="能力与引用" state="ready">
          <CapabilityPanel
            capabilityRefs={detail.capabilityRefs}
            requestIds={detail.requestIds}
            sessionRefs={detail.sessionRefs}
          />
        </Panel>
      )}
    </div>
  );
}

export function EvidenceArea({ rawProfile, transport, selection }: AreaProps): ReactElement {
  const { detail, error, loading, reload } = useCellDetail(rawProfile, selection);
  const [readings, setReadings] = useState<readonly EvidenceReading[]>([]);
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);

  const verify = useCallback(
    async (recordId: string, sha256: string) => {
      if (selection === null) {
        return;
      }
      setBusyRecordId(recordId);
      try {
        const document = parseRecordDocument(
          await readRecord(rawProfile, selection.root, selection.cellId, recordId, sha256),
        );
        setReadings((previous) => [
          ...previous.filter((item) => item.recordId !== recordId),
          { recordId, status: "ok", detail: document.text },
        ]);
      } catch (caught) {
        setReadings((previous) => [
          ...previous.filter((item) => item.recordId !== recordId),
          { recordId, status: "refused", detail: toBridgeError(caught).message },
        ]);
      } finally {
        setBusyRecordId(null);
      }
    },
    [rawProfile, selection],
  );

  if (transport !== "ssh") {
    return <LocalTransport />;
  }
  if (selection === null) {
    return <NoSelection />;
  }
  return (
    <Panel title={`证据与交付 · ${selection.name}`} state={detail === null ? "pending" : "ready"}>
      {loading && <p className="text-xs text-slate-500">读取 cell show…</p>}
      {error !== null && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <p>{error}</p>
          <button
            type="button"
            onClick={reload}
            className="mt-2 rounded-md border border-amber-400 px-2 py-0.5 text-[11px]"
          >
            重试
          </button>
        </div>
      )}
      {detail !== null && (
        <>
          <p className="mb-3 text-[11px] text-slate-400">
            摘要由 owner 登记，读取时由 owner 自己重算校验；本项目只显示它的判决。
          </p>
          <EvidencePanel
            records={detail.recordRefs}
            readings={readings}
            busyRecordId={busyRecordId}
            onVerify={(recordId, sha256) => {
              void verify(recordId, sha256);
            }}
          />
        </>
      )}
    </Panel>
  );
}
