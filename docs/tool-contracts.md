# 工具契约（自动生成，勿手改）

由 `npm run contracts:build` 从 `lib/capabilities/registry.js` 与 `lib/kernel/errors.js` 生成；
`test/local/tool-contracts.test.mjs` 会在两者与本文不一致时失败。改工具就重跑生成，再把 diff 当作契约变更来评审。

## 一览

| 工具 | 组件 | 可用性 | 变盘 | 必填参数 | 参数数 | 输出键数 |
| --- | --- | --- | --- | --- | ---: | ---: |
| `inspect_local_file` | file | resident | 否 | — | 5 | 26 |
| `grep` | file | resident | 否 | `pattern` | 13 | 34 |
| `glob` | file | resident | 否 | `pattern` | 8 | 34 |
| `replace` | file | discoverable | 是 | `pattern`, `replacement` | 6 | 26 |
| `write_file` | file | discoverable | 是 | `path`, `content`, `expectedRevision` | 4 | 26 |
| `edit_file` | file | discoverable | 是 | `path`, `expectedRevision`, `edits` | 4 | 26 |
| `diff` | file | discoverable | 否 | `path`, `content` | 4 | 26 |
| `stat` | file | discoverable | 否 | `path` | 1 | 26 |
| `copy` | file | discoverable | 是 | `path`, `to`, `expectedRevision` | 3 | 26 |
| `move` | file | discoverable | 是 | `path`, `to`, `expectedRevision` | 3 | 26 |
| `remove` | file | discoverable | 是 | `path`, `expectedRevision` | 2 | 26 |
| `read_files` | file | discoverable | 否 | `files` | 1 | 16 |
| `read_table` | file | discoverable | 否 | `path` | 6 | 37 |
| `read_docx` | file | discoverable | 否 | `path` | 3 | 37 |
| `read_pdf` | file | discoverable | 否 | `path` | 3 | 37 |
| `batch` | ptc | resident | 是 | `action` | 6 | 23 |
| `result` | ptc | resident | 是 | `action` | 10 | 23 |
| `load_sdk` | ptc | resident | 否 | `tools` | 2 | 4 |
| `bash` | shell | resident | 是 | — | 0 | 0 |
| `discover_tools` | discovery | resident | 否 | `query` | 2 | 5 |

文件类工具共用同一份输出 schema（26–34 个键，成功与失败形状都在里面），所以「输出键数」只用来发现谁被悄悄改了形状；具体键见下一节。

## 逐个工具

### `inspect_local_file`

Read bounded UTF-8 text lines or a hex view from path relative to the DSH session cwd. Directories are rejected; choose a file. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 否 | File path; relative to session cwd. |
| `offset` | integer | 否 | 1-based line or 16-byte hex row; default 1. Legacy 0 also reads the first unit. |
| `limit` | integer | 否 | 1-10000 inclusive. Default 200. |
| `encoding` | string (utf-8) | 否 | Text encoding; only utf-8 is supported. |
| `view` | string (text \| hex) | 否 | Text lines (default) or 16-byte hex rows. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `grep`

Search UTF-8 files below path. glob filters paths relative to path ("!" excludes); there is no include field. Searches exclude symlinks, junctions, reparse points, hidden files and .git. Use summary for aggregate file/match totals, count for per-file counts, files_with_matches for paths, content for text (default), or definitions for only the lines where the matched identifier is declared (function/method/type/variable/macro; lexical, not a parser; skips comment/string bodies; no multiline or context flags; matched counts all matching lines, total counts returned declarations). Follow nextOffset; each page rescans. Check scanComplete and pageComplete; matchedTotal exists only after a complete scan, matchedObserved is a lower bound otherwise. skipReasons explains gaps. Narrow incomplete scans instead of blindly paging. The walk starts at path: a literal first segment shared by every positive pattern skips the other top-level trees (counted as prefix in skipReasons), while a deeper literal prefix is still walked, so pass the deepest common directory as path to spend the rest of the budget on the files asked for. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 否 | Search root; relative to session cwd, default ".". |
| `pattern` | string | 是 | One Rust regex STRING, e.g. "TODO\|FIXME". |
| `glob` | array of string | 否 | Relative glob ARRAY, e.g. ["**/*.ts","!vendor/**"]; "*.md" matches the top level only, "!" excludes. Omitted means all eligible files. |
| `outputMode` | string (files_with_matches \| content \| count \| summary \| definitions) | 否 | Matching text (default), file paths, per-file counts, aggregate totals, or declaration lines for the matched identifier. |
| `caseInsensitive` | boolean | 否 | Ignore case; default false. |
| `lineNumbers` | boolean | 否 | Include 1-based line numbers; default true. |
| `beforeContext` | integer | 否 | 0-32 inclusive. Lines before each match; default 0. |
| `afterContext` | integer | 否 | 0-32 inclusive. Lines after each match; default 0. |
| `multiline` | boolean | 否 | Search whole-file text instead of individual lines; default false. |
| `offset` | integer | 否 | Nonnegative integer (0-based). |
| `limit` | integer | 否 | 1-10000 inclusive. Default 100. |
| `exactTotal` | boolean | 否 | Default true. False stops at the row limit with lower bounds and no stable cursor; summary and continuation still scan fully. |
| `continuation` | string | 否 | Opaque cursor from a complete scan. Keep query options unchanged; omit offset or use nextOffset. SEARCH_STALE requires a fresh query. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`, `scanComplete`, `pageComplete`, `scannedFiles`, `skipReasons`, `matchedObserved`, `matchedTotal`, `truncatedBy`, `continuation`

### `glob`

Find files (default), directories or both below path. Globs match paths relative to path: "*.md" matches the top level only, "!" excludes. Symlinks, reparse points, hidden files and dependency/build directories are excluded. Follow nextOffset; check scanComplete and pageComplete. matchedTotal exists only after a complete scan. Incomplete scans require a narrower query. The walk starts at path: when every positive pattern begins with the same literal segment, the other top-level entries are skipped (counted as prefix in skipReasons). A deeper literal prefix is still walked from path, so passing the deepest common directory as path spends the rest of the budget on the files asked for. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 否 | Search root; relative to session cwd, default ".". |
| `kind` | string (file \| directory \| all) | 否 | Entry kind; default file. directory includes empty directories. ["*"] lists immediate children. |
| `pattern` | array of string | 是 | Glob ARRAY, e.g. ["**/*.md","!vendor/**"]; at least one positive entry is required. |
| `outputMode` | string (paths \| details) | 否 | Paths (default) or paths with byte sizes and modification times. |
| `sort` | string (path \| modified) | 否 | Path order (default) or newest modification first. |
| `offset` | integer | 否 | Nonnegative integer (0-based). |
| `limit` | integer | 否 | 1-10000 inclusive. Default 100. |
| `continuation` | string | 否 | Opaque cursor from a complete scan. Keep query options unchanged; omit offset or use nextOffset. SEARCH_STALE requires a fresh query. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`, `scanComplete`, `pageComplete`, `scannedFiles`, `skipReasons`, `matchedObserved`, `matchedTotal`, `truncatedBy`, `continuation`

### `replace`

Replace text in UTF-8 files under path; glob filters files as in the grep tool. Writes use revision checks and atomic replacement. Read-only sessions are rejected. Darwin nonempty extended ACLs fail closed with METADATA_UNSUPPORTED. Windows preserves available owner/group/ordered DACL and basic attributes/timestamps; volumes without stream/ACL support report metadataWarnings; readonly overwrite is refused and existing unsupported streams/EA/special storage fail with METADATA_UNSUPPORTED. SACL/audit labels are not preserved. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 否 | Search root; relative to session cwd, default ".". |
| `pattern` | string | 是 | Nonempty literal STRING, not a regex. |
| `replacement` | string | 是 | Literal replacement text; empty deletes matches. |
| `glob` | array of string | 否 | Relative glob ARRAY, e.g. ["**/*.ts","!vendor/**"]; "*.md" matches the top level only, "!" excludes. Omitted means all eligible files. |
| `maxReplacements` | integer | 否 | 1-100000 inclusive. Default 100. |
| `dryRun` | boolean | 否 | Preview without writing; default false. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `write_file`

Create or fully overwrite one UTF-8 file; parents must exist. Create-only requires expectedRevision: "absent". Atomic CAS, short receipt with new revision/bytes/lineCount; dryRun only previews. Darwin nonempty extended ACLs fail closed with METADATA_UNSUPPORTED. Read-only denies even dryRun. Windows preserves available owner/group/ordered DACL and basic attributes/timestamps; volumes without stream/ACL support report metadataWarnings; readonly overwrite is refused and existing unsupported streams/EA/special storage fail with METADATA_UNSUPPORTED. SACL/audit labels are not preserved. Requests are limited to 2 MiB; split larger changes. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | File path; relative to session cwd. |
| `content` | string | 是 | Complete UTF-8 file content; empty writes an empty file. |
| `expectedRevision` | string | 是 | Required: observed 64 lowercase hex SHA-256, or the literal string "absent" for create-only. Never omit or pass null/empty; never an overwrite wildcard. |
| `dryRun` | boolean | 否 | Preview without writing; default false. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `edit_file`

Precisely patch one UTF-8 file. Overlapping edits reject all. Atomic CAS; dryRun previews. Darwin nonempty extended ACLs fail closed with METADATA_UNSUPPORTED. Preserve CRLF/BOM explicitly in text. Windows preserves available owner/group/ordered DACL and basic attributes/timestamps; volumes without stream/ACL support report metadataWarnings; readonly overwrite is refused and existing unsupported streams/EA/special storage fail with METADATA_UNSUPPORTED. SACL/audit labels are not preserved. Requests are limited to 2 MiB; split larger changes. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | File path; relative to session cwd. |
| `expectedRevision` | string | 是 | Required observed 64 lowercase hex SHA-256 from inspect/stat; the literal "absent" is not accepted. |
| `edits` | array of object | 是 | 1-100 nonoverlapping edits against the same original bytes. |
| `dryRun` | boolean | 否 | Preview without writing; default false. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `diff`

Read-only comparison of one UTF-8 file with content. Returns one prefix/suffix-trimmed replacement hunk (not a minimal diff), paged with offset/limit. Includes old/new hashes and line counts; no publication. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | File path; relative to session cwd. |
| `content` | string | 是 | Complete proposed UTF-8 file content. |
| `offset` | integer | 否 | Nonnegative integer (0-based). |
| `limit` | integer | 否 | 1-1000 inclusive. Default 100. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `stat`

Inspect one regular file: SHA-256 revision, bytes, UTF-8 lineCount (null for binary), timestamps and permissions; no content. Missing paths return exists:false, revision:absent. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | File path; relative to session cwd. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `copy`

Copy ONE regular file. expectedRevision checks source. Atomic no-clobber destination; preserves metadata or fails closed. Windows preserves available owner/group/ordered DACL and basic attributes/timestamps; volumes without stream/ACL support report metadataWarnings; readonly overwrite is refused and existing unsupported streams/EA/special storage fail with METADATA_UNSUPPORTED. SACL/audit labels are not preserved. Darwin requires APFS cloning and currently refuses nonempty extended ACLs with METADATA_UNSUPPORTED before staging; use a dedicated metadata-aware tool for ACL-bearing files. No directories/links; recursive work uses the batch tool when available. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | File path; relative to session cwd. |
| `to` | string | 是 | Absent destination file; relative to session cwd. Parents must exist. |
| `expectedRevision` | string | 是 | Required observed 64 lowercase hex SHA-256 from inspect/stat; the literal "absent" is not accepted. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `move`

Move ONE regular file. expectedRevision checks source. Atomic no-clobber destination then source unlink; failures after publication carry effectState:applied. No copy-delete fallback, directories or links. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | File path; relative to session cwd. |
| `to` | string | 是 | Absent destination file on the same filesystem; relative to session cwd. |
| `expectedRevision` | string | 是 | Required observed 64 lowercase hex SHA-256 from inspect/stat; the literal "absent" is not accepted. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `remove`

Unlink ONE regular file. No recursion/directories/links. Atomic unlink; no trash. Read-only denies all mutations. Failures resolve as {status:"error"|"rejected", error.code}; they are not thrown.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | File path; relative to session cwd. |
| `expectedRevision` | string | 是 | Required observed 64 lowercase hex SHA-256 from inspect/stat; the literal "absent" is not accepted. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `revision`, `bytes`, `lineCount`, `status`, `phase`, `changed`, `matched`, `skipped`, `failed`, `complete`, `omitted`, `total`, `nextOffset`, `truncated`, `items`, `dryRun`, `files`, `matches`, `skippedFiles`, `error`

### `read_files`

Read UTF-8 ranges relative to session cwd. Check each file complete/error; nextOffset continues lines, nextIndex resumes pending files. Binary needs a binary reader. Failures return status:error|rejected and error.code; never throw.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `files` | array of object | 是 | 1-32 file ranges. |

输出键：`reference`, `referenceRoot`, `root`, `source`, `storageError`, `nextAction`, `status`, `complete`, `nextIndex`, `pending`, `total`, `failed`, `truncated`, `effectState`, `items`, `error`

### `read_table`

Read bounded CSV/TSV lexical string cells relative to session cwd. Preserves quoted multiline records and physical LF lineStart/lineEnd. Check scanComplete versus pageComplete; total/revision exist only after a stable full scan. Up to 32 MiB, 100000 data records, 1 MiB/record, 1024 columns and 30s; row paging cannot bypass scan gaps. Errors retain safe preceding rows with nextAction. Compare revisions before combining rescanned pages. No spreadsheet formulas or type coercion. Failures return status:error|rejected and error.code; never throw.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | Regular file path relative to the current session cwd. |
| `format` | string (csv \| tsv) | 否 | Default tsv for .tsv paths, otherwise csv. |
| `encoding` | string (utf-8 \| utf-16le \| utf-16be) | 否 | Strict decoding; conflicting BOMs fail. No replacement characters. |
| `header` | boolean | 否 | First record is columns when true; empty/duplicate column names stay positional. |
| `offset` | integer | 否 | 1-100000 data rows, 1-based; header is excluded. |
| `limit` | integer | 否 | 1-1000 data rows. |

输出键：`scope`, `excludedContent`, `blocksObserved`, `pagesObserved`, `decodedBytes`, `processedBytes`, `format`, `encoding`, `header`, `columns`, `columnCount`, `bytes`, `bytesRead`, `rowsObserved`, `skipped`, `scanComplete`, `pageComplete`, `complete`, `truncated`, `truncatedBy`, `nextOffset`, `total`, `rowCount`, `omitted`, `revision`, `status`, `phase`, `changed`, `effectState`, `path`, `items`, `error`, `nextAction`, `reference`, `referenceRoot`, `source`, `storageError`

### `read_docx`

Read bounded DOCX main-body paragraphs relative to session cwd, preserving Unicode text and table/row/cell coordinates. Scope excludes layout, headers/footers, notes, comments and metadata; complete applies only to that scope. Standard stored/deflated ZIP, strict UTF-8/BOM UTF-16; unsupported content and parse errors retain safe preceding paragraphs with nextAction. Check scanComplete versus pageComplete; total/revision require a stable full scan. 32 MiB archive, 8 MiB main XML, 1 MiB/paragraph, 100000 paragraphs, 30s. Paging cannot bypass physical gaps; compare revisions across calls. No binary DOC, macros, external fetch or extraction to disk. Failures return status:error|rejected and error.code; never throw.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | Regular DOCX file path relative to the current session cwd. Binary DOC is unsupported. |
| `offset` | integer | 否 | 1-100000 main-body paragraphs, 1-based. |
| `limit` | integer | 否 | 1-1000 paragraphs. |

输出键：`scope`, `excludedContent`, `blocksObserved`, `pagesObserved`, `decodedBytes`, `processedBytes`, `format`, `encoding`, `header`, `columns`, `columnCount`, `bytes`, `bytesRead`, `rowsObserved`, `skipped`, `scanComplete`, `pageComplete`, `complete`, `truncated`, `truncatedBy`, `nextOffset`, `total`, `rowCount`, `omitted`, `revision`, `status`, `phase`, `changed`, `effectState`, `path`, `items`, `error`, `nextAction`, `reference`, `referenceRoot`, `source`, `storageError`

### `read_pdf`

Read bounded PDF 1.3-1.7 page text and individual runs relative to session cwd. Restricted classic-xref PDFs with standard Helvetica/Courier/Times Type1 fonts and Standard/WinAnsi encoding only. Scope is text-layer content order; excludes rendered reading order, images/OCR, annotations/forms and metadata. Unsupported or malformed later pages retain preceding complete pages with error/nextAction. Check scanComplete versus pageComplete; total/revision require a stable full scan. 16 MiB input and aggregate decoded/processed streams, 1 MiB/page, 32 pages, 30s. Page offsets cannot bypass physical gaps; compare revisions across calls. Failures return status:error|rejected and error.code; never throw.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `path` | string | 是 | Regular PDF file path relative to the current session cwd. |
| `offset` | integer | 否 | 1-32 pages, 1-based. |
| `limit` | integer | 否 | 1-32 pages. |

输出键：`scope`, `excludedContent`, `blocksObserved`, `pagesObserved`, `decodedBytes`, `processedBytes`, `format`, `encoding`, `header`, `columns`, `columnCount`, `bytes`, `bytesRead`, `rowsObserved`, `skipped`, `scanComplete`, `pageComplete`, `complete`, `truncated`, `truncatedBy`, `nextOffset`, `total`, `rowCount`, `omitted`, `revision`, `status`, `phase`, `changed`, `effectState`, `path`, `items`, `error`, `nextAction`, `reference`, `referenceRoot`, `source`, `storageError`

### `batch`

Preflight and verify copy/move/remove. action=plan requires operations and creates a no-effect audit plan; execute that exact plan with action=resume plus id (do not change it to run). action=run requires operations and executes immediately. root, when supplied, must be an absolute path: a relative root is rejected at preflight with INVALID_ARGUMENT. Omit root to use the session workspace root; an absolute root follows DSH permissions (unrestricted in full access). Operations use relative / paths, no overwrite or link traversal. detailsRef is the job that retains the per-operation receipts: a j-… audit id around a full UUID, which the result tool pages with action="page" and the same root (audits are read-only, so release is refused for one). Parameter errors return structured error objects.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `root` | string | 否 | — |
| `action` | string (plan \| run \| resume) | 是 | — |
| `operations` | array of object | 否 | 1-512 operations; enforced by the native worker. |
| `operationsRef` | string | 否 | — |
| `protect` | array of string | 否 | At most 128 protected relative paths. |
| `id` | string | 否 | — |

输出键：`id`, `root`, `status`, `phase`, `done`, `total`, `failed`, `unknown`, `logicalBytes`, `byteSemantics`, `detailsRef`, `complete`, `omitted`, `nextAction`, `sourceTotal`, `contentHash`, `reference`, `source`, `expires`, `items`, `nextOffset`, `sandbox`, `error`

### `result`

Session-owned object rows: put items (up to 10000; 2 MiB whole request and 10 MiB physical reference cap), page, release. Pages default to offset=0, limit=64, maxBytes=16384; follow nextOffset until complete. equals filters top-level exact values before fields projection; offset/total/omitted count filtered rows. sourceTotal/contentHash identify all ordered rows before filtering/projection (SHA-256 of worker compact JSON with sorted object keys); compare hashes across pages to detect changed audits, never as authority. An oversized row returns OUTPUT_LIMIT: project fewer fields or raise maxBytes (max 65536). New ref:// snapshots default to session lifetime (ttlMs=0); put may set ttlMs up to 604800000. reference.createdAt is Unix milliseconds. Legacy r- snapshots expire after 24h; audit pages have expires=null and cannot be released. Page complete describes stored rows only; source execution and capture completeness remain independent. Tagged-json-v1 item-json-chunk text must be joined by index and byteOffset before JSON.parse, only after complete=true. operationsRef in the batch tool accepts only owned unexpired result rows. detailsRef is a job audit id and pages like any reference: pass it as id with action="page" and the same root the batch used. Audit ids are a j- or r- prefix around a full UUID (38 characters), so a truncated id fails validation for its length. Failures are structured values, not thrown errors. In run_code, process pages locally and return only needed summaries.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `action` | string (put \| page \| release) | 是 | put requires a live run_code parent and current PTC admission; Native permits owned ref:// page/release only. |
| `root` | string | 否 | Absolute root bound to the original reference. Defaults to current session cwd in Native and PTC; pass the returned root after cwd changes. |
| `id` | string | 否 | Use the returned reference.refId unchanged. |
| `offset` | integer | 否 | Nonnegative filtered-row offset; default 0. |
| `limit` | integer | 否 | 1-512 rows; default 64. |
| `maxBytes` | integer | 否 | 512-65536 serialized bytes; default 16384. Reduce this if Native display is incomplete. |
| `fields` | array of string | 否 | At most 32 top-level field names, each at most 128 bytes. |
| `equals` | object | 否 | At most 16 top-level exact-value filters, applied before projection and paging. |
| `items` | array of object | 否 | put only: at most 10000 object rows; 2 MiB whole request, 10 MiB physical reference cap. |
| `ttlMs` | integer | 否 | put only: 0 (session lifetime), or 1-604800000 milliseconds. |

输出键：`id`, `root`, `status`, `phase`, `done`, `total`, `failed`, `unknown`, `logicalBytes`, `byteSemantics`, `detailsRef`, `complete`, `omitted`, `nextAction`, `sourceTotal`, `contentHash`, `reference`, `source`, `expires`, `items`, `nextOffset`, `sandbox`, `error`

### `load_sdk`

Load 1-5 named OPS APIs into this agent’s typed SDK on the next model step, or release them with unload: true. The current run_code snapshot cannot call newly requested APIs. No file operation runs here. Native presentations do not expose this loader. A load stays in context until released: a five-name load can add more characters than this loader itself, so load only what the program calls. inspect_local_file is resident and cannot be selected or released.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `tools` | array of string | 是 | 1-5 exact raw OPS API names from the catalogue in this description. With unload: true, the names to release. |
| `unload` | boolean | 否 | Release the named APIs instead of loading them. Takes effect on the next model step. |

输出键：`status`, `tools`, `nextTurn`, `costChars`

### `bash`

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| — | — | — | 无参数 |

输出键：—

### `discover_tools`

Select allowed built-in or external capabilities for the next model step in this scope; selection executes no tool action.

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `query` | string | 是 | Capability or select:exact_tool_name (for example select:ops_stat or select:acme_lookup); 1-512 characters. |
| `max_results` | integer | 否 | 1-5; default 3, capped by config. |

输出键：`status`, `activated`, `alreadyActive`, `message`, `error`

## 失败面

任何工具都可能返回下表里的任一码；`effectState` 为 `unknown` 或 `partial` 时，重试建议一律降为 `never`（见 `lib/kernel/errors.js` 的 `errorPolicy`）。

| 代码 | 状态 | 重试 |
| --- | --- | --- |
| `POLICY_DENIED` | rejected | never |
| `PUBLICATION_DENIED` | rejected | never |
| `CREDENTIAL_DENIED` | rejected | never |
| `PATH_RESTRICTED` | rejected | never |
| `REVISION_CONFLICT` | conflict | after-state-change |
| `INVALID_ARGUMENT` | error | after-input-change |
| `EDIT_CONFLICT` | error | after-input-change |
| `SEARCH_STALE` | error | after-input-change |
| `NOT_FOUND` | error | after-input-change |
| `IS_DIRECTORY` | error | after-input-change |
| `OUTPUT_LIMIT` | error | after-input-change |
| `CROSS_DEVICE` | error | after-input-change |
| `ERR_INVALID_ENCODING` | error | after-input-change |
| `TABLE_PARSE_ERROR` | error | after-input-change |
| `DOCUMENT_PARSE_ERROR` | error | after-input-change |
| `DEADLINE_EXCEEDED` | unknown | never |
| `QUOTA_EXCEEDED` | unknown | never |
| `CACHE_PURGE_FAILED` | unknown | never |
| `ARCHIVE_MEMBER_UNSUPPORTED` | rejected | never |
| `PROTOCOL_VERSION` | rejected | never |
| `PRELOAD_FULL` | error | never |
| `EXIT_CODE` | error | after-input-change |
| `UNSUPPORTED_DOCUMENT` | error | never |
| `FILE_CHANGED` | error | after-state-change |
| `REFERENCE_EXPIRED` | error | after-state-change |
| `AUTHORITY_CHANGED` | error | after-state-change |
| `ACCESS_DENIED` | error | after-state-change |
| `EXECUTOR_UNAVAILABLE` | error | after-state-change |
| `JOB_BUSY` | error | bounded-transient |
| `CALL_LIMIT` | error | after-state-change |
| `CANCELLED` | error | never |
| `METADATA_UNSUPPORTED` | error | never |
| `LOCK_UNSUPPORTED` | error | never |
| `PATH_CHANGED` | error | after-state-change |
| `IO_ERROR` | error | never |
| `SYNC_FAILED` | error | never |
| `CLEANUP_FAILED` | error | never |
| `RESULT_PARTIAL` | error | never |
| `TIMEOUT` | error | never |
| `ABORTED` | error | never |
| `INVALID_BASH_ARGUMENT` | error | never |
| `SDK_NOT_LOADED` | error | never |
| `EXECUTION_RESTRICTED` | unknown | never |
| `RESULT_UNKNOWN` | unknown | never |
