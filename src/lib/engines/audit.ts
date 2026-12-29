import { AuditEntry, AuditVerifyReport, KeySummaryRow } from '../../types/chokepoint';

export const GENESIS_PREV_HASH = '0'.repeat(64);

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',')}}`;
}

function bytesToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

const textEncoder = new TextEncoder();

export async function sha256Hex(message: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', textEncoder.encode(message));
  return bytesToHex(digest);
}

export async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(message));
  return bytesToHex(sig);
}

function buildSigningBody(entry: Omit<AuditEntry, 'mac'>): string {
  return canonicalize({
    seq: entry.seq,
    timestamp: entry.timestamp,
    event_type: entry.event_type,
    hub_id: entry.hub_id,
    summary: entry.summary,
    payload: entry.payload,
    alg: entry.alg,
    ...(entry.key_id ? { key_id: entry.key_id } : {}),
    prev_hash: entry.prev_hash,
  });
}

export interface KeyringConfig {
  activeKeyId: string;
  activeSecret: string;
  previousKeys: { keyId: string; secret: string }[];
}

export async function appendAuditEntry(
  chain: AuditEntry[],
  event: {
    event_type: AuditEntry['event_type'];
    hub_id: string;
    summary: string;
    payload: Record<string, string | number | boolean>;
    timestamp?: string;
    unkeyed?: boolean;
  },
  keyring: KeyringConfig,
): Promise<AuditEntry> {
  const prev_hash = chain.length > 0 ? chain[chain.length - 1].mac : GENESIS_PREV_HASH;
  const seq = chain.length > 0 ? chain[chain.length - 1].seq + 1 : 0;
  const alg: AuditEntry['alg'] = event.unkeyed ? 'sha256' : 'hmac-sha256';
  const unsigned: Omit<AuditEntry, 'mac'> = {
    seq,
    timestamp: event.timestamp ?? new Date().toISOString(),
    event_type: event.event_type,
    hub_id: event.hub_id,
    summary: event.summary,
    payload: event.payload,
    alg,
    ...(event.unkeyed ? {} : { key_id: keyring.activeKeyId }),
    prev_hash,
  };
  const body = buildSigningBody(unsigned);
  const mac = event.unkeyed
    ? await sha256Hex(body)
    : await hmacSha256Hex(keyring.activeSecret, body);
  return { ...unsigned, mac };
}

export function serializeChainJsonl(entries: AuditEntry[]): string {
  return entries.map((e) => JSON.stringify(e)).join('\n');
}

/**
 * Verifies a JSONL audit chain with standardized chokepoint_audit exit codes:
 *   0: Verified
 *   1: Verification failed (tamper, broken prev_hash, gap/reorder/dup, unknown key, missing keyring in strict mode)
 *   2: Usage / argument error
 *   3: Input file error (empty/missing)
 *   4: Malformed JSONL error
 */
export async function verifyAuditChainJsonl(
  jsonl: string,
  options: {
    activeKey?: { keyId: string; secret: string } | null;
    previousKeys?: { keyId: string; secret: string }[];
    strictKeyed?: boolean;
  },
): Promise<AuditVerifyReport> {
  const strictKeyed = Boolean(options.strictKeyed);
  const activeKey = options.activeKey ?? null;
  const previousKeys = options.previousKeys ?? [];

  if (typeof jsonl !== 'string' || jsonl.trim().length === 0) {
    return {
      exitCode: 3,
      status: 'input_error',
      stderr: 'error[3]: audit log input is empty or unreadable',
      checkedEntries: 0,
      strictKeyed,
      keySummary: [],
      firstFailedSeq: null,
    };
  }

  const lines = jsonl.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const parsed: AuditEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    let record: unknown;
    try {
      record = JSON.parse(lines[i]);
    } catch {
      return {
        exitCode: 4,
        status: 'malformed_jsonl',
        stderr: `error[4]: malformed JSON syntax at line ${i + 1}`,
        checkedEntries: i,
        strictKeyed,
        keySummary: [],
        firstFailedSeq: i,
      };
    }
    if (record === null || typeof record !== 'object' || Array.isArray(record)) {
      return {
        exitCode: 4,
        status: 'malformed_jsonl',
        stderr: `error[4]: non-object JSONL record at line ${i + 1}`,
        checkedEntries: i,
        strictKeyed,
        keySummary: [],
        firstFailedSeq: i,
      };
    }
    const r = record as Partial<AuditEntry>;
    if (
      typeof r.seq !== 'number' ||
      typeof r.prev_hash !== 'string' ||
      typeof r.mac !== 'string' ||
      typeof r.alg !== 'string'
    ) {
      return {
        exitCode: 4,
        status: 'malformed_jsonl',
        stderr: `error[4]: missing required audit fields at line ${i + 1}`,
        checkedEntries: i,
        strictKeyed,
        keySummary: [],
        firstFailedSeq: i,
      };
    }
    parsed.push(r as AuditEntry);
  }

  if (strictKeyed && !activeKey && previousKeys.length === 0) {
    return {
      exitCode: 1,
      status: 'failed',
      stderr: 'error[1]: strict-keyed mode requires a non-empty keyring (CHOKEPOINT_AUDIT_HMAC_KEY)',
      checkedEntries: 0,
      strictKeyed,
      keySummary: [],
      firstFailedSeq: null,
    };
  }

  const keyCounts = new Map<string, { status: KeySummaryRow['status']; count: number }>();
  const bumpKey = (keyId: string, status: KeySummaryRow['status']) => {
    const prev = keyCounts.get(keyId);
    keyCounts.set(keyId, { status, count: (prev?.count ?? 0) + 1 });
  };
  const buildSummary = (): KeySummaryRow[] =>
    Array.from(keyCounts.entries()).map(([keyId, info]) => ({
      keyId,
      status: info.status,
      count: info.count,
    }));

  const seenSeqs = new Set<number>();
  let expectedPrevHash = GENESIS_PREV_HASH;
  let expectedSeq = 0;

  for (let i = 0; i < parsed.length; i++) {
    const entry = parsed[i];

    if (seenSeqs.has(entry.seq)) {
      return {
        exitCode: 1,
        status: 'failed',
        stderr: `error[1]: duplicate sequence number ${entry.seq} detected at line ${i + 1}`,
        checkedEntries: i,
        strictKeyed,
        keySummary: buildSummary(),
        firstFailedSeq: entry.seq,
      };
    }
    seenSeqs.add(entry.seq);

    if (entry.seq !== expectedSeq) {
      return {
        exitCode: 1,
        status: 'failed',
        stderr: `error[1]: sequence gap or reorder at line ${i + 1} (expected seq=${expectedSeq}, got seq=${entry.seq})`,
        checkedEntries: i,
        strictKeyed,
        keySummary: buildSummary(),
        firstFailedSeq: entry.seq,
      };
    }

    if (entry.prev_hash !== expectedPrevHash) {
      return {
        exitCode: 1,
        status: 'failed',
        stderr: `error[1]: broken prev_hash link at seq=${entry.seq}`,
        checkedEntries: i,
        strictKeyed,
        keySummary: buildSummary(),
        firstFailedSeq: entry.seq,
      };
    }

    const { mac, ...unsigned } = entry;
    const body = buildSigningBody(unsigned);

    if (entry.alg === 'sha256') {
      bumpKey('<unkeyed>', '<unkeyed>');
      if (strictKeyed) {
        return {
          exitCode: 1,
          status: 'failed',
          stderr: `error[1]: unkeyed sha256 entry at seq=${entry.seq} rejected under --strict-keyed`,
          checkedEntries: i,
          strictKeyed,
          keySummary: buildSummary(),
          firstFailedSeq: entry.seq,
        };
      }
      const computed = await sha256Hex(body);
      if (computed !== mac) {
        return {
          exitCode: 1,
          status: 'failed',
          stderr: `error[1]: tampered payload hash mismatch at seq=${entry.seq}`,
          checkedEntries: i,
          strictKeyed,
          keySummary: buildSummary(),
          firstFailedSeq: entry.seq,
        };
      }
    } else if (entry.alg === 'hmac-sha256') {
      const keyIdLabel = entry.key_id ?? '<unknown>';
      const candidatePool: { keyId: string; secret: string; status: 'active' | 'retired' }[] = [];
      if (activeKey) {
        candidatePool.push({ ...activeKey, status: 'active' });
      }
      for (const pk of previousKeys) {
        candidatePool.push({ ...pk, status: 'retired' });
      }

      if (candidatePool.length === 0) {
        return {
          exitCode: 1,
          status: 'failed',
          stderr: `error[1]: no HMAC keys configured to verify entry seq=${entry.seq} (key_id=${keyIdLabel})`,
          checkedEntries: i,
          strictKeyed,
          keySummary: buildSummary(),
          firstFailedSeq: entry.seq,
        };
      }

      // If key_id metadata exists, enforce exact key match (fail closed on missing middle rotation key)
      const matching = entry.key_id
        ? candidatePool.filter((c) => c.keyId === entry.key_id)
        : candidatePool;

      if (matching.length === 0) {
        return {
          exitCode: 1,
          status: 'failed',
          stderr: `error[1]: unknown key_id "${keyIdLabel}" at seq=${entry.seq} (missing rotation key)`,
          checkedEntries: i,
          strictKeyed,
          keySummary: buildSummary(),
          firstFailedSeq: entry.seq,
        };
      }

      let matchedStatus: 'active' | 'retired' | null = null;
      for (const cand of matching) {
        const expectedMac = await hmacSha256Hex(cand.secret, body);
        if (expectedMac === mac) {
          matchedStatus = cand.status;
          break;
        }
      }

      if (!matchedStatus) {
        return {
          exitCode: 1,
          status: 'failed',
          stderr: `error[1]: HMAC-SHA-256 signature mismatch at seq=${entry.seq} (key_id=${keyIdLabel})`,
          checkedEntries: i,
          strictKeyed,
          keySummary: buildSummary(),
          firstFailedSeq: entry.seq,
        };
      }
      bumpKey(keyIdLabel, matchedStatus);
    } else {
      return {
        exitCode: 1,
        status: 'failed',
        stderr: `error[1]: unsupported algorithm "${entry.alg}" at seq=${entry.seq}`,
        checkedEntries: i,
        strictKeyed,
        keySummary: buildSummary(),
        firstFailedSeq: entry.seq,
      };
    }

    expectedPrevHash = mac;
    expectedSeq += 1;
  }

  return {
    exitCode: 0,
    status: 'verified',
    stderr: '',
    checkedEntries: parsed.length,
    strictKeyed,
    keySummary: buildSummary(),
    firstFailedSeq: null,
  };
}
