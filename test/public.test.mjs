import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as kit from 'liquid-glass-dom-lab';

test('Type declarations cover the actual exported values', async () => {
  const file = await readFile(new URL('../src/liquid-glass.d.ts', import.meta.url), 'utf8');
  const tree = ts.createSourceFile('liquid-glass.d.ts', file, ts.ScriptTarget.Latest);
  const exported = [];
  for (const member of tree.statements) {
    if (!member.modifiers?.some((n) => n.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(member))
      exported.push(...member.declarationList.declarations.map((d) => d.name.text));
    if (ts.isClassDeclaration(member) || ts.isFunctionDeclaration(member))
      exported.push(member.name.text);
  }
  assert.deepEqual(exported.sort(), Object.keys(kit).sort());
});
