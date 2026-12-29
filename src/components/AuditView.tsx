import { Check, Copy, Download, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { AuditEntry, AuditVerifyReport } from '../types/chokepoint';
import { KeyringConfig } from '../lib/engines/audit';

interface AuditViewProps {
  entries: AuditEntry[];
  jsonlText: string;
  keyring: KeyringConfig;
  strictKeyed: boolean;
  onToggleStrictKeyed: () => void;
  verifyReport: AuditVerifyReport | null;
  onVerify: () => void;
  onRotateKey: () => void;
  onTamperPayload: () => void;
  onDropEntry: () => void;
  onInjectUnkeyed: () => void;
  onCorruptJsonl: () => void;
  onRestoreValid: () => void;
  isDirtyTest: boolean;
}

const EXIT_CODE_MEANINGS: { code: number; label: string; desc: string }[] = [
  { code: 0, label: 'Verified', desc: 'All links and HMAC signatures verified.' },
  { code: 1, label: 'Verification failed', desc: 'Tamper, gap, unknown key_id, or strict violation.' },
  { code: 2, label: 'Usage error', desc: 'Invalid CLI arguments or flags.' },
  { code: 3, label: 'Input error', desc: 'Empty, missing, or unreadable log input.' },
  { code: 4, label: 'Malformed JSONL', desc: 'Invalid JSON syntax or non-object line.' },
];

export function AuditView({
  entries,
  jsonlText,
  keyring,
  strictKeyed,
  onToggleStrictKeyed,
  verifyReport,
  onVerify,
  onRotateKey,
  onTamperPayload,
  onDropEntry,
  onInjectUnkeyed,
  onCorruptJsonl,
  onRestoreValid,
  isDirtyTest,
}: AuditViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonlText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleDownload = () => {
    const blob = new Blob([jsonlText], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'chokepoint-audit.jsonl';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exitCode = verifyReport?.exitCode ?? 0;
  const passed = exitCode === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 sm:text-3xl text-balance">
            HMAC-SHA-256 Audit Chain Verifier
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Parity with <span className="font-mono text-slate-300">chokepoint_audit.verify_cli</span>
            <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
            {entries.length} chained entries
            <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
            Active key <span className="font-mono text-slate-300">{keyring.activeKeyId}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRotateKey}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0F1622] px-3 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            Rotate Key
          </button>

          <button
            type="button"
            onClick={onVerify}
            className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 hover:bg-cyan-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Verify Chain
          </button>
        </div>
      </div>

      {/* Verification verdict & Keyring summary */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section
          aria-live="polite"
          className={`rounded-lg border p-5 lg:col-span-7 ${
            passed
              ? 'border-emerald-900/70 bg-[#0D1A18]'
              : 'border-rose-900/80 bg-[#1B1014]'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              {passed ? (
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              ) : (
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
              )}
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  {passed
                    ? 'Chain Verification Passed'
                    : 'Chain Verification Failed Closed'}
                </h2>
                <p className="mt-0.5 font-mono text-xs text-slate-300 tabular-nums">
                  Exit Code: {exitCode} ({verifyReport?.status ?? 'pending'}) · Checked{' '}
                  {verifyReport?.checkedEntries ?? 0} entries
                </p>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={strictKeyed}
                onChange={onToggleStrictKeyed}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-cyan-500"
              />
              <span className="font-mono">--strict-keyed</span>
            </label>
          </div>

          {verifyReport?.stderr ? (
            <div
              role="alert"
              className="mt-4 rounded border border-rose-900/70 bg-black/30 px-3 py-2 font-mono text-xs text-rose-300"
            >
              {verifyReport.stderr}
            </div>
          ) : (
            <p className="mt-4 text-xs text-emerald-300/90">
              Every prev_hash link, monotonic sequence number, and HMAC-SHA-256 signature matched the configured keyring.
            </p>
          )}

          {/* Fail-closed fault injection tests */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800/70 pt-4">
            <span className="mr-1 text-xs text-slate-400">Fault tests:</span>
            <button
              type="button"
              onClick={onTamperPayload}
              className="rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              Tamper Entry
            </button>
            <button
              type="button"
              onClick={onDropEntry}
              className="rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              Drop Entry
            </button>
            <button
              type="button"
              onClick={onInjectUnkeyed}
              className="rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              Inject Unkeyed
            </button>
            <button
              type="button"
              onClick={onCorruptJsonl}
              className="rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              Corrupt JSONL
            </button>
            {isDirtyTest && (
              <button
                type="button"
                onClick={onRestoreValid}
                className="rounded bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-white"
              >
                Restore Valid Log
              </button>
            )}
          </div>
        </section>

        {/* --key-summary attribution */}
        <section className="rounded-lg border border-slate-800 bg-[#0F1622] p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold text-slate-100">
            Key Attribution Summary (--key-summary)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Active: {keyring.activeKeyId} · Retired fallback keys: {keyring.previousKeys.length}
          </p>

          <table className="mt-3 w-full border-collapse text-left font-mono text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 font-medium">key_id</th>
                <th className="py-2 font-medium">status</th>
                <th className="py-2 text-right font-medium">entries</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {verifyReport && verifyReport.keySummary.length > 0 ? (
                verifyReport.keySummary.map((row) => (
                  <tr key={row.keyId}>
                    <td className="py-2 text-slate-200">{row.keyId}</td>
                    <td
                      className={`py-2 ${
                        row.status === 'active'
                          ? 'text-emerald-400'
                          : row.status === 'retired'
                            ? 'text-amber-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {row.status}
                    </td>
                    <td className="py-2 text-right text-slate-300">{row.count}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3} className="py-4 text-center text-slate-500">
                    Run verification to populate key attribution.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <div className="mt-4 border-t border-slate-800/80 pt-3">
            <div className="text-[11px] font-medium text-slate-400">Exit code contract</div>
            <div className="mt-1.5 grid grid-cols-1 gap-1 text-[11px] text-slate-500">
              {EXIT_CODE_MEANINGS.map((item) => (
                <div key={item.code} className="flex gap-2">
                  <span className="font-mono text-slate-300">{item.code}</span>
                  <span>
                    <strong className="font-medium text-slate-300">{item.label}:</strong>{' '}
                    {item.desc}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Chained Entries Ledger */}
      <section className="rounded-lg border border-slate-800 bg-[#0F1622]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Hash-Chained JSONL Audit Log
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy JSONL'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pl-4 pr-3 font-medium">Seq</th>
                <th className="px-3 py-2.5 font-medium">Event</th>
                <th className="px-3 py-2.5 font-medium">Hub</th>
                <th className="px-3 py-2.5 font-medium">Summary</th>
                <th className="px-3 py-2.5 font-medium">Key / Alg</th>
                <th className="px-3 py-2.5 font-medium">prev_hash</th>
                <th className="py-2.5 pl-3 pr-4 font-medium">mac</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {entries.map((e) => {
                const failedHere = verifyReport?.firstFailedSeq === e.seq && exitCode !== 0;
                return (
                  <tr
                    key={`${e.seq}-${e.timestamp}`}
                    className={failedHere ? 'bg-rose-950/40' : 'hover:bg-slate-800/35'}
                  >
                    <td className="py-2.5 pl-4 pr-3 font-mono text-slate-300 tabular-nums">
                      {e.seq}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-300">{e.event_type}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-400">{e.hub_id}</td>
                    <td className="px-3 py-2.5 text-slate-200 max-w-[260px] truncate">
                      {e.summary}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-400">
                      {e.key_id ?? '<unkeyed>'} · {e.alg}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">
                      {e.prev_hash.slice(0, 10)}…
                    </td>
                    <td className="py-2.5 pl-3 pr-4 font-mono text-[11px] text-cyan-400">
                      {e.mac.slice(0, 10)}…
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
