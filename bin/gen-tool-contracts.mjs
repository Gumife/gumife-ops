#!/usr/bin/env node
/** Generate docs/tool-contracts.md from the capability catalogue and the error table.
 *
 * The document is derived, never hand-written: `npm run contracts:build` rewrites it and
 * `test/local/tool-contracts.test.mjs` fails when the committed copy drifts. `--check` is the
 * same comparison without writing, for CI-shaped callers. */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPABILITIES } from '../lib/capabilities/registry.js';
import { ERROR_CODES, errorPolicy } from '../lib/kernel/errors.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(ROOT, 'docs', 'tool-contracts.md');

const oneLine = (text) => String(text ?? '').replace(/\s+/gu, ' ').trim();
const cell = (text) => oneLine(text).replace(/\|/gu, '\\|') || '—';
function typeOf(schema) {
    if (!schema || typeof schema !== 'object')
        return 'any';
    if (Array.isArray(schema.enum))
        return schema.type + ' (' + schema.enum.join(' | ') + ')';
    if (schema.type === 'array')
        return 'array of ' + (schema.items?.type ?? 'any');
    return schema.type ?? 'any';
}

export function generateContracts(capabilities = CAPABILITIES, codes = ERROR_CODES, policy = errorPolicy) {
    const lines = [];
    lines.push('# 工具契约（自动生成，勿手改）');
    lines.push('');
    lines.push('由 `npm run contracts:build` 从 `lib/capabilities/registry.js` 与 `lib/kernel/errors.js` 生成；');
    lines.push('`test/local/tool-contracts.test.mjs` 会在两者与本文不一致时失败。改工具就重跑生成，再把 diff 当作契约变更来评审。');
    lines.push('');
    lines.push('## 一览');
    lines.push('');
    lines.push('| 工具 | 组件 | 可用性 | 变盘 | 必填参数 | 参数数 | 输出键数 |');
    lines.push('| --- | --- | --- | --- | --- | ---: | ---: |');
    for (const capability of capabilities) {
        const required = capability.parameters?.required ?? [];
        const properties = Object.keys(capability.parameters?.properties ?? {});
        const outKeys = Object.keys(capability.output?.properties ?? {});
        lines.push('| `' + capability.rawName + '` | ' + capability.component + ' | ' + capability.availability + ' | '
            + (capability.mutates ? '是' : '否') + ' | '
            + (required.length ? required.map((r) => '`' + r + '`').join(', ') : '—') + ' | '
            + properties.length + ' | ' + outKeys.length + ' |');
    }
    lines.push('');
    lines.push('文件类工具共用同一份输出 schema（26–34 个键，成功与失败形状都在里面），所以「输出键数」只用来发现谁被悄悄改了形状；具体键见下一节。');
    lines.push('');
    lines.push('## 逐个工具');
    for (const capability of capabilities) {
        lines.push('');
        lines.push('### `' + capability.rawName + '`');
        lines.push('');
        if (capability.description) {
            lines.push(oneLine(capability.description));
            lines.push('');
        }
        lines.push('| 参数 | 类型 | 必填 | 说明 |');
        lines.push('| --- | --- | --- | --- |');
        const required = new Set(capability.parameters?.required ?? []);
        for (const [name, schema] of Object.entries(capability.parameters?.properties ?? {})) {
            lines.push('| `' + name + '` | ' + cell(typeOf(schema)) + ' | ' + (required.has(name) ? '是' : '否') + ' | ' + cell(schema?.description) + ' |');
        }
        if (!Object.keys(capability.parameters?.properties ?? {}).length)
            lines.push('| — | — | — | 无参数 |');
        lines.push('');
        lines.push('输出键：' + (Object.keys(capability.output?.properties ?? {}).map((k) => '`' + k + '`').join(', ') || '—'));
    }
    lines.push('');
    lines.push('## 失败面');
    lines.push('');
    lines.push('任何工具都可能返回下表里的任一码；`effectState` 为 `unknown` 或 `partial` 时，重试建议一律降为 `never`（见 `lib/kernel/errors.js` 的 `errorPolicy`）。');
    lines.push('');
    lines.push('| 代码 | 状态 | 重试 |');
    lines.push('| --- | --- | --- |');
    for (const code of codes) {
        const verdict = policy(code);
        lines.push('| `' + code + '` | ' + verdict.status + ' | ' + verdict.retry + ' |');
    }
    lines.push('');
    return lines.join('\n');
}

export function currentContracts() {
    return generateContracts();
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
    const check = process.argv.includes('--check');
    const next = generateContracts();
    if (check) {
        let existing = '';
        try {
            existing = readFileSync(TARGET, 'utf8');
        }
        catch {
            console.error('tool-contracts: docs/tool-contracts.md is missing; run npm run contracts:build');
            process.exit(1);
        }
        if (existing !== next) {
            console.error('tool-contracts: docs/tool-contracts.md does not match the catalogue; run npm run contracts:build');
            process.exit(1);
        }
        console.log('tool-contracts: docs match the catalogue (' + CAPABILITIES.length + ' tools, ' + ERROR_CODES.length + ' codes)');
        process.exit(0);
    }
    writeFileSync(TARGET, next);
    console.log('tool-contracts: wrote docs/tool-contracts.md (' + CAPABILITIES.length + ' tools, ' + ERROR_CODES.length + ' codes)');
}
