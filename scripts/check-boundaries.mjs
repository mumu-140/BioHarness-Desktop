#!/usr/bin/env node
// Boundary gate (CONSTRAINTS.md): `packages/shared-ui` must stay a pure presentational
// layer — no network, no Tauri, no coupling to the Web BFF. AST-based so comments and
// strings cannot trip it, and so a new import form cannot slip past a regex.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TARGETS = ["packages/shared-ui/src", "packages/owner-contracts/src"];

const FORBIDDEN_MODULES = [/^@tauri-apps\//, /^node:/, /bioharness-web/i, /^https?:\/\//];
const FORBIDDEN_GLOBALS = new Set(["fetch", "XMLHttpRequest", "WebSocket", "EventSource"]);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const violations = [];

function lineOf(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function checkFile(file) {
  const source = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true);
  const rel = relative(ROOT, file);

  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec !== undefined && ts.isStringLiteral(spec)) {
        for (const pattern of FORBIDDEN_MODULES) {
          if (pattern.test(spec.text)) {
            violations.push(`${rel}:${lineOf(sf, node)} 禁止的模块引用 "${spec.text}"`);
          }
        }
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && FORBIDDEN_GLOBALS.has(callee.text)) {
        violations.push(`${rel}:${lineOf(sf, node)} 禁止的全局调用 ${callee.text}()`);
      }
      if (ts.isIdentifier(callee) && callee.text === "import") {
        violations.push(`${rel}:${lineOf(sf, node)} 禁止动态 import()`);
      }
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
      if (FORBIDDEN_GLOBALS.has(node.expression.text)) {
        violations.push(`${rel}:${lineOf(sf, node)} 禁止的构造调用 new ${node.expression.text}()`);
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
}

for (const target of TARGETS) {
  const dir = join(ROOT, target);
  try {
    for (const file of walk(dir)) {
      checkFile(file);
    }
  } catch (error) {
    if (error.code === "ENOENT") {
      violations.push(`${target}: 目录不存在`);
    } else {
      throw error;
    }
  }
}

if (violations.length > 0) {
  console.error("边界检查未通过：");
  for (const violation of violations) {
    console.error(`  - ${violation}`);
  }
  process.exit(1);
}

console.log("边界检查通过：shared-ui / owner-contracts 无网络、无 Tauri、无 Web BFF 依赖。");
